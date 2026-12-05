import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  ANONYMOUS_GROUP_DECISIONS_PROFILE,
  MAINTAINER_KEY_CONCERNS_PROFILE,
  NIP85_KINDS,
  RELEASE_MERGE_SIGNOFF_QUORUMS_PROFILE,
  REPRODUCIBLE_BUILD_CONFIRMATIONS_PROFILE,
  USER_REPUTATION_ABUSE_REPORTING_PROFILE,
  USE_CASE_PROFILES,
  aggregateContributions,
  aggregateEventContributions,
  aggregateIdentifierContributions,
  canonicalGithubRepositorySubject,
  canonicalPackageDigestSubject,
  contributeAssertion,
  contributeEventAssertion,
  contributeIdentifierAssertion,
  createDeploymentPolicy,
  createSignedDeploymentBundle,
  createTrustCircle,
  signEvent,
  verifyDeploymentPolicy,
  verifyProductionDeployment,
  verifySignedDeploymentBundle,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { AggregateName, ContributionBounds, EventTemplate, UseCaseProfile } from '../../src/index.js'

const NOW = 1_778_000_000
const OPERATOR_KEY = '44'.repeat(32)
const PUBLISHER_KEY = '55'.repeat(32)

const members = ['11', '22', '33'].map(byte => {
  const priv = byte.repeat(32)
  return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
})
const circle = createTrustCircle(members.map(member => member.pub))
const subject = 'dd'.repeat(32)
const motion = 'cd'.repeat(32)

const reputation = USER_REPUTATION_ABUSE_REPORTING_PROFILE
const decisions = ANONYMOUS_GROUP_DECISIONS_PROFILE
const reputationOptions = { acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW }
const decisionOptions = { acceptedCircleIds: [circle.circleId], expectedSubject: motion, now: NOW }

/** The place among an event's signatures of the one that signed exactly these metrics */
function placeOfSigned(event: EventTemplate, metrics: Record<string, number>): number {
  const wanted = JSON.stringify(Object.entries(metrics).sort())
  return event.tags.filter(tag => tag[0] === 'veil-sig').findIndex(tag => {
    const signed = (JSON.parse((JSON.parse(tag[1]) as { message: string }).message) as { metrics: Record<string, number> }).metrics
    return JSON.stringify(Object.entries(signed).sort()) === wanted
  })
}

/** Three reviewers score one account. */
function scores(ranks: number[], aggregate: AggregateName = 'median'): EventTemplate {
  const contributions = ranks.map((rank, index) => contributeAssertion(
    circle,
    subject,
    { rank },
    members[index].priv,
    circle.members.indexOf(members[index].pub),
    { proofVersion: 'v2' },
  ))
  return { ...aggregateContributions(circle, subject, contributions, { aggregate }), created_at: NOW }
}

/** Three members vote on one motion. */
function tally(ballots: number[], aggregate: AggregateName = 'sum'): EventTemplate {
  const contributions = ballots.map((rank, index) => contributeEventAssertion(
    circle,
    motion,
    { rank },
    members[index].priv,
    circle.members.indexOf(members[index].pub),
  ))
  return { ...aggregateEventContributions(circle, motion, contributions, { aggregate }), created_at: NOW }
}

