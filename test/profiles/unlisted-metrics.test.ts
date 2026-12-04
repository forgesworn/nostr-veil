import { describe, expect, it } from 'vitest'
import {
  FEDERATED_MODERATION_PROFILE,
  USER_REPUTATION_ABUSE_REPORTING_PROFILE,
  aggregateContributions,
  classifyVerificationError,
  contributeAssertion,
  createAdmissionChallenge,
  createAdmissionPresentation,
  createDeploymentPolicy,
  createProductionDecisionReport,
  createSignedDeploymentBundle,
  createTrustCircle,
  signEvent,
  verifyAdmissionRequest,
  verifyDeploymentBundle,
  verifyDeploymentPolicy,
  verifyProductionDeployment,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type {
  CreateDeploymentPolicyOptions,
  EventTemplate,
  TrustCircle,
  UseCaseDeploymentPolicy,
  UseCaseProfile,
  VerificationIssue,
} from '../../src/index.js'

// The profile verifier refuses a metric a member signed that the profile does
// not list, unless the deployment policy names it in metricPolicies. It reads
// the metrics each member signed, of a proof that verified. Under
// rejectUnknownMetrics the policy refuses as well a metric the profile lists
// that metricPolicies does not name.

const NOW = 1_778_000_000
const OPERATOR_KEY = '44'.repeat(32)
const PUBLISHER_KEY = '55'.repeat(32)
const APPLICANT_KEY = '99'.repeat(32)
const AUDIENCE = 'relay:wss://relay.example.com'

type Member = { priv: string; pub: string }
type Metrics = Record<string, number>

function member(byte: string): Member {
  const priv = byte.repeat(32)
  return { priv, pub: signEvent({ kind: 1, tags: [], content: '', created_at: 1 }, priv).pubkey }
}

const subject = member('99').pub
const members = ['11', '22', '33', '66', '77'].map(member)
const circle = createTrustCircle(members.map(item => item.pub))
const profile = USER_REPUTATION_ABUSE_REPORTING_PROFILE

/** The subject's assertion, each signer in turn signing the metrics given */
function assertion(metrics: Metrics[], ring: TrustCircle = circle, signers: Member[] = members): EventTemplate {
  const contributions = metrics.map((given, index) => contributeAssertion(
    ring, subject, given, signers[index].priv, ring.members.indexOf(signers[index].pub), { proofVersion: 'v2' },
  ))
  return { ...aggregateContributions(ring, subject, contributions, { proofVersion: 'v2' }), created_at: NOW }
}

const signed = (event: EventTemplate) => signEvent(event, PUBLISHER_KEY)
const bundleOf = (policy: UseCaseDeploymentPolicy) => createSignedDeploymentBundle(policy, {
  expiresAt: NOW + 600, id: 'unlisted-metrics', issuedAt: NOW - 10, privateKey: OPERATOR_KEY,
})
const challenge = createAdmissionChallenge({
  applicantPubkey: subject, audience: AUDIENCE, expiresAt: NOW + 60, issuedAt: NOW, nonce: 'ab'.repeat(32),
})
const presentation = createAdmissionPresentation(challenge, APPLICANT_KEY, { createdAt: NOW + 1 })

/** What an entry point decided, and the issues it gave for the assertion */
type Run = { accepted: boolean; issues: VerificationIssue[] }
type EntryPoint = [string, (events: EventTemplate | EventTemplate[]) => Run]

/**
 * Each verifier a deployment can call, for one profile and the circles it
 * accepts. The admission policies are the default one and the one the
 * admission example gives, which names rank and the profile's other metrics
 * and refuses unknown metrics.
 */
function entryPoints(useCase: UseCaseProfile, circleIds: string[], options: Partial<CreateDeploymentPolicyOptions> = {}): EntryPoint[] {
  const gate = { acceptedCircleIds: circleIds, expectedSubject: subject, ...options }
  const named = Object.fromEntries(useCase.metrics.slice(1).map(metric => [metric.name, {}]))
  const plain = createDeploymentPolicy(useCase, gate)
  const production = bundleOf(createDeploymentPolicy(useCase, { ...gate, requireNostrSignature: true }))
  const example = bundleOf(createDeploymentPolicy(useCase, {
    ...gate,
    metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true }, ...named },
    rejectUnknownMetrics: true,
    requireNostrSignature: true,
  }))
  const many = (events: EventTemplate | EventTemplate[]) => Array.isArray(events) ? events.map(signed) : signed(events)
  const admission = (bundle: typeof production) => (events: EventTemplate | EventTemplate[]): Run => {
    const result = verifyAdmissionRequest(many(events), bundle, challenge, presentation, {
      expectedAudience: AUDIENCE, now: NOW + 1, trustedPublishers: [bundle.signer],
    })
    return { accepted: result.decision !== 'deny', issues: result.deployment.issues ?? [] }
  }
  return [
    ['verifyUseCaseProfile', (events) => {
      const result = verifyUseCaseProfile(events, useCase, { acceptedCircleIds: circleIds, expectedSubject: subject, now: NOW })
      return { accepted: result.valid, issues: result.issues ?? [] }
    }],
    ['verifyDeploymentPolicy', (events) => {
      const result = verifyDeploymentPolicy(events, plain, { now: NOW })
      return { accepted: result.decision === 'accept', issues: result.issues ?? [] }
    }],
    ['verifyDeploymentBundle', (events) => {
      const result = verifyDeploymentBundle(many(events), production, { now: NOW, trustedPublishers: [production.signer] })
      return { accepted: result.valid, issues: result.issues ?? [] }
    }],
    ['verifyProductionDeployment', (events) => {
      const result = verifyProductionDeployment(many(events), production, { now: NOW, trustedPublishers: [production.signer] })
      return { accepted: result.decision === 'accept', issues: result.issues ?? [] }
    }],
    ['verifyAdmissionRequest under the default policy', admission(production)],
    ['verifyAdmissionRequest under the example admission policy', admission(example)],
  ]
}

