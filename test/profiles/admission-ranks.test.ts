import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  FEDERATED_MODERATION_PROFILE,
  RELAY_COMMUNITY_ADMISSION_PROFILE,
  aggregateContributions,
  contributeAssertion,
  createAdmissionChallenge,
  createAdmissionPresentation,
  createDeploymentPolicy,
  createSignedDeploymentBundle,
  createTrustCircle,
  signEvent,
  verifyAdmissionRequest,
} from '../../src/index.js'
import type {
  AdmissionDecision,
  EventTemplate,
  SignedDeploymentBundle,
  UseCaseProfile,
  VerifyAdmissionRequestOptions,
} from '../../src/index.js'

// An admission request is decided from the lowest rank among the events it is
// given, whatever their order, so in a federation the circle that scores
// lowest sets the band. Where any event gives no rank once as a number, the
// decision goes no higher than manual-review. A deployment of one event reads
// as before. The built-in profiles list rank first, and the profile verifier
// refuses a request whose events between them carry it from fewer signers than
// the threshold, so under the built-in profile the cap is held where a
// federation's other events carry rank from enough signers and would put it
// above manual-review, and it is held under a profile that lists another metric
// first.

const NOW = 1_778_000_000
const OPERATOR_KEY = '44'.repeat(32)
const PUBLISHER_KEY = '77'.repeat(32)
const AUDIENCE = 'relay:wss://relay.example.com'
const SCOPE = 'admission.ranks'

function key(byte: string) {
  const priv = byte.repeat(32)
  return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
}

const applicant = key('5a')
const groups = [['61', '62', '63'], ['64', '65', '66'], ['67', '68', '69']].map(bytes => bytes.map(key))
const circles = groups.map(group => createTrustCircle(group.map(member => member.pub), { scope: SCOPE }))

type Metrics = Record<string, number>
type Read = { decision: AdmissionDecision; rank: number | null; valid: boolean }

// An event from one circle about the applicant, its first `signers` members
// each giving the same metrics, so a median gives exactly those values
const made = new Map<string, EventTemplate>()
function assertion(circle: number, metrics: Metrics, signers = 2): EventTemplate {
  const id = `${circle}:${signers}:${JSON.stringify(metrics)}`
  const known = made.get(id)
  if (known !== undefined) return known
  const ring = circles[circle]
  const contributions = groups[circle].slice(0, signers).map(member => contributeAssertion(
    ring, applicant.pub, metrics, member.priv, ring.members.indexOf(member.pub), { proofVersion: 'v2' },
  ))
  const event = signEvent({
    ...aggregateContributions(ring, applicant.pub, contributions, { proofVersion: 'v2' }),
    created_at: NOW,
  }, PUBLISHER_KEY)
  made.set(id, event)
  return event
}

/** The same event with other tags, signed again by its publisher */
function retagged(event: EventTemplate, tags: (tags: string[][]) => string[][]): EventTemplate {
  return signEvent({ kind: event.kind, tags: tags(event.tags), content: event.content, created_at: event.created_at }, PUBLISHER_KEY)
}

function bundleFor(profile: UseCaseProfile, accepted: number[]): SignedDeploymentBundle {
  const policy = createDeploymentPolicy(profile, {
    acceptedCircleIds: accepted.map(index => circles[index].circleId),
    expectedSubject: applicant.pub,
    metricPolicies: { rank: { min: 0, max: 100, integer: true } },
    now: NOW,
    requireNostrSignature: true,
  })
  return createSignedDeploymentBundle(policy, {
    expiresAt: NOW + 600, id: 'admission-ranks', issuedAt: NOW - 10, privateKey: OPERATOR_KEY,
  })
}