describe('profiles pin the aggregate function', () => {
  it('names the aggregate for every built-in profile', () => {
    // A tally or a count is a sum, flags included; every other built-in profile is a score
    const sums = new Set([
      'anonymous-group-decisions',
      'reproducible-build-confirmations',
      'release-merge-signoff-quorums',
      'maintainer-key-concerns',
      'misconduct-reports-threshold',
      'scam-payee-flags',
      'counterfeit-product-safety-reports',
      'censorship-outage-sightings',
      'petitions-open-letters',
      'co-signed-advisories-statements',
      'leak-authentication',
      'multi-source-confirmation',
      'field-incident-confirmations',
      'agent-fleet-flags',
      'vehicle-sensor-hazard-reports',
      'threat-intel-sightings',
      'threshold-warrant-canaries',
      'dead-man-quorums',
      'circle-liveness',
      'confidence-renewals',
      'emergency-pause-calls',
      'referee-reports-reviewer-pool',
      'claimable-anonymous-entries',
      'coalition-head-counts',
      'sharded-counts',
      'rolling-rosters',
    ])
    for (const profile of USE_CASE_PROFILES) {
      expect(profile.aggregate, profile.id).toBe(sums.has(profile.id) ? 'sum' : 'median')
    }
  })

  it('rejects a sound proof republished under another aggregate function', () => {
    expect(verifyUseCaseProfile(scores([20, 20, 95]), reputation, reputationOptions).valid).toBe(true)

    const result = verifyUseCaseProfile(scores([20, 20, 95], 'max'), reputation, reputationOptions)
    expect(result.valid).toBe(false)
    expect(result.errors).toEqual(['event[0] proof: veil-agg is "max" but "median" is required'])
    expect(result.issues?.map(issue => issue.code)).toEqual(['proof.aggregate_mismatch'])
    expect(result.events[0].proof.distinctSigners).toBe(3)
  })

  it('lets a deployment choose another aggregate explicitly', () => {
    const options = { ...reputationOptions, aggregate: 'max' as const }
    expect(verifyUseCaseProfile(scores([20, 20, 95], 'max'), reputation, options).valid).toBe(true)
    expect(verifyUseCaseProfile(scores([20, 20, 95]), reputation, options).valid).toBe(false)
  })

  it('holds the pin when the verifier is also given an aggregate function', () => {
    // The same scores published as a custom max, with the veil-agg tag removed
    const max = (values: number[]) => Math.max(...values)
    const contributions = [20, 20, 95].map((rank, index) => contributeAssertion(
      circle,
      subject,
      { rank },
      members[index].priv,
      circle.members.indexOf(members[index].pub),
      { proofVersion: 'v2' },
    ))
    const tagless: EventTemplate = { ...aggregateContributions(circle, subject, contributions, max), created_at: NOW }
    tagless.tags = tagless.tags.filter(tag => tag[0] !== 'veil-agg')

    const result = verifyUseCaseProfile(tagless, reputation, { ...reputationOptions, aggregateFn: max })
    expect(result.valid).toBe(false)
    expect(result.errors).toContain(
      'event[0] proof: Published metric "rank" (95) does not match signed contributions (20)',
    )
  })

  it('does not pin a custom profile that leaves the aggregate unset', () => {
    const unpinned: UseCaseProfile = { ...reputation, aggregate: undefined }
    expect(verifyUseCaseProfile(scores([20, 20, 95], 'max'), unpinned, reputationOptions).valid).toBe(true)
  })
})

describe('anonymous tally profile', () => {
  it('accepts a sum of ballots that are each 0 or 1', () => {
    const result = verifyUseCaseProfile(tally([1, 1, 0]), decisions, decisionOptions)
    expect(result.valid, result.errors.join('; ')).toBe(true)
  })

  it('rejects a ballot worth more than one', () => {
    const event = tally([1, 0, 3])
    const result = verifyUseCaseProfile(event, decisions, decisionOptions)
    expect(result.valid).toBe(false)
    expect(result.errors).toContain(
      `event[0] proof: Signature at index ${placeOfSigned(event, { rank: 3 })} metric "rank" value 3 is above the contribution maximum 1`,
    )
    expect(result.issues?.map(issue => issue.code)).toContain('proof.contribution_out_of_bounds')
  })

  it('rejects a signer who cast no ballot', () => {
    const metrics = [{ rank: 1 }, { rank: 1 }, { comment_cnt: 1 }]
    const contributions = metrics.map((ballot, index) => contributeEventAssertion(
      circle,
      motion,
      ballot,
      members[index].priv,
      circle.members.indexOf(members[index].pub),
      { proofVersion: 'v2' },
    ))
    const event = {
      ...aggregateEventContributions(circle, motion, contributions, { aggregate: 'sum', proofVersion: 'v2' }),
      created_at: NOW,
    }
    const result = verifyUseCaseProfile(event, decisions, decisionOptions)

    expect(result.valid).toBe(false)
    expect(result.errors).toContain(
      `event[0] proof: Signature at index ${placeOfSigned(event, { comment_cnt: 1 })} metric "rank" is missing, as the contribution bounds require`,
    )
    expect(result.issues?.map(issue => issue.code)).toContain('proof.contribution_out_of_bounds')
  })

  it('rejects the same ballots published under any aggregate but sum', () => {
    for (const aggregate of ['min', 'max', 'median', 'mean'] as const) {
      const result = verifyUseCaseProfile(tally([1, 1, 0], aggregate), decisions, decisionOptions)
      expect(result.valid, aggregate).toBe(false)
      expect(result.errors, aggregate).toContain(`event[0] proof: veil-agg is "${aggregate}" but "sum" is required`)
    }
  })

  it('lets verifier options replace the bound for a metric', () => {
    const wider = { rank: { min: 0, max: 5, integer: true } }
    const result = verifyUseCaseProfile(tally([1, 0, 3]), decisions, { ...decisionOptions, contributionBounds: wider })
    expect(result.valid, result.errors.join('; ')).toBe(true)
  })
})

