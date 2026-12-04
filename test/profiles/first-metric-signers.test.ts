import { describe, expect, it } from 'vitest'
import {
  FEDERATED_MODERATION_PROFILE,
  HAZARD_NEAR_MISS_REPORTS_PROFILE,
  PRIVACY_PRESERVING_ONBOARDING_PROFILE,
  USER_REPUTATION_ABUSE_REPORTING_PROFILE,
  aggregateContributions,
  aggregateIdentifierContributions,
  classifyVerificationError,
  contributeAssertion,
  contributeIdentifierAssertion,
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
  ContributionBound,
  EventTemplate,
  TrustCircle,
  UseCaseDeploymentPolicy,
  UseCaseProfile,
  VerificationIssue,
} from '../../src/index.js'

// The profile verifier holds a profile's first-listed metric to the signer
// threshold: at least that many distinct signers must each have signed a value
// for it. A signature that leaves the metric out counts towards
// distinctSigners, which the signer threshold reads, and not towards this
// count. The count is read from what each member signed, sets one signature
// aside where the subject is a ring member, and counts a member of two circles
// of a federation once.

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
// The subject is a member of this ring, and four other members sign
const ringWithSubject = createTrustCircle([...members.slice(0, 4).map(item => item.pub), subject])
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
  expiresAt: NOW + 600, id: 'first-metric-signers', issuedAt: NOW - 10, privateKey: OPERATOR_KEY,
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
 * admission example gives, which requires rank and refuses unknown metrics.
 */