const federationBundle = bundleFor(FEDERATED_MODERATION_PROFILE, [0, 1, 2])
const loneBundle = bundleFor(RELAY_COMMUNITY_ADMISSION_PROFILE, [0])
// The built-in federated profile with its two metrics the other way round, so
// that an event can give no rank and still carry the first-listed metric
const [rankMetric, reportsMetric] = FEDERATED_MODERATION_PROFILE.metrics
const REPORTS_FIRST: UseCaseProfile = {
  ...FEDERATED_MODERATION_PROFILE,
  id: 'admission-ranks-reports-first',
  metrics: [reportsMetric, rankMetric],
}
const reportsFirstBundle = bundleFor(REPORTS_FIRST, [0, 1, 2])
const challenge = createAdmissionChallenge({
  applicantPubkey: applicant.pub, audience: AUDIENCE, expiresAt: NOW + 60, issuedAt: NOW, nonce: 'ab'.repeat(32),
})
const presentation = createAdmissionPresentation(challenge, applicant.priv, { createdAt: NOW + 1 })
const BANDS: Partial<VerifyAdmissionRequestOptions> = { admitRank: 90, rateLimitRank: 75, manualReviewRank: 50 }

function admission(
  events: EventTemplate | EventTemplate[],
  bundle: SignedDeploymentBundle,
  bands: Partial<VerifyAdmissionRequestOptions> = BANDS,
): Read {
  const result = verifyAdmissionRequest(events, bundle, challenge, presentation, {
    ...bands, expectedAudience: AUDIENCE, now: NOW + 1, trustedPublishers: [bundle.signer],
  })
  return { decision: result.decision, rank: result.rank, valid: result.valid }
}

/** The request read, with the issues that name a metric too few signers gave */
function refusal(
  events: EventTemplate | EventTemplate[],
  bundle: SignedDeploymentBundle,
  bands: Partial<VerifyAdmissionRequestOptions> = BANDS,
): Read & { giving: string[] } {
  const result = verifyAdmissionRequest(events, bundle, challenge, presentation, {
    ...bands, expectedAudience: AUDIENCE, now: NOW + 1, trustedPublishers: [bundle.signer],
  })
  const giving = (result.deployment.issues ?? []).filter(issue => issue.message.includes(' giving ')).map(issue => issue.message)
  return { decision: result.decision, rank: result.rank, valid: result.valid, giving }
}

/** Every order of the items */
function orders<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]]
  return items.flatMap((item, index) =>
    orders([...items.slice(0, index), ...items.slice(index + 1)]).map(rest => [item, ...rest]))
}

/** The request read for each order of the events, keyed by that order */
function everyOrder(
  events: Array<[string, EventTemplate]>,
  bands?: Partial<VerifyAdmissionRequestOptions>,
  bundle = federationBundle,
  read: typeof admission = admission,
) {
  return Object.fromEntries(orders(events).map(order => [
    order.map(([label]) => label).join(', '),
    read(order.map(([, event]) => event), bundle, bands),
  ]))
}

function sameForEveryOrder<T>(events: Array<[string, EventTemplate]>, read: T) {
  return Object.fromEntries(orders(events).map(order => [order.map(([label]) => label).join(', '), read]))
}

describe('the admission rank of a federation', () => {
  // The ranks each circle's event gives, the bands they are read against, and
  // the decision the lowest of them gives
  const cases: Array<[string, number[], Partial<VerifyAdmissionRequestOptions>, AdmissionDecision]> = [
    ['two circles either side of admitRank', [95, 80], BANDS, 'rate-limit'],
    ['two circles either side of rateLimitRank', [80, 60], BANDS, 'manual-review'],
    ['two circles either side of manualReviewRank', [60, 40], BANDS, 'deny'],
    ['two circles both at or above admitRank', [99, 90], BANDS, 'admit'],
    ['three circles either side of admitRank', [99, 95, 80], BANDS, 'rate-limit'],
    ['three circles either side of rateLimitRank', [95, 80, 60], BANDS, 'manual-review'],
    ['three circles either side of manualReviewRank', [95, 80, 40], BANDS, 'deny'],
    ['three circles all at or above admitRank', [99, 95, 91], BANDS, 'admit'],
  ]

  for (const [label, ranks, bands, decision] of cases) {
    it(`reads the lowest rank of ${label}, ${ranks.join(' and ')}, the same in every order`, () => {
      const events = ranks.map((rank, circle): [string, EventTemplate] => [`${rank}`, assertion(circle, { rank })])
      const read = { decision, rank: Math.min(...ranks), valid: true }

      expect(everyOrder(events, bands)).toEqual(sameForEveryOrder(events, read))
    })
  }
})