describe('count profiles', () => {
  // A confirmation, a sign-off or a concern can only say yes, so the published
  // sum is the number of members who said it
  const counts = [
    [REPRODUCIBLE_BUILD_CONFIRMATIONS_PROFILE, canonicalPackageDigestSubject('npm', 'widget', '1.4.2', 'sha256', '5e'.repeat(32))],
    [RELEASE_MERGE_SIGNOFF_QUORUMS_PROFILE, canonicalGithubRepositorySubject('example-org', 'widget', '3f'.repeat(20))],
    [MAINTAINER_KEY_CONCERNS_PROFILE, subject],
  ] as const

  /** Three members contribute to the profile's subject, summed by a publisher who applies no bounds. */
  function count(profile: UseCaseProfile, countSubject: string, metrics: Array<Record<string, number>>): EventTemplate {
    const contributions = metrics.map((values, index) => {
      const signer = circle.members.indexOf(members[index].pub)
      return profile.kind === NIP85_KINDS.USER
        ? contributeAssertion(circle, countSubject, values, members[index].priv, signer, { proofVersion: 'v2' })
        : contributeIdentifierAssertion(circle, countSubject, String(profile.subjectTagValue), values, members[index].priv, signer, { proofVersion: 'v2' })
    })
    const event = profile.kind === NIP85_KINDS.USER
      ? aggregateContributions(circle, countSubject, contributions, { aggregate: 'sum' })
      : aggregateIdentifierContributions(circle, countSubject, String(profile.subjectTagValue), contributions, { aggregate: 'sum' })
    return { ...event, created_at: NOW }
  }

  function options(countSubject: string) {
    return { acceptedCircleIds: [circle.circleId], expectedSubject: countSubject, now: NOW }
  }

  it('bounds each contribution to exactly 1, and requires it', () => {
    for (const [profile] of counts) {
      expect(profile.metrics, profile.id).toHaveLength(1)
      expect(profile.metrics[0].contribution, profile.id).toEqual({ min: 1, max: 1, integer: true, required: true })
    }
  })

  it('accepts three contributions of 1 and publishes their count', () => {
    for (const [profile, countSubject] of counts) {
      const name = profile.metrics[0].name
      const event = count(profile, countSubject, [{ [name]: 1 }, { [name]: 1 }, { [name]: 1 }])
      const result = verifyUseCaseProfile(event, profile, options(countSubject))

      expect(result.valid, `${profile.id}: ${result.errors.join('; ')}`).toBe(true)
      expect(event.tags.find(tag => tag[0] === name)?.[1], profile.id).toBe('3')
    }
  })

  it('rejects a contribution of 0, one worth 2, and a signer who left the metric out', () => {
    for (const [profile, countSubject] of counts) {
      const name = profile.metrics[0].name
      const other = name === 'rank' ? 'comment_cnt' : 'rank'
      const cases = [
        [{ [name]: 0 }, `metric "${name}" value 0 is below the contribution minimum 1`],
        [{ [name]: 2 }, `metric "${name}" value 2 is above the contribution maximum 1`],
        [{ [other]: 1 }, `metric "${name}" is missing, as the contribution bounds require`],
      ] as const

      for (const [last, violation] of cases) {
        const event = count(profile, countSubject, [{ [name]: 1 }, { [name]: 1 }, last])
        const result = verifyUseCaseProfile(event, profile, options(countSubject))

        expect(result.valid, `${profile.id}: ${violation}`).toBe(false)
        expect(result.errors, profile.id).toContain(`event[0] proof: Signature at index ${placeOfSigned(event, last)} ${violation}`)
        expect(result.issues?.map(issue => issue.code), profile.id).toContain('proof.contribution_out_of_bounds')
      }
    }
  })

  it('rejects the same contributions published under any aggregate but sum', () => {
    for (const [profile, countSubject] of counts) {
      const name = profile.metrics[0].name
      const contributions = members.map(member => {
        const signer = circle.members.indexOf(member.pub)
        return profile.kind === NIP85_KINDS.USER
          ? contributeAssertion(circle, countSubject, { [name]: 1 }, member.priv, signer, { proofVersion: 'v2' })
          : contributeIdentifierAssertion(circle, countSubject, String(profile.subjectTagValue), { [name]: 1 }, member.priv, signer, { proofVersion: 'v2' })
      })

      for (const aggregate of ['median', 'max'] as const) {
        const event = profile.kind === NIP85_KINDS.USER
          ? aggregateContributions(circle, countSubject, contributions, { aggregate })
          : aggregateIdentifierContributions(circle, countSubject, String(profile.subjectTagValue), contributions, { aggregate })
        const result = verifyUseCaseProfile({ ...event, created_at: NOW }, profile, options(countSubject))

        // The same three contributions read as 1 under either function
        expect(event.tags.find(tag => tag[0] === name)?.[1], `${profile.id} ${aggregate}`).toBe('1')
        expect(result.valid, `${profile.id} ${aggregate}`).toBe(false)
        expect(result.errors, `${profile.id} ${aggregate}`)
          .toContain(`event[0] proof: veil-agg is "${aggregate}" but "sum" is required`)
      }
    }
  })
})