const unknown = (name: string, event = 0): VerificationIssue => ({
  code: 'metric.unknown',
  message: `event[${event}] metric "${name}" is not allowed: a member signed it, the profile does not list it, and the policy's metricPolicies (knownMetrics for a bare call) does not name it`,
  path: `event[${event}].tags.${name}`,
})
const ALL_GIVE_RANK: Metrics[] = [{ rank: 92 }, { rank: 95 }, { rank: 98 }]

describe('a signed metric the profile does not list', () => {
  const SHAPES: Array<[string, Metrics[]]> = [
    ['one signer also gives it', [{ rank: 92, followers: 7 }, { rank: 95 }, { rank: 98 }]],
    ['every signer also gives it', [{ rank: 92, followers: 7 }, { rank: 95, followers: 8 }, { rank: 98, followers: 9 }]],
  ]

  describe.each(entryPoints(profile, [circle.circleId]))('through %s', (_label, run) => {
    it.each(SHAPES)('refuses an assertion where %s', (_shape, metrics) => {
      const result = run(assertion(metrics))

      expect(result.accepted).toBe(false)
      expect(result.issues).toContainEqual(unknown('followers'))
    })

    // A guard, which holds on the parent too
    it('accepts an assertion whose signers give only metrics the profile lists', () => {
      expect(run(assertion([{ rank: 92, reports_cnt_recd: 1 }, { rank: 95 }, { rank: 98, reports_cnt_recd: 2 }])))
        .toEqual({ accepted: true, issues: [] })
    })
  })

  it('reports each such metric once for the event', () => {
    const result = verifyUseCaseProfile(
      assertion([{ rank: 92, followers: 7, post_cnt: 1 }, { rank: 95, followers: 8 }, { rank: 98, post_cnt: 2 }]),
      profile,
      { acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW },
    )

    expect(result.issues).toHaveLength(2)
    expect(result.issues).toEqual(expect.arrayContaining([unknown('followers'), unknown('post_cnt')]))
  })

  // What the members signed is read under the limits the proof was verified
  // under. The names are outside NIP-85's list, so the syntax check refuses
  // their tags as well.
  it('reports every one of 150 signed by one member, under limits raised to let the proof verify', () => {
    const names = Array.from({ length: 150 }, (_, index) => `extra_${String(index).padStart(3, '0')}`)
    const many = Object.fromEntries([['rank', 92], ...names.map((name, index): [string, number] => [name, index])])
    const result = verifyUseCaseProfile(assertion([many, { rank: 95 }, { rank: 98 }]), profile, {
      acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW, limits: { maxMetricCount: 200 },
    })
    const issues = result.issues ?? []

    expect(issues.filter(issue => issue.code === 'metric.unknown')).toEqual(names.map(name => unknown(name)))
    expect(issues.filter(issue => issue.code !== 'metric.unknown' && issue.code !== 'nip85.syntax_invalid')).toEqual([])
  })

  it('refuses it whether or not the policy sets rejectUnknownMetrics', () => {
    const extra = assertion([{ rank: 92, followers: 5 }, { rank: 95, followers: 5 }, { rank: 98, followers: 5 }])
    const gate = { acceptedCircleIds: [circle.circleId], expectedSubject: subject, metricPolicies: { rank: {} } }

    for (const rejectUnknownMetrics of [false, true]) {
      const result = verifyDeploymentPolicy(extra, createDeploymentPolicy(profile, { ...gate, rejectUnknownMetrics }), { now: NOW })
      expect(result.decision, String(rejectUnknownMetrics)).toBe('reject')
      expect(result.profileVerification.issues, String(rejectUnknownMetrics)).toEqual([unknown('followers')])
    }
  })

  it('files the refusal under the metric policy control, with the code and path its words read as', () => {
    const bundle = bundleOf(createDeploymentPolicy(profile, {
      acceptedCircleIds: [circle.circleId], expectedSubject: subject, requireNostrSignature: true,
    }))
    const result = verifyProductionDeployment(signed(assertion(SHAPES[0][1])), bundle, { now: NOW, trustedPublishers: [bundle.signer] })
    const controls = Object.fromEntries(createProductionDecisionReport(result).controls.map(control => [control.id, control.status]))

    expect(result.issues).toEqual([unknown('followers')])
    expect(controls['metric-policy']).toBe('fail')
    expect(controls['proof-threshold']).toBe('pass')
    expect(classifyVerificationError(unknown('followers').message)).toEqual(unknown('followers'))
  })

  // A guard, which holds on the parent too: a proof that does not verify has
  // nothing of what its members signed read
  it('reads nothing of a proof that does not verify', () => {
    const event = assertion(SHAPES[0][1])
    const untagged = { ...event, tags: event.tags.filter(tag => tag[0] !== 'followers') }
    const result = verifyUseCaseProfile(untagged, profile, { acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW })

    expect(result.valid).toBe(false)
    expect((result.issues ?? []).map(issue => issue.code)).not.toContain('metric.unknown')
  })
})