function entryPoints(useCase: UseCaseProfile, circleIds: string[], options: { minDistinctSigners?: number } = {}): EntryPoint[] {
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
      const result = verifyUseCaseProfile(events, useCase, { ...gate, now: NOW })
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

const short = (threshold: number, metric = 'rank'): VerificationIssue => ({
  code: 'proof.threshold_not_met',
  message: `event[0] has fewer than ${threshold} distinct signers giving "${metric}"`,
  path: 'event[0]',
})
const shortSetAside = (threshold: number): VerificationIssue => ({
  code: 'proof.threshold_not_met',
  message: `event[0] has fewer than ${threshold} distinct signers giving "rank" once one is set aside, as the subject is a ring member and may have signed`,
  path: 'event[0]',
})

describe('the first-listed metric of a single-circle profile', () => {
  const SHAPES: Array<[string, Metrics[]]> = [
    ['the third signer gives no metric', [{ rank: 92 }, { rank: 95 }, {}]],
    ['the third signer gives only another listed metric', [{ rank: 92 }, { rank: 95 }, { reports_cnt_recd: 1 }]],
    ['no signer gives a metric', [{}, {}, {}]],
    ['every signer gives only another listed metric', [{ reports_cnt_recd: 1 }, { reports_cnt_recd: 2 }, { reports_cnt_recd: 3 }]],
  ]

  describe.each(entryPoints(profile, [circle.circleId]))('through %s', (_label, run) => {
    it.each(SHAPES)('refuses three signers where %s', (_shape, metrics) => {
      const result = run(assertion(metrics))

      expect(result.accepted).toBe(false)
      expect(result.issues).toContainEqual(short(3))
    })

    // A guard, which holds on the parent too
    it('accepts three signers who each give it', () => {
      expect(run(assertion([{ rank: 92 }, { rank: 95 }, { rank: 98 }]))).toEqual({ accepted: true, issues: [] })
    })
  })

  it('files the refusal under the proof and threshold control, with the code its words read as', () => {
    const bundle = bundleOf(createDeploymentPolicy(profile, {
      acceptedCircleIds: [circle.circleId], expectedSubject: subject, requireNostrSignature: true,
    }))
    const result = verifyProductionDeployment(signed(assertion([{ rank: 92 }, { rank: 95 }, {}])), bundle, {
      now: NOW, trustedPublishers: [bundle.signer],
    })
    const controls = Object.fromEntries(createProductionDecisionReport(result).controls.map(control => [control.id, control.status]))

    expect(result.issues).toEqual([short(3)])
    expect(controls['proof-threshold']).toBe('fail')
    expect(controls['metric-policy']).toBe('pass')
    expect(classifyVerificationError(short(3).message)).toEqual(short(3))
  })

  // Guards, which hold on the parent too: the count is checked only where the
  // signers meet the threshold and the proof verifies, so neither failure
  // gains a second message
  it('gives a proof below the signer threshold only the threshold message', () => {
    const result = verifyUseCaseProfile(assertion([{ rank: 92 }, {}]), profile, {
      acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW,
    })

    expect(result.issues).toEqual([{ code: 'proof.threshold_not_met', message: 'event[0] has fewer than 3 distinct signers', path: 'event[0]' }])
  })

  it('does not count the metric for a proof that does not verify', () => {
    const event = assertion([{ rank: 92 }, { rank: 95 }, {}])
    const republished = { ...event, tags: event.tags.map(tag => tag[0] === 'veil-agg' ? ['veil-agg', 'max'] : tag) }
    const result = verifyUseCaseProfile(republished, profile, { acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW })

    expect((result.issues ?? []).map(issue => issue.code)).toEqual(['proof.aggregate_mismatch'])
  })
})

describe('the first-listed metric where the subject is a ring member', () => {
  describe.each(entryPoints(profile, [ringWithSubject.circleId]))('through %s', (_label, run) => {
    it('sets one signature aside, so three of four signers giving it do not meet three', () => {
      const result = run(assertion([{ rank: 92 }, { rank: 95 }, { rank: 98 }, {}], ringWithSubject))

      expect(result.accepted).toBe(false)
      expect(result.issues).toContainEqual(shortSetAside(3))
    })

    // A guard, which holds on the parent too
    it('accepts four signers who each give it', () => {
      expect(run(assertion([{ rank: 92 }, { rank: 95 }, { rank: 98 }, { rank: 94 }], ringWithSubject)))
        .toEqual({ accepted: true, issues: [] })
    })
  })
})

describe('the first-listed metric under a lowered threshold', () => {
  describe.each(entryPoints(profile, [circle.circleId], { minDistinctSigners: 2 }))('of 2, through %s', (_label, run) => {
    it('refuses two signers of whom one gives it', () => {
      const result = run(assertion([{ rank: 92 }, {}]))

      expect(result.accepted).toBe(false)
      expect(result.issues).toContainEqual(short(2))
    })

    // A guard, which holds on the parent too
    it('accepts three signers of whom two give it', () => {
      expect(run(assertion([{ rank: 92 }, { rank: 95 }, {}]))).toEqual({ accepted: true, issues: [] })
    })
  })

  it('holds it to a threshold of 1 given to the profile verifier', () => {
    const gate = { acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW, minDistinctSigners: 1 }

    expect(verifyUseCaseProfile(assertion([{ reports_cnt_recd: 1 }]), profile, gate).issues).toEqual([short(1)])
    expect(verifyUseCaseProfile(assertion([{ rank: 92 }]), profile, gate).valid).toBe(true)
  })
})

// A deployment's own contributionBounds entry for a metric replaces the
// profile's bound for it whole, so one that leaves out required no longer
// refuses a signature without the metric. The signer count still holds.
describe('a deployment bound on the first-listed metric that leaves out required', () => {
  const entry = 'hazard:plant.example.com:loading-bay-2:2026-05'
  /** A report on the hazard register entry, each signer in turn signing the metrics given */
  function report(metrics: Metrics[]): EventTemplate {
    const contributions = metrics.map((given, index) => contributeIdentifierAssertion(
      circle, entry, '1984', given, members[index].priv, circle.members.indexOf(members[index].pub), { proofVersion: 'v2' },
    ))
    return { ...aggregateIdentifierContributions(circle, entry, '1984', contributions, { proofVersion: 'v2' }), created_at: NOW }
  }

  const ROWS: Array<[string, UseCaseProfile, string, ContributionBound, (metrics: Metrics[]) => EventTemplate, number[]]> = [
    ['the hazard profile, whose own bound requires rank', HAZARD_NEAR_MISS_REPORTS_PROFILE, entry, { min: 0, max: 75, integer: true }, report, [50, 25, 25]],
    ['the onboarding profile, whose rank has no bound', PRIVACY_PRESERVING_ONBOARDING_PROFILE, subject, { min: 0, max: 100 }, assertion, [92, 95, 98]],
  ]

  describe.each(ROWS)('on %s', (_label, useCase, expectedSubject, bound, build, ranks) => {
    const gate = { acceptedCircleIds: [circle.circleId], expectedSubject, contributionBounds: { rank: bound } }
    const plain = createDeploymentPolicy(useCase, gate)
    const bundle = bundleOf(createDeploymentPolicy(useCase, { ...gate, requireNostrSignature: true }))
    const VERIFIERS: Array<[string, (event: EventTemplate) => Run]> = [
      ['verifyDeploymentPolicy', (event) => {
        const result = verifyDeploymentPolicy(event, plain, { now: NOW })
        return { accepted: result.decision === 'accept', issues: result.issues ?? [] }
      }],
      ['verifyDeploymentBundle', (event) => {
        const result = verifyDeploymentBundle(signed(event), bundle, { now: NOW, trustedPublishers: [bundle.signer] })
        return { accepted: result.valid, issues: result.issues ?? [] }
      }],
      ['verifyProductionDeployment', (event) => {
        const result = verifyProductionDeployment(signed(event), bundle, { now: NOW, trustedPublishers: [bundle.signer] })
        return { accepted: result.decision === 'accept', issues: result.issues ?? [] }
      }],
    ]

    it.each(VERIFIERS)('refuses three signers of whom the third gives no metric, through %s', (_verifier, run) => {
      expect(run(build([{ rank: ranks[0] }, { rank: ranks[1] }, {}]))).toEqual({ accepted: false, issues: [short(3)] })
    })

    // A guard, which holds on the parent too
    it.each(VERIFIERS)('accepts three signers who each give it, through %s', (_verifier, run) => {
      expect(run(build(ranks.map(rank => ({ rank }))))).toEqual({ accepted: true, issues: [] })
    })
  })
})

describe('a custom profile whose first-listed metric is optional', () => {
  const [rank, reports] = profile.metrics
  const reportsFirst: UseCaseProfile = { ...profile, id: 'reports-first', metrics: [reports, rank] }
  const gate = { acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW }
  const rankOnly = assertion([{ rank: 30 }, { rank: 35 }, { rank: 40 }])

  it('refuses three signers who each give only the metric listed second', () => {
    const result = verifyUseCaseProfile(rankOnly, reportsFirst, gate)

    expect(result.valid).toBe(false)
    expect(result.issues).toEqual([short(3, 'reports_cnt_recd')])
  })

  // A guard, which holds on the parent too
  it('holds a custom profile\'s first-listed metric to the threshold, so signers who all give it pass', () => {
    expect(verifyUseCaseProfile(rankOnly, profile, gate).valid).toBe(true)
  })
})

// A signature gives the metric only where its signed metrics hold it as their
// own: a name every object answers to, or a field added to Object.prototype,
// is not one it gave
describe('the first-listed metric, as each signature holds it', () => {
  const gate = { acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW }
  const constructorFirst: UseCaseProfile = {
    ...profile,
    id: 'constructor-first',
    metrics: [{ name: 'constructor', meaning: 'A metric named as every object\'s constructor.', direction: 'count' }, ...profile.metrics],
  }
  const giving = (issues: VerificationIssue[] | undefined) => (issues ?? []).filter(issue => issue.message.includes('giving'))

  it('does not count a signature that gives no metric named constructor', () => {
    const result = verifyUseCaseProfile(assertion([{ rank: 92 }, { rank: 95 }, { rank: 98 }]), constructorFirst, gate)

    expect(result.issues).toEqual([short(3, 'constructor')])
  })

  it('counts only the signatures that give a metric named constructor', () => {
    const result = verifyUseCaseProfile(assertion([{ constructor: 1 }, { constructor: 2 }, { rank: 98 }]), constructorFirst, gate)

    expect(giving(result.issues)).toEqual([short(3, 'constructor')])
  })

  // The field is put on Object.prototype only around the call
  it('does not count a signature without the metric where Object.prototype holds a field of its name', () => {
    const event = assertion([{ rank: 92 }, { rank: 95 }, {}])
    const prototype = Object.prototype as Record<string, unknown>
    let result: ReturnType<typeof verifyUseCaseProfile> | undefined
    prototype.rank = 5
    try {
      result = verifyUseCaseProfile(event, profile, gate)
    } finally {
      delete prototype.rank
    }

    expect(result?.issues).toEqual([short(3)])
  })
})

// A profile with no metric has no first-listed metric to hold to the
// threshold, so it is refused as a profile field of the wrong shape, as the
// definition check refuses it
describe('a profile that lists no metric', () => {
  const NO_METRIC: VerificationIssue = {
    code: 'profile.field_invalid',
    message: 'profile.metrics must contain at least one metric',
    path: 'profile.metrics',
  }
  const empty: UseCaseProfile = { ...profile, metrics: [] }
  const gate = { acceptedCircleIds: [circle.circleId], expectedSubject: subject }
  const event = assertion([{ rank: 92 }, { rank: 95 }, {}])

  it('is refused by the profile verifier, which checks nothing else', () => {
    const result = verifyUseCaseProfile(event, empty, { ...gate, now: NOW })

    expect(result.valid).toBe(false)
    expect(result.issues).toEqual([NO_METRIC])
    expect(classifyVerificationError(NO_METRIC.message).code).toBe('profile.field_invalid')
  })

  it('is refused by createDeploymentPolicy', () => {
    expect(() => createDeploymentPolicy(empty, gate)).toThrow('profile.metrics must contain at least one metric')
  })

  it('is refused in a policy, and in a signed bundle that stores it', () => {
    const stored = { ...JSON.parse(JSON.stringify(createDeploymentPolicy(profile, { ...gate, requireNostrSignature: true }))), profile: empty }
    const bundle = createSignedDeploymentBundle(stored as UseCaseDeploymentPolicy, {
      expiresAt: NOW + 600, id: 'no-metric', issuedAt: NOW - 10, privateKey: OPERATOR_KEY,
    })
    const policy = verifyDeploymentPolicy(event, stored as UseCaseDeploymentPolicy, { now: NOW })
    const production = verifyProductionDeployment(signed(event), bundle, { now: NOW, trustedPublishers: [bundle.signer] })

    expect(policy.decision).toBe('reject')
    expect(policy.issues).toEqual([NO_METRIC])
    expect(production.decision).toBe('reject')
    expect(production.issues).toEqual([NO_METRIC])
  })
})

describe('the first-listed metric across a federation', () => {
  const scope = 'first-metric-signers.federation'
  const x = ['a1', 'a2', 'a3', 'a4', 'a5'].map(member)
  const y = ['b1', 'b2', 'b3', 'b4'].map(member)
  const circleA = createTrustCircle([x[0], x[1], x[2], y[0], y[1]].map(key => key.pub), { scope })
  const circleB = createTrustCircle([x[1], x[2], x[3], y[2], y[3]].map(key => key.pub), { scope })
  // The subject is a member of the first ring
  const circleC = createTrustCircle([x[0].pub, x[1].pub, x[2].pub, subject, y[0].pub], { scope })
  const circleD = createTrustCircle([x[1], x[2], x[3], x[4], y[1]].map(key => key.pub), { scope })
  const both = (rank: number): Metrics => ({ rank, reports_cnt_recd: 1 })

  function scoped(ring: TrustCircle, signers: Array<[Member, Metrics]>): EventTemplate {
    const contributions = signers.map(([key, given]) => contributeAssertion(
      ring, subject, given, key.priv, ring.members.indexOf(key.pub), { proofVersion: 'v2' },
    ))
    return { ...aggregateContributions(ring, subject, contributions, { proofVersion: 'v2' }), created_at: NOW }
  }
  const federation = (fromA: Array<[Member, Metrics]>, fromB: Array<[Member, Metrics]>) => [scoped(circleA, fromA), scoped(circleB, fromB)]
  const SHORT = { code: 'federation.threshold_not_met', message: 'federation has fewer than 4 distinct signers giving "rank"' }
  const SHORT_SET_ASIDE = {
    code: 'federation.threshold_not_met',
    message: 'federation has fewer than 4 distinct signers giving "rank" once one is set aside, as the subject is a ring member and may have signed',
  }

  const SHAPES: Array<[string, EventTemplate[]]> = [
    ['the fourth member gives no metric', federation(
      [[x[0], both(80)], [x[1], both(85)], [x[2], both(90)]],
      [[x[1], both(70)], [x[2], both(75)], [x[3], {}]],
    )],
    ['the fourth member gives only another listed metric', federation(
      [[x[0], both(80)], [x[1], both(85)], [x[2], both(90)]],
      [[x[1], both(70)], [x[2], both(75)], [x[3], { reports_cnt_recd: 3 }]],
    )],
    ['no member gives it', federation(
      [[x[0], { reports_cnt_recd: 1 }], [x[1], { reports_cnt_recd: 1 }], [x[2], { reports_cnt_recd: 1 }]],
      [[x[1], { reports_cnt_recd: 1 }], [x[2], { reports_cnt_recd: 1 }], [x[3], { reports_cnt_recd: 1 }]],
    )],
  ]

  describe.each(entryPoints(FEDERATED_MODERATION_PROFILE, [circleA.circleId, circleB.circleId]))('through %s', (_label, run) => {
    it.each(SHAPES)('refuses four distinct signers where %s', (_shape, events) => {
      const result = run(events)

      expect(result.accepted).toBe(false)
      expect(result.issues).toContainEqual(SHORT)
    })

    // Guards, which hold on the parent too
    it('accepts four distinct signers who each give it', () => {
      expect(run(federation(
        [[x[0], both(80)], [x[1], both(85)], [x[2], both(90)]],
        [[x[1], both(70)], [x[2], both(75)], [x[3], both(80)]],
      ))).toEqual({ accepted: true, issues: [] })
    })

    it('counts a member of both circles who gives it in one of them', () => {
      expect(run(federation(
        [[x[0], both(80)], [x[1], {}], [x[2], both(90)]],
        [[x[1], both(70)], [x[2], both(75)], [x[3], both(80)]],
      ))).toEqual({ accepted: true, issues: [] })
    })

    // The count is the federation's, not each event's: the first event has
    // four signers of whom three give it
    it('counts those who give it across the circles, not in each one', () => {
      expect(run(federation(
        [[x[0], both(80)], [x[1], both(85)], [x[2], both(90)], [y[0], {}]],
        [[x[1], both(70)], [x[2], both(75)], [x[3], both(80)]],
      ))).toEqual({ accepted: true, issues: [] })
    })

    it('gives a federation below the signer threshold only the threshold message', () => {
      const result = run(federation([[x[0], both(80)], [x[1], both(85)]], [[x[1], both(70)], [x[2], both(75)]]))

      expect(result.issues.filter(issue => issue.code === 'federation.threshold_not_met'))
        .toEqual([{ code: 'federation.threshold_not_met', message: 'federation has fewer than 4 distinct signers' }])
    })
  })

  describe.each(entryPoints(FEDERATED_MODERATION_PROFILE, [circleC.circleId, circleD.circleId]))('with the subject in a ring, through %s', (_label, run) => {
    it('sets one signature aside, so four of five distinct signers giving it do not meet four', () => {
      const result = run([
        scoped(circleC, [[x[0], both(80)], [x[1], both(85)], [x[2], both(90)]]),
        scoped(circleD, [[x[1], both(70)], [x[2], both(75)], [x[3], both(80)], [x[4], {}]]),
      ])

      expect(result.accepted).toBe(false)
      expect(result.issues).toContainEqual(SHORT_SET_ASIDE)
    })

    // A guard, which holds on the parent too
    it('accepts five distinct signers who each give it', () => {
      expect(run([
        scoped(circleC, [[x[0], both(80)], [x[1], both(85)], [x[2], both(90)]]),
        scoped(circleD, [[x[1], both(70)], [x[2], both(75)], [x[3], both(80)], [x[4], both(85)]]),
      ])).toEqual({ accepted: true, issues: [] })
    })
  })

  it('reads the message as the federation threshold code', () => {
    const result = verifyUseCaseProfile(SHAPES[0][1], FEDERATED_MODERATION_PROFILE, {
      acceptedCircleIds: [circleA.circleId, circleB.circleId], expectedSubject: subject, now: NOW,
    })

    expect(result.issues).toEqual([SHORT])
    expect(classifyVerificationError(SHORT.message)).toEqual(SHORT)
  })
})