describe('deployment policy aggregate and contribution bounds', () => {
  const base = { acceptedCircleIds: [circle.circleId], expectedSubject: subject }

  it('rejects the max swap that would otherwise pass a score gate', () => {
    const policy = createDeploymentPolicy(reputation, {
      ...base,
      metricPolicies: { rank: { required: true, min: 70 } },
    })
    const result = verifyDeploymentPolicy(scores([20, 20, 95], 'max'), policy, { now: NOW })

    expect(result.metrics.rank).toEqual([95])
    expect(result.decision).toBe('reject')
    expect(result.errors).toEqual(['event[0] proof: veil-agg is "max" but "median" is required'])
  })

  it('carries an explicit aggregate and contribution bounds', () => {
    const policy = createDeploymentPolicy(reputation, {
      ...base,
      aggregate: 'mean',
      contributionBounds: { rank: { min: 0, max: 100 } },
    })

    expect(policy.aggregate).toBe('mean')
    expect(policy.contributionBounds).toEqual({ rank: { min: 0, max: 100 } })
    expect(Object.isFrozen(policy.contributionBounds)).toBe(true)

    expect(verifyDeploymentPolicy(scores([20, 20, 95], 'mean'), policy, { now: NOW }).valid).toBe(true)
    expect(verifyDeploymentPolicy(scores([20, 20, 95]), policy, { now: NOW }).errors)
      .toContain('event[0] proof: veil-agg is "median" but "mean" is required')
    const over = scores([20, 20, 500], 'mean')
    expect(verifyDeploymentPolicy(over, policy, { now: NOW }).errors)
      .toContain(`event[0] proof: Signature at index ${placeOfSigned(over, { rank: 500 })} metric "rank" value 500 is above the contribution maximum 100`)
  })

  it('leaves both fields off a policy that does not set them', () => {
    const policy = createDeploymentPolicy(reputation, base)
    expect('aggregate' in policy).toBe(false)
    expect('contributionBounds' in policy).toBe(false)
  })

  it('refuses to create a policy with a malformed aggregate or bounds', () => {
    expect(() => createDeploymentPolicy(reputation, { ...base, aggregate: 'mode' as never }))
      .toThrow('aggregate must be one of median, mean, sum, min, max or custom')
    expect(() => createDeploymentPolicy(reputation, { ...base, contributionBounds: { rank: { min: 2, max: 1 } } }))
      .toThrow('contributionBounds.rank.min must be <= max')
  })

  it('fails closed on a hand-built policy with malformed bounds', () => {
    const policy = { ...createDeploymentPolicy(reputation, base), contributionBounds: { rank: { min: 2, max: 1 } } }
    const result = verifyDeploymentPolicy(scores([20, 20, 95]), policy, { now: NOW })

    expect(result.valid).toBe(false)
    expect(result.errors).toContain('event[0] proof: contributionBounds.rank.min must be <= max')
  })

  class AtMostFifty {
    get max() {
      return 50
    }
  }

  // The builder takes plain data only, as the bundle signer does. The profile
  // verifier, given such a bound, still holds the proof to it.
  it.each([
    ['a class getter', () => new AtMostFifty(), 'contributionBounds must be plain data: contributionBounds.rank is not a plain object or list'],
    ['an inherited field', () => Object.create({ max: 50 }) as object, 'contributionBounds must be plain data: contributionBounds.rank is not a plain object or list'],
    ['a field that is not enumerable', () => Object.defineProperty({}, 'max', { value: 50 }), 'contributionBounds must be plain data: contributionBounds.rank.max is not enumerable'],
  ])('refuses a bound given as %s, though the profile verifier still reads it', (_given, bound, message) => {
    const contributionBounds = { rank: bound() } as ContributionBounds
    const event = scores([20, 20, 95])
    const over = `event[0] proof: Signature at index ${placeOfSigned(event, { rank: 95 })} metric "rank" value 95 is above the contribution maximum 50`

    expect(() => createDeploymentPolicy(reputation, { ...base, contributionBounds })).toThrow(message)
    expect(verifyUseCaseProfile(event, reputation, { ...reputationOptions, contributionBounds }).errors)
      .toContain(over)
  })

  it('reads each bound once, so the policy holds the bound that was checked', () => {
    let reads = 0
    // Answers soundly when first read, and with a wider bound after
    const changing = new Proxy({ max: 50 }, {
      get: () => 500,
      getOwnPropertyDescriptor: (target, name) => {
        reads += 1
        return { value: reads === 1 ? 50 : 500, enumerable: true, writable: true, configurable: true }
      },
    })
    let policy = createDeploymentPolicy(reputation, base)
    expect(() => { policy = createDeploymentPolicy(reputation, { ...base, contributionBounds: { rank: changing } }) }).not.toThrow()

    expect(reads).toBe(1)
    expect(policy.contributionBounds).toEqual({ rank: { max: 50 } })
    expect(Object.isFrozen(policy.contributionBounds?.rank)).toBe(true)
  })

  it('keeps only the fields of a bound that the checks read', () => {
    const contributionBounds = { rank: { max: 50, note: 'not a bound' } } as ContributionBounds
    const policy = createDeploymentPolicy(reputation, { ...base, contributionBounds })

    expect(policy.contributionBounds).toEqual({ rank: { max: 50 } })
  })

  it('keeps no key for a field of a bound left undefined', () => {
    const contributionBounds = { rank: { min: undefined, max: 50 } } as ContributionBounds
    const policy = createDeploymentPolicy(reputation, { ...base, contributionBounds })

    expect(Object.keys(policy.contributionBounds?.rank ?? {})).toEqual(['max'])
  })

  it('keeps all four fields of a bound, in whatever order they are given', () => {
    const policy = createDeploymentPolicy(reputation, { ...base, contributionBounds: { rank: { required: true, integer: true, max: 1, min: 0 } } })

    expect(policy.contributionBounds).toEqual({ rank: { min: 0, max: 1, integer: true, required: true } })
  })

  describe('malformed bounds given in an order of their own', () => {
    // Lists the metric names sorted as text, so "10" comes before "9"
    const sortedNames = <T extends object>(target: T): T => new Proxy(target, { ownKeys: given => Reflect.ownKeys(given).sort() })

    it('names the first fault in the order the bounds are given', () => {
      const contributionBounds = sortedNames({ 9: { min: 'none' }, 10: { min: 'none' } })

      expect(() => createDeploymentPolicy(reputation, { ...base, contributionBounds: contributionBounds as never }))
        .toThrow('contributionBounds.10.min must be a finite number')
    })

    it('names the first fault in the order given where a later bound is not an object', () => {
      const contributionBounds = sortedNames({ 9: null, 10: { min: 'none' } })

      expect(() => createDeploymentPolicy(reputation, { ...base, contributionBounds: contributionBounds as never }))
        .toThrow('contributionBounds.10.min must be a finite number')
    })

    it.each([
      ['a bound that is not an object', { 10: null }, 'contributionBounds.10 must be an object with min, max, integer or required'],
      ['a blank name', { '': {} }, 'contributionBounds metric name must be non-empty'],
    ])('names %s before a fault in a later bound', (_fault, first, message) => {
      const contributionBounds = sortedNames({ ...first, 9: { min: 'none' } })

      expect(() => createDeploymentPolicy(reputation, { ...base, contributionBounds: contributionBounds as never }))
        .toThrow(message)
    })
  })

  it('keeps the bound for every metric name it checks, in an ordinary object', () => {
    const contributionBounds = JSON.parse('{"rank":{"max":50},"__proto__":{"max":5}}') as ContributionBounds
    const policy = createDeploymentPolicy(reputation, { ...base, contributionBounds })

    expect(Object.keys(policy.contributionBounds ?? {})).toEqual(['rank', '__proto__'])
    expect(Object.getPrototypeOf(policy.contributionBounds)).toBe(Object.prototype)
    expect(Object.getPrototypeOf(policy.contributionBounds?.rank)).toBe(Object.prototype)
  })
})