// A rank an event gives, or none: an event that gives none gives another metric
type Slot = number | 'none'
const metricsFor = (slot: Slot): Metrics => (slot === 'none' ? { reports_cnt_recd: 1 } : { rank: slot })
// Under the profile that lists reports_cnt_recd first, every event gives it,
// and a rank where it has one
const reportsWith = (slot: Slot): Metrics => (slot === 'none' ? { reports_cnt_recd: 1 } : { reports_cnt_recd: 1, rank: slot })
const slotName = (slot: Slot) => (slot === 'none' ? 'no rank' : `${slot}`)
// The decisions from the most to the least that a request is allowed
const STANDING: Record<AdmissionDecision, number> = { admit: 3, 'rate-limit': 2, 'manual-review': 1, deny: 0, revoke: -1 }
const BAND_SETTINGS: Array<[string, Partial<VerifyAdmissionRequestOptions>]> = [
  ['the default bands', {}],
  ['manualReviewRank 50', { manualReviewRank: 50 }],
]

// The events, by the rank each circle's event gives, and the rank and decision
// under the default bands and under manualReviewRank 50
type Outcome = [number | null, AdmissionDecision]

describe('a federation with ranks given and missing', () => {
  // Under the built-in profile. In the last three rows the other two events
  // carry rank from four signers, as many as the threshold, so the event with
  // none is read. It caps the decision where the lowest rank would admit (92)
  // or rate-limit (80). With 40 the band is manual-review already, or deny
  // under manualReviewRank 50, so the cap changes nothing there.
  const rows: Array<[Slot[], Outcome, Outcome]> = [
    [[95, 80], [80, 'rate-limit'], [80, 'rate-limit']],
    [[95, 92], [92, 'admit'], [92, 'admit']],
    [[80, 78], [78, 'rate-limit'], [78, 'rate-limit']],
    [[95, 20], [20, 'manual-review'], [20, 'deny']],
    [[95, 92, 'none'], [92, 'manual-review'], [92, 'manual-review']],
    [[95, 80, 'none'], [80, 'manual-review'], [80, 'manual-review']],
    [[95, 40, 'none'], [40, 'manual-review'], [40, 'deny']],
  ]

  for (const [slots, ...outcomes] of rows) {
    for (const [[bandsName, bands], [rank, decision]] of BAND_SETTINGS.map((setting, index) => [setting, outcomes[index]] as const)) {
      const read = rank === null ? 'no rank' : `rank ${rank}`
      it(`gives ${decision}, with ${read}, for ${slots.map(slotName).join(' and ')} under ${bandsName}, in every order`, () => {
        const events = slots.map((slot, circle): [string, EventTemplate] =>
          [`${slotName(slot)} (circle ${circle})`, assertion(circle, metricsFor(slot))])

        expect(everyOrder(events, bands)).toEqual(sameForEveryOrder(events, { decision, rank, valid: true }))
      })
    }
  }
})

describe('a federation whose events carry rank from fewer signers than the threshold', () => {
  // Under the built-in profile, which lists rank first: the profile verifier
  // refuses each of these, as fewer than four of the signers give rank
  const rows: Array<[Slot[], number | null]> = [
    [[95, 'none'], 95],
    [[40, 'none'], 40],
    [['none', 'none', 95], 95],
    [['none', 'none'], null],
  ]

  for (const [slots, rank] of rows) {
    for (const [bandsName, bands] of BAND_SETTINGS) {
      it(`denies ${slots.map(slotName).join(' and ')} under ${bandsName}, naming rank, in every order`, () => {
        const events = slots.map((slot, circle): [string, EventTemplate] =>
          [`${slotName(slot)} (circle ${circle})`, assertion(circle, metricsFor(slot))])

        expect(everyOrder(events, bands, federationBundle, refusal)).toEqual(sameForEveryOrder(events, {
          decision: 'deny', rank, valid: false, giving: ['federation has fewer than 4 distinct signers giving "rank"'],
        }))
      })
    }
  }
})