describe('a signed metric the deployment names', () => {
  const extra = assertion([{ rank: 92, followers: 7 }, { rank: 95, followers: 8 }, { rank: 98, followers: 9 }])

  // Guards, which hold on the parent too
  describe.each(entryPoints(profile, [circle.circleId], { metricPolicies: { followers: {} } }).slice(1, 5))('in metricPolicies, through %s', (_label, run) => {
    it('accepts it', () => {
      expect(run(extra)).toEqual({ accepted: true, issues: [] })
    })
  })

  // A guard, which holds on the parent too, where nothing refuses it
  it('accepts it in knownMetrics, given to the profile verifier', () => {
    const result = verifyUseCaseProfile(extra, profile, {
      acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW, knownMetrics: ['followers'],
    })

    expect(result.valid).toBe(true)
  })

  it('reads knownMetrics that is not a list as naming none', () => {
    const result = verifyUseCaseProfile(extra, profile, {
      acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW, knownMetrics: 'followers' as never,
    })

    expect(result.issues).toEqual([unknown('followers')])
  })

  // The field is put on Object.prototype only around the call
  it('reads knownMetrics left out as left out, whatever Object.prototype holds under its name', () => {
    const gate = { acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW }
    const prototype = Object.prototype as Record<string, unknown>
    let result: ReturnType<typeof verifyUseCaseProfile> | undefined
    prototype.knownMetrics = ['followers']
    try {
      result = verifyUseCaseProfile(extra, profile, gate)
    } finally {
      delete prototype.knownMetrics
    }

    expect(result?.issues).toEqual([unknown('followers')])
  })

  // The field is put on Object.prototype only around the call
  it('reads only the entries knownMetrics holds, not a hole read through Object.prototype', () => {
    const gate = { acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW, knownMetrics: [, 'x'] as string[] }
    const prototype = Object.prototype as Record<number, unknown>
    let result: ReturnType<typeof verifyUseCaseProfile> | undefined
    prototype[0] = 'followers'
    try {
      result = verifyUseCaseProfile(extra, profile, gate)
    } finally {
      delete prototype[0]
    }

    expect(result?.issues).toEqual([unknown('followers')])
  })
})