describe('signed bundle aggregate and contribution bounds', () => {
  const policy = createDeploymentPolicy(decisions, {
    acceptedCircleIds: [circle.circleId],
    expectedSubject: motion,
    requireNostrSignature: true,
  })
  const bundle = createSignedDeploymentBundle(policy, {
    expiresAt: NOW + 600,
    id: 'motion-1',
    issuedAt: NOW,
    privateKey: OPERATOR_KEY,
  })
  const options = { now: NOW, trustedPublishers: [bundle.signer] }

  it('enforces the profile tally rules through the production verifier', () => {
    const accepted = verifyProductionDeployment([signEvent(tally([1, 1, 0]), PUBLISHER_KEY)], bundle, options)
    expect(accepted.decision, accepted.errors.join('; ')).toBe('accept')

    const stuffed = verifyProductionDeployment([signEvent(tally([1, 0, 3]), PUBLISHER_KEY)], bundle, options)
    expect(stuffed.decision).toBe('reject')
    expect(stuffed.issues.map(issue => issue.code)).toContain('proof.contribution_out_of_bounds')

    const asMax = verifyProductionDeployment([signEvent(tally([1, 1, 0], 'max'), PUBLISHER_KEY)], bundle, options)
    expect(asMax.decision).toBe('reject')
    expect(asMax.issues.map(issue => issue.code)).toContain('proof.aggregate_mismatch')
  })

  it('carries the required flag on the ballot bound through the signed bundle', () => {
    expect(bundle.policy.profile.metrics.find(metric => metric.name === 'rank')?.contribution)
      .toEqual({ min: 0, max: 1, integer: true, required: true })

    const explicit = createSignedDeploymentBundle(
      createDeploymentPolicy(decisions, {
        acceptedCircleIds: [circle.circleId],
        expectedSubject: motion,
        contributionBounds: { rank: { min: 0, max: 1, required: true } },
      }),
      { expiresAt: NOW + 600, id: 'motion-2', issuedAt: NOW, privateKey: OPERATOR_KEY },
    )
    const roundTripped = JSON.parse(JSON.stringify(explicit)) as typeof explicit
    expect(roundTripped.policy.contributionBounds).toEqual({ rank: { min: 0, max: 1, required: true } })
    expect(verifySignedDeploymentBundle(roundTripped, { now: NOW, trustedPublishers: [explicit.signer] }).valid).toBe(true)
  })

  it('signs the pinned aggregate and the bounds with the rest of the policy', () => {
    const loosened = {
      ...bundle,
      policy: { ...bundle.policy, profile: { ...bundle.policy.profile, aggregate: 'max' as const } },
    }
    expect(verifySignedDeploymentBundle(bundle, options).valid).toBe(true)
    expect(verifySignedDeploymentBundle(loosened, options).errors).toContain('bundle signature is invalid')
  })
})