describe('a federation with ranks given and missing, under a profile that lists another metric first', () => {
  // Every event gives reports_cnt_recd, the profile's first-listed metric, so
  // an event with no rank is read, and caps the decision
  const rows: Array<[Slot[], Outcome, Outcome]> = [
    [[95, 'none'], [95, 'manual-review'], [95, 'manual-review']],
    [[40, 'none'], [40, 'manual-review'], [40, 'deny']],
    [['none', 'none', 95], [95, 'manual-review'], [95, 'manual-review']],
    [['none', 'none'], [null, 'manual-review'], [null, 'manual-review']],
  ]

  for (const [slots, ...outcomes] of rows) {
    for (const [[bandsName, bands], [rank, decision]] of BAND_SETTINGS.map((setting, index) => [setting, outcomes[index]] as const)) {
      const read = rank === null ? 'no rank' : `rank ${rank}`
      it(`gives ${decision}, with ${read}, for ${slots.map(slotName).join(' and ')} under ${bandsName}, in every order`, () => {
        const events = slots.map((slot, circle): [string, EventTemplate] =>
          [`${slotName(slot)} (circle ${circle})`, assertion(circle, reportsWith(slot))])

        expect(everyOrder(events, bands, reportsFirstBundle)).toEqual(sameForEveryOrder(events, { decision, rank, valid: true }))
      })
    }
  }
})

describe('a federation with an event whose rank cannot be read', () => {
  it('reads the rank of the other event where one gives its rank twice, and denies it, in every order', () => {
    const twice = retagged(assertion(1, { rank: 95 }), tags => [...tags, ['rank', '95']])
    const events: Array<[string, EventTemplate]> = [['99', assertion(0, { rank: 99 })], ['95 twice', twice]]

    expect(everyOrder(events)).toEqual(sameForEveryOrder(events, { decision: 'deny', rank: 99, valid: false }))
  })

  it('reads the rank of the other event where one gives a rank that is not a number, and denies it, in every order', () => {
    const word = retagged(assertion(1, { rank: 95 }), tags => tags.map(tag => (tag[0] === 'rank' ? ['rank', 'high'] : tag)))
    const events: Array<[string, EventTemplate]> = [['99', assertion(0, { rank: 99 })], ['a word', word]]

    expect(everyOrder(events)).toEqual(sameForEveryOrder(events, { decision: 'deny', rank: 99, valid: false }))
  })
})

describe('adding an event to a federation', () => {
  // A federation one circle can make, so that one event is a deployment too.
  // Each value has a circle of two for each time it can appear in a set, and
  // one member signs that circle's event, so a set with one more value holds
  // the same events and one more. The profile lists reports_cnt_recd first,
  // and every event gives it, so every set verifies, those with no rank too.
  const VALUES: Slot[] = [95, 80, 60, 40, 'none']
  const MOST = 4
  const pairs = Array.from({ length: VALUES.length * MOST }, (_, index) =>
    [0x80 + 2 * index, 0x81 + 2 * index].map(byte => key(byte.toString(16))))
  const rings = pairs.map(pair => createTrustCircle(pair.map(member => member.pub), { scope: SCOPE }))
  const profile: UseCaseProfile = {
    ...REPORTS_FIRST,
    id: 'admission-ranks-federation',
    federation: { minCircles: 1, requireScope: true },
    minDistinctSigners: 1,
  }
  const bundle = createSignedDeploymentBundle(createDeploymentPolicy(profile, {
    acceptedCircleIds: rings.map(ring => ring.circleId),
    expectedSubject: applicant.pub,
    metricPolicies: { rank: { min: 0, max: 100, integer: true } },
    now: NOW,
    requireNostrSignature: true,
  }), { expiresAt: NOW + 600, id: 'admission-ranks-sweep', issuedAt: NOW - 10, privateKey: OPERATOR_KEY })

  const signed = new Map<number, EventTemplate>()
  /** The event for the nth time a value appears in a set */
  function eventFor(value: Slot, nth: number): EventTemplate {
    const index = VALUES.indexOf(value) * MOST + nth
    const known = signed.get(index)
    if (known !== undefined) return known
    const ring = rings[index]
    const signer = pairs[index][0]
    const event = signEvent({
      ...aggregateContributions(ring, applicant.pub, [contributeAssertion(
        ring, applicant.pub, reportsWith(value), signer.priv, ring.members.indexOf(signer.pub), { proofVersion: 'v2' },
      )], { proofVersion: 'v2' }),
      created_at: NOW,
    }, PUBLISHER_KEY)
    signed.set(index, event)
    return event
  }
  const eventsOf = (set: Slot[]) => set.map((value, at) => eventFor(value, set.slice(0, at).filter(other => other === value).length))
  const sorted = (set: Slot[]) => [...set].sort((a, b) => VALUES.indexOf(a) - VALUES.indexOf(b))
  const nameOf = (set: Slot[]) => set.map(slotName).join(', ')

  // Every set of one to MOST values, in the order of VALUES
  const sets: Slot[][] = []
  const grow = (set: Slot[], from: number): void => {
    if (set.length > 0) sets.push(set)
    if (set.length === MOST) return
    for (let at = from; at < VALUES.length; at++) grow([...set, VALUES[at]], at)
  }
  grow([], 0)

  // About 8 s alone on a fast machine: 125 sets, each verified in full
  for (const [bandsName, bands] of BAND_SETTINGS) {
    it(`never raises the decision, and reads the lowest rank given, for every set of one to four events under ${bandsName}`, { timeout: 120_000 }, () => {
      const read = new Map(sets.map(set => [nameOf(set), admission(eventsOf(set), bundle, bands)]))
      const misread: string[] = []
      const raised: string[] = []
      for (const set of sets) {
        const before = read.get(nameOf(set))!
        const given = set.filter((value): value is number => value !== 'none')
        const lowest = given.length === 0 ? null : Math.min(...given)
        if (!before.valid || !Object.is(before.rank, lowest)) misread.push(`${nameOf(set)}: ${JSON.stringify(before)}`)
        if (set.length === MOST) continue
        for (const value of VALUES) {
          const after = read.get(nameOf(sorted([...set, value])))!
          if (STANDING[after.decision] > STANDING[before.decision]) {
            raised.push(`${nameOf(set)} gives ${before.decision}, and with ${slotName(value)} ${after.decision}`)
          }
        }
      }

      expect({ sets: sets.length, misread, raised }).toEqual({ sets: 125, misread: [], raised: [] })
    })
  }
})