// Guards, which hold on the parent too
describe('rejectUnknownMetrics', () => {
  const withReports = assertion([{ rank: 92, reports_cnt_recd: 1 }, { rank: 95, reports_cnt_recd: 2 }, { rank: 98, reports_cnt_recd: 3 }])
  const gate = { acceptedCircleIds: [circle.circleId], expectedSubject: subject, metricPolicies: { rank: {} } }

  it('refuses a metric the profile lists that metricPolicies does not name', () => {
    const result = verifyDeploymentPolicy(withReports, createDeploymentPolicy(profile, { ...gate, rejectUnknownMetrics: true }), { now: NOW })

    expect(result.decision).toBe('reject')
    expect(result.profileVerification.valid).toBe(true)
    expect(result.issues).toEqual([{
      code: 'metric.unknown',
      message: 'event[0] metric "reports_cnt_recd" is not allowed by deployment policy',
      path: 'event[0].tags.reports_cnt_recd',
    }])
  })

  it('accepts it when left out', () => {
    expect(verifyDeploymentPolicy(withReports, createDeploymentPolicy(profile, gate), { now: NOW }).decision).toBe('accept')
  })
})

describe('a signed metric the profile does not list, across a federation', () => {
  const scope = 'unlisted-metrics.federation'
  const x = ['a1', 'a2', 'a3', 'a4'].map(member)
  const y = ['b1', 'b2', 'b3', 'b4'].map(member)
  const circleA = createTrustCircle([x[0], x[1], x[2], y[0], y[1]].map(key => key.pub), { scope })
  const circleB = createTrustCircle([x[1], x[2], x[3], y[2], y[3]].map(key => key.pub), { scope })
  const both = (rank: number, more: Metrics = {}): Metrics => ({ rank, reports_cnt_recd: 1, ...more })

  function scoped(ring: TrustCircle, signers: Array<[Member, Metrics]>): EventTemplate {
    const contributions = signers.map(([key, given]) => contributeAssertion(
      ring, subject, given, key.priv, ring.members.indexOf(key.pub), { proofVersion: 'v2' },
    ))
    return { ...aggregateContributions(ring, subject, contributions, { proofVersion: 'v2' }), created_at: NOW }
  }

  describe.each(entryPoints(FEDERATED_MODERATION_PROFILE, [circleA.circleId, circleB.circleId]))('through %s', (_label, run) => {
    it('refuses a federation where one member of one circle also gives it', () => {
      const result = run([
        scoped(circleA, [[x[0], both(80, { followers: 9 })], [x[1], both(85)], [x[2], both(90)]]),
        scoped(circleB, [[x[1], both(70)], [x[2], both(75)], [x[3], both(80)]]),
      ])

      expect(result.accepted).toBe(false)
      expect(result.issues).toContainEqual(unknown('followers', 0))
    })

    it('refuses a federation where every member also gives it, in each event', () => {
      const result = run([
        scoped(circleA, [[x[0], both(80, { followers: 7 })], [x[1], both(85, { followers: 8 })], [x[2], both(90, { followers: 9 })]]),
        scoped(circleB, [[x[1], both(70, { followers: 8 })], [x[2], both(75, { followers: 9 })], [x[3], both(80, { followers: 7 })]]),
      ])

      expect(result.accepted).toBe(false)
      expect(result.issues).toContainEqual(unknown('followers', 0))
      expect(result.issues).toContainEqual(unknown('followers', 1))
    })

    // A guard, which holds on the parent too
    it('accepts a federation whose members give only metrics the profile lists', () => {
      expect(run([
        scoped(circleA, [[x[0], both(80)], [x[1], both(85)], [x[2], both(90)]]),
        scoped(circleB, [[x[1], both(70)], [x[2], both(75)], [x[3], both(80)]]),
      ])).toEqual({ accepted: true, issues: [] })
    })
  })
})

// A guard, which holds on the parent too
describe('an assertion whose signers give the profile\'s metrics', () => {
  it('passes every entry point', () => {
    for (const [label, run] of entryPoints(profile, [circle.circleId])) {
      expect(run(assertion(ALL_GIVE_RANK)), label).toEqual({ accepted: true, issues: [] })
    }
  })
})
