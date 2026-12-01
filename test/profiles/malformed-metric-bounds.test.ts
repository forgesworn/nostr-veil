import { describe, expect, it } from 'vitest'
import {
  USER_REPUTATION_ABUSE_REPORTING_PROFILE,
  aggregateContributions,
  classifyVerificationError,
  contributeAssertion,
  createDeploymentPolicy,
  createProductionDecisionReport,
  createSignedDeploymentBundle,
  createTrustCircle,
  explainVerificationIssue,
  signEvent,
  verifyDeploymentPolicy,
  verifyProductionDeployment,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { DeploymentMetricPolicy, EventTemplate, UseCaseDeploymentPolicy } from '../../src/index.js'

const NOW = 1_778_000_000

const profile = USER_REPUTATION_ABUSE_REPORTING_PROFILE
const members = ['11', '22', '33'].map(byte => {
  const priv = byte.repeat(32)
  return { priv, pub: signEvent({ kind: 1, tags: [], content: '', created_at: 1 }, priv).pubkey }
})
const circle = createTrustCircle(members.map(member => member.pub))
const subject = 'dd'.repeat(32)

/** One score from each of the first members, published as their median. */
function scores(ranks: number[]): EventTemplate {
  const contributions = ranks.map((rank, index) => contributeAssertion(
    circle,
    subject,
    { rank },
    members[index].priv,
    circle.members.indexOf(members[index].pub),
    { proofVersion: 'v2' },
  ))
  return { ...aggregateContributions(circle, subject, contributions), created_at: NOW }
}

const threeSigners = scores([90, 85, 80])
const lowScore = scores([20, 20, 20])

const gate = { acceptedCircleIds: [circle.circleId], expectedSubject: subject }
const policy = createDeploymentPolicy(profile, gate)

/** A policy as a verifier reads it out of a bundle, with fields replaced. */
function tampered(fields: Record<string, unknown>, from: UseCaseDeploymentPolicy = policy): UseCaseDeploymentPolicy {
  return { ...(JSON.parse(JSON.stringify(from)) as UseCaseDeploymentPolicy), ...fields }
}

function codes(result: { issues?: ReadonlyArray<{ code: string }> }): string[] {
  return (result.issues ?? []).map(issue => issue.code)
}

// `score < minimum` is false for a word, an object or null, so a malformed
// bound read as it stands lets any score through the gate it was written for.
describe('a metric bound that is not a finite number', () => {
  const gated = (rank: Record<string, unknown>): UseCaseDeploymentPolicy => tampered({ metricPolicies: { rank } })
  const MIN = 'metricPolicies.rank.min must be a finite number'
  const MAX = 'metricPolicies.rank.max must be a finite number'

  it.each([
    ['a word', 'abc'],
    ['a numeric string', '70'],
    ['an object', {}],
    ['true', true],
    ['null', null],
  ])('rejects every event when a minimum read from JSON is %s', (_name, value) => {
    for (const event of [lowScore, threeSigners]) {
      const result = verifyDeploymentPolicy(event, gated({ required: true, min: value }), { now: NOW })

      expect(result.decision).toBe('reject')
      expect(result.errors).toEqual([MIN])
      expect(codes(result)).toEqual(['policy.metric_policy_invalid'])
    }
  })

  it('reads a maximum the same way, and both ends together', () => {
    expect(verifyDeploymentPolicy(threeSigners, gated({ max: 'abc' }), { now: NOW }).errors).toEqual([MAX])
    expect(verifyDeploymentPolicy(threeSigners, gated({ min: 'abc', max: {} }), { now: NOW }).errors).toEqual([MIN, MAX])
    expect(verifyDeploymentPolicy(threeSigners, gated({ min: 90, max: 10 }), { now: NOW }).errors)
      .toEqual(['metricPolicies.rank.min must be <= max'])
  })

  it('still applies finite bounds, and still checks the other metrics', () => {
    expect(verifyDeploymentPolicy(lowScore, gated({ required: true, min: 70 }), { now: NOW }).errors)
      .toEqual(['event[0] metric "rank" is below deployment minimum 70'])
    expect(verifyDeploymentPolicy(threeSigners, gated({ required: true, min: 70, max: 100 }), { now: NOW }).decision)
      .toBe('accept')

    const mixed = tampered({ metricPolicies: { rank: { min: 'abc' }, followers: { required: true } } })
    expect(verifyDeploymentPolicy(threeSigners, mixed, { now: NOW }).errors)
      .toEqual([MIN, 'event[0] missing required metric "followers"'])
  })

  it('applies at creation the checks it applies at verification', () => {
    const create = (rank: Record<string, unknown>) => () =>
      createDeploymentPolicy(profile, { ...gate, metricPolicies: { rank: rank as DeploymentMetricPolicy } })

    expect(create({ min: 'abc' })).toThrow(MIN)
    expect(create({ min: null })).toThrow(MIN)
    expect(create({ max: '70' })).toThrow(MAX)
    expect(create({ min: 90, max: 10 })).toThrow('metricPolicies.rank.min must be <= max')
    expect(create({ min: 70, max: 100 })).not.toThrow()
  })

  it('reports a malformed bound once, however many events there are', () => {
    const result = verifyDeploymentPolicy([threeSigners, threeSigners], gated({ min: 'abc' }), { now: NOW })

    expect(result.errors.filter(error => error === MIN)).toHaveLength(1)
  })

  it('fails the metric control of the production report', () => {
    const signedPolicy = createDeploymentPolicy(profile, { ...gate, requireNostrSignature: true })
    const bundle = createSignedDeploymentBundle(tampered({ metricPolicies: { rank: { min: 'abc' } } }, signedPolicy), {
      expiresAt: NOW + 600,
      id: 'malformed-bound',
      issuedAt: NOW,
      privateKey: '44'.repeat(32),
    })
    const result = verifyProductionDeployment(signEvent(lowScore, '55'.repeat(32)), bundle, {
      now: NOW,
      trustedPublishers: [bundle.signer],
    })
    const control = createProductionDecisionReport(result).controls.find(item => item.id === 'metric-policy')

    expect(result.decision).toBe('reject')
    expect(result.errors).toEqual([MIN])
    expect(control?.status).toBe('fail')
  })

  it('has its own code, read only from the whole message', () => {
    expect(classifyVerificationError(MIN).code).toBe('policy.metric_policy_invalid')
    expect(classifyVerificationError('metricPolicies.rank.min must be <= max').code).toBe('policy.metric_policy_invalid')
    expect(explainVerificationIssue('policy.metric_policy_invalid').action).toBe('operator-action')
    // The syntax and metric messages quote tag names taken from the event
    expect(classifyVerificationError(`event[0] metric "${MIN}" is not allowed by deployment policy`).code)
      .toBe('metric.unknown')
    const named = { ...threeSigners, tags: [...threeSigners.tags, [MIN, '1']] }
    expect(codes(verifyDeploymentPolicy(named, policy, { now: NOW }))).toEqual(['nip85.syntax_invalid', 'proof.invalid'])
  })
})

describe('a metric policy given in code', () => {
  const below = 'event[0] metric "rank" is below deployment minimum 70'
  const create = (metricPolicies: unknown) => createDeploymentPolicy(profile, {
    ...gate,
    metricPolicies: metricPolicies as Record<string, DeploymentMetricPolicy>,
  })

  class AtLeastSeventy {
    get min() {
      return 70
    }
  }

  // The builder takes plain data only, as the bundle signer does. A policy
  // built by hand is held to such a metric policy as before.
  it.each([
    ['a class getter', () => new AtLeastSeventy(), 'metricPolicies must be plain data: metricPolicies.rank is not a plain object or list'],
    ['an inherited field', () => Object.create({ min: 70 }) as object, 'metricPolicies must be plain data: metricPolicies.rank is not a plain object or list'],
    ['a field that is not enumerable', () => Object.defineProperty({}, 'min', { value: 70 }), 'metricPolicies must be plain data: metricPolicies.rank.min is not enumerable'],
  ])('refuses a metric policy given as %s, though a policy built by hand is still held to it', (_given, rank, message) => {
    expect(() => create({ rank: rank() })).toThrow(message)
    const byHand = { ...create({ rank: { min: 70 } }), metricPolicies: { rank: rank() as DeploymentMetricPolicy } }

    expect(verifyDeploymentPolicy(lowScore, byHand, { now: NOW }).errors).toContain(below)
  })

  it('reads each field once, so the policy holds the metric policy that was checked', () => {
    const reads: Record<string, number> = { min: 0, max: 0, required: 0, integer: 0 }
    const first: Record<string, unknown> = { min: 70, max: 100, required: true, integer: true }
    // Each field answers soundly when its descriptor is first read, and with
    // a fault after or when read any other way
    const rank = new Proxy({ ...first }, {
      get: () => 'abc',
      getOwnPropertyDescriptor: (target, name) => {
        const field = String(name)
        reads[field] += 1
        return { value: reads[field] === 1 ? first[field] : 'abc', enumerable: true, writable: true, configurable: true }
      },
    })
    let built = create({ rank: { min: 0 } })
    expect(() => { built = create({ rank }) }).not.toThrow()

    expect(reads).toEqual({ min: 1, max: 1, required: 1, integer: 1 })
    expect(built.metricPolicies).toEqual({ rank: { required: true, min: 70, max: 100, integer: true } })
    expect(Object.isFrozen(built.metricPolicies.rank)).toBe(true)
  })

  it('names a malformed bound of a metric policy before its flags', () => {
    expect(() => create({ rank: { min: 'abc', required: 'yes', integer: 'yes' } })).toThrow('metricPolicies.rank.min must be a finite number')
  })

  it('names the minimum of a metric policy before its maximum', () => {
    expect(() => create({ rank: { max: 'abc', min: 'abc' } })).toThrow('metricPolicies.rank.min must be a finite number')
  })

  it('keeps only the fields the checks read, each with a value', () => {
    const built = create({ rank: { min: 70, max: undefined, integer: null, note: 'not a field' } })

    expect(built.metricPolicies).toEqual({ rank: { min: 70 } })
    expect(Object.keys(built.metricPolicies.rank)).toEqual(['min'])
  })

  it('keeps all four fields of a metric policy, in whatever order they are given, in one order', () => {
    const built = create({ rank: { integer: true, max: 100, min: 0, required: true } })

    expect(built.metricPolicies).toEqual({ rank: { required: true, min: 0, max: 100, integer: true } })
    expect(Object.keys(built.metricPolicies.rank)).toEqual(['required', 'min', 'max', 'integer'])
  })

  it('keeps the metric policy for every name it checks, in an ordinary object', () => {
    const built = create(JSON.parse('{"rank":{"min":70},"__proto__":{"max":50}}'))

    expect(Object.keys(built.metricPolicies)).toEqual(['rank', '__proto__'])
    expect(Object.getPrototypeOf(built.metricPolicies)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(built.metricPolicies.rank)).toBe(Object.prototype)
    expect(Object.isFrozen(built.metricPolicies)).toBe(true)
  })

  it('refuses a metric policy under a blank name', () => {
    expect(() => create({ ' ': { min: 70 } })).toThrow('metric policy name must be non-empty')
  })

  it('names the first malformed bound in the order the metric policies are given', () => {
    // Lists the names sorted as text, so "10" comes before "9"
    const sorted = new Proxy({ 9: { min: 'none' }, 10: { min: 'none' } }, { ownKeys: given => Reflect.ownKeys(given).sort() })

    expect(() => create(sorted)).toThrow('metricPolicies.10.min must be a finite number')
  })
})