describe('the admission rank of one event', () => {
  // A vouch given alone, signed by all three members of its circle, as the
  // admission profile needs
  const lone = (metrics: Metrics) => assertion(0, metrics, 3)
  const shapes: Array<[string, () => EventTemplate, Read]> = [
    ['a rank in the admit band', () => lone({ rank: 95 }), { decision: 'admit', rank: 95, valid: true }],
    ['a rank in the rate-limit band', () => lone({ rank: 80 }), { decision: 'rate-limit', rank: 80, valid: true }],
    ['a rank in the manual-review band', () => lone({ rank: 60 }), { decision: 'manual-review', rank: 60, valid: true }],
    ['a rank below manualReviewRank', () => lone({ rank: 40 }), { decision: 'deny', rank: 40, valid: true }],
    ['its rank twice', () => retagged(lone({ rank: 95 }), tags => [...tags, ['rank', '95']]), { decision: 'deny', rank: null, valid: false }],
    [
      'a rank that is not a number',
      () => retagged(lone({ rank: 95 }), tags => tags.map(tag => (tag[0] === 'rank' ? ['rank', 'high'] : tag))),
      { decision: 'deny', rank: null, valid: false },
    ],
    [
      'a rank above the policy maximum',
      () => retagged(lone({ rank: 95 }), tags => tags.map(tag => (tag[0] === 'rank' ? ['rank', '1000'] : tag))),
      { decision: 'deny', rank: 1000, valid: false },
    ],
  ]

  for (const [label, make, read] of shapes) {
    it(`reads ${label} as before, given alone or in a list of one (guard)`, () => {
      const event = make()

      expect({ alone: admission(event, loneBundle), listed: admission([event], loneBundle) })
        .toEqual({ alone: read, listed: read })
    })
  }

  // The admission profile lists rank first, so a vouch that gives no rank is
  // refused, as none of its signers gave it
  it('denies a vouch with no rank, given alone or in a list of one, naming rank', () => {
    const event = lone({ reports_cnt_recd: 1 })
    const read = { decision: 'deny', rank: null, valid: false, giving: ['event[0] has fewer than 3 distinct signers giving "rank"'] }

    expect({ alone: refusal(event, loneBundle), listed: refusal([event], loneBundle) }).toEqual({ alone: read, listed: read })
  })
})
