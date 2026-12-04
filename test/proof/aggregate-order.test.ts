import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { lsagSign } from '@forgesworn/ring-sig'
import { createTrustCircle } from '../../src/proof/circle.js'
import {
  contributeAddressableAssertion,
  contributeAssertion,
  contributeEventAssertion,
  contributeIdentifierAssertion,
} from '../../src/proof/contribute.js'
import {
  AGGREGATES,
  aggregateAddressableContributions,
  aggregateContributions,
  aggregateEventContributions,
  aggregateIdentifierContributions,
} from '../../src/proof/aggregate.js'
import type { TypedAggregateOptions } from '../../src/proof/aggregate.js'
import { verifyProof } from '../../src/proof/verify.js'
import type { VerifyLimits, VerifyOptions } from '../../src/proof/verify.js'
import type { EventTemplate } from '../../src/nip85/types.js'
import type { AggregateFn, AggregateName, Contribution, TrustCircle } from '../../src/proof/types.js'

const privKeys = ['a1', 'b2', 'c3', 'd4', 'e5'].map(byte => byte.repeat(32))
const pubKeys = privKeys.map(key => bytesToHex(schnorr.getPublicKey(hexToBytes(key))))
const circle = createTrustCircle(pubKeys)
const at = (member: number, on: TrustCircle = circle): number => on.members.indexOf(pubKeys[member])
const asJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const kTag = 'web'
const address = (slug: string): string => `30023:${'aa'.repeat(32)}:${slug}`
const TIMEOUT = 60_000

interface Aggregator {
  name: string
  /** Two subjects of this aggregator's kind */
  subjects: [string, string]
  /** The tag that names the subject beside the d tag, and the proof version its contributions are signed with */
  subjectTag: 'p' | 'e' | 'a' | 'k'
  version: 'v1' | 'v2'
  /** A member's contribution about a subject, as it reaches the aggregator: as JSON */
  contribute: (subject: string, metrics: Record<string, number>, member: number, on?: TrustCircle) => Contribution
  aggregate: (subject: string, contributions: Contribution[], options?: TypedAggregateOptions, on?: TrustCircle) => EventTemplate
}

const AGGREGATORS: Aggregator[] = [
  {
    name: 'aggregateContributions',
    subjects: ['d1'.repeat(32), 'd2'.repeat(32)],
    subjectTag: 'p',
    version: 'v1',
    contribute: (subject, metrics, member, on = circle) => asJson(contributeAssertion(on, subject, metrics, privKeys[member], at(member, on))),
    aggregate: (subject, contributions, options, on = circle) => aggregateContributions(on, subject, contributions, options),
  },
  {
    name: 'aggregateEventContributions',
    subjects: ['e1'.repeat(32), 'e2'.repeat(32)],
    subjectTag: 'e',
    version: 'v2',
    contribute: (subject, metrics, member, on = circle) => asJson(contributeEventAssertion(on, subject, metrics, privKeys[member], at(member, on))),
    aggregate: (subject, contributions, options, on = circle) => aggregateEventContributions(on, subject, contributions, options),
  },
  {
    name: 'aggregateAddressableContributions',
    subjects: [address('paper-1'), address('paper-2')],
    subjectTag: 'a',
    version: 'v2',
    contribute: (subject, metrics, member, on = circle) => asJson(contributeAddressableAssertion(on, subject, metrics, privKeys[member], at(member, on))),
    aggregate: (subject, contributions, options, on = circle) => aggregateAddressableContributions(on, subject, contributions, options),
  },
  {
    name: 'aggregateIdentifierContributions',
    subjects: ['https://example.com/q1', 'https://example.com/q2'],
    subjectTag: 'k',
    version: 'v2',
    contribute: (subject, metrics, member, on = circle) => asJson(contributeIdentifierAssertion(on, subject, kTag, metrics, privKeys[member], at(member, on))),
    aggregate: (subject, contributions, options, on = circle) => aggregateIdentifierContributions(on, subject, kTag, contributions, options),
  },
]

const signatureTags = (event: EventTemplate): string[][] => event.tags.filter(tag => tag[0] === 'veil-sig')
const otherTags = (event: EventTemplate): string[][] => event.tags.filter(tag => tag[0] !== 'veil-sig')
const imagesOf = (event: EventTemplate): string[] => signatureTags(event).map(tag => tag[2])
const keyImageOrder = (contributions: Contribution[]): string[] => contributions.map(c => c.keyImage).sort()
const metric = (event: EventTemplate, name: string): string | undefined => event.tags.find(tag => tag[0] === name)?.[1]

function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items]
  return items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map(rest => [item, ...rest]))
}

/** The same contributions in descending key-image order: never the order they are published in */
const descending = (contributions: Contribution[]): Contribution[] =>
  [...contributions].sort((a, b) => (a.keyImage < b.keyImage ? 1 : -1))

/** The event with its signature tags in the order the contributions were given */
function inOrderGiven(event: EventTemplate, given: Contribution[]): EventTemplate {
  const byImage = new Map(signatureTags(event).map(tag => [tag[2], tag]))
  return { ...event, tags: [...otherTags(event), ...given.map(c => byImage.get(c.keyImage)!)] }
}

/** The contribution with its key image written in capitals, which verifyProof turns away */
function capitalImage(contribution: Contribution): Contribution {
  const copy = asJson(contribution)
  copy.keyImage = copy.keyImage.toUpperCase()
  copy.signature.keyImage = copy.keyImage
  return copy
}

/** The contribution signed again, with ring-sig itself, under an LSAG domain nostr-veil does not use */
function underOtherDomain(contribution: Contribution, member: number): Contribution {
  const { message, electionId } = contribution.signature
  const signature = lsagSign(message, circle.members, at(member), privKeys[member], electionId, 'example-app')
  return asJson({ signature, keyImage: signature.keyImage, metrics: contribution.metrics })
}

const first: AggregateFn = values => values[0]

/** Members naming their metrics in orders of their own, and not all the same metrics */
const MIXED: Array<Record<string, number>> = [
  { zap_cnt: 1, rank: 10 },
  { rank: 20, comment_cnt: 3 },
  { comment_cnt: 4, zap_cnt: 2, rank: 30 },
  { rank: 40, zap_cnt: 5 },
]
const IN_NAME_ORDER = ['comment_cnt', 'rank', 'zap_cnt']
const metricNames = (event: EventTemplate): string[] => event.tags.map(tag => tag[0]).filter(name => IN_NAME_ORDER.includes(name))

/**
 * The event as published in the order given: its metric tags in the order the
 * contributions given first name them, and its signature tags in that order
 */
function asNamedInOrderGiven(event: EventTemplate, given: Contribution[]): EventTemplate {
  const named: string[] = []
  for (const contribution of given) {
    for (const name of Object.keys(contribution.metrics)) if (!named.includes(name)) named.push(name)
  }
  const metricTag = new Map(event.tags.filter(tag => named.includes(tag[0])).map(tag => [tag[0], tag]))
  const firstMetric = event.tags.findIndex(tag => named.includes(tag[0]))
  const fixed = otherTags(event).filter(tag => !named.includes(tag[0]))
  const byImage = new Map(signatureTags(event).map(tag => [tag[2], tag]))
  return {
    ...event,
    tags: [
      ...fixed.slice(0, firstMetric),
      ...named.map(name => metricTag.get(name)!),
      ...fixed.slice(firstMetric),
      ...given.map(contribution => byImage.get(contribution.keyImage)!),
    ],
  }
}

describe.each(AGGREGATORS)('$name publishes contributions in key-image order', aggregator => {
  const subject = aggregator.subjects[0]
  const contributions = [10, 20, 30, 40].map((rank, member) => aggregator.contribute(subject, { rank }, member))

  it('publishes the same event for every order of the same contributions, its signatures in key-image order', { timeout: TIMEOUT }, () => {
    const published = aggregator.aggregate(subject, contributions)
    expect(imagesOf(published)).toEqual(keyImageOrder(contributions))
    for (const order of permutations(contributions)) {
      expect(aggregator.aggregate(subject, order)).toEqual(published)
    }
  })

  it.each([
    ['a sum of fractions', { aggregate: 'sum' }, {}],
    ['a custom function of the first value', { aggregateFn: first }, { aggregateFn: first }],
  ] as Array<[string, TypedAggregateOptions, VerifyOptions]>)('publishes the same verifiable aggregate for every order under %s', { timeout: TIMEOUT }, (_what, options, verifyOptions) => {
    const fractions = [0.1, 0.2, 0.3].map((weight, member) => aggregator.contribute(subject, { weight }, member))
    const published = aggregator.aggregate(subject, fractions, options)
    expect(verifyProof(published, verifyOptions).valid).toBe(true)
    for (const order of permutations(fractions)) {
      expect(aggregator.aggregate(subject, order, options)).toEqual(published)
    }
  })

  it('leaves the list it is given in its own order', () => {
    const given = descending(contributions)
    const before = [...given]
    aggregator.aggregate(subject, given)
    expect(given.every((contribution, i) => contribution === before[i])).toBe(true)
  })

  it("publishes each subject's signatures in that subject's key-image order", { timeout: TIMEOUT }, () => {
    for (const each of aggregator.subjects) {
      const sent = [0, 1, 2, 3, 4].map(member => aggregator.contribute(each, { rank: 50 }, member))
      expect(imagesOf(aggregator.aggregate(each, sent))).toEqual(keyImageOrder(sent))
    }
  })

  it.each(['median', 'mean', 'sum', 'min', 'max'] as AggregateName[])('gives verifyProof the result it gives for the contributions in the order given, under %s', { timeout: TIMEOUT }, name => {
    const given = descending(contributions)
    const published = aggregator.aggregate(subject, given, { aggregate: name })
    const asGiven = inOrderGiven(published, given)
    expect(imagesOf(published)).not.toEqual(imagesOf(asGiven))
    expect(metric(published, 'rank')).toBe(String(AGGREGATES[name](given.map(c => c.metrics.rank))))

    const optionSets: VerifyOptions[] = [
      {},
      {
        requireAggregate: name,
        expectedKind: published.kind,
        acceptedCircleIds: [circle.circleId],
        rejectSubjectInRing: true,
        contributionBounds: { rank: { min: 0, max: 100, integer: true, required: true } },
        limits: {},
      },
    ]
    for (const options of optionSets) {
      const result = verifyProof(published, options)
      expect(result.valid).toBe(true)
      expect(result.distinctSigners).toBe(given.length)
      expect(result).toEqual(verifyProof(asGiven, options))
    }
  })

  it.each([
    ['a key image written in capitals', () => capitalImage(contributions[1]), undefined, 'would fail verifyProof: key image is invalid'],
    ['a signature under another LSAG domain', () => underOtherDomain(contributions[1], 1), undefined, 'is signed under an LSAG domain nostr-veil does not use'],
    ['a metric name over the limit', () => aggregator.contribute(subject, { ['m'.repeat(65)]: 20 }, 1), {}, 'would fail verifyProof: signed metric name exceeds maximum length (64)'],
  ] as Array<[string, () => Contribution, Partial<VerifyLimits> | undefined, string]>)('names the index the caller gave a contribution it refuses for %s, in every order', { timeout: TIMEOUT }, (_what, make, limits, refusal) => {
    const refused = make()
    for (const order of permutations([contributions[0], refused, contributions[2]])) {
      const index = order.indexOf(refused)
      expect(() => aggregator.aggregate(subject, order, limits === undefined ? undefined : { limits }))
        .toThrow(new RegExp(`^Contribution index ${index} ${refusal.replace(/[()]/g, '\\$&')}$`))
    }
  })

  it('names the first refused contribution in the order the caller gave', { timeout: TIMEOUT }, () => {
    const refused = [capitalImage(contributions[1]), capitalImage(contributions[2])]
    for (const order of permutations([contributions[0], ...refused])) {
      const index = Math.min(order.indexOf(refused[0]), order.indexOf(refused[1]))
      expect(() => aggregator.aggregate(subject, order))
        .toThrow(new RegExp(`^Contribution index ${index} would fail verifyProof: key image is invalid$`))
    }
  })
})

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A contribution with one of its responses altered, so its signature no longer verifies */
function alteredResponse(contribution: Contribution): Contribution {
  const copy = asJson(contribution)
  const response = copy.signature.responses[0]
  copy.signature.responses[0] = response.slice(0, -1) + (response.endsWith('0') ? '1' : '0')
  return copy
}

interface ProofV2Aggregator {
  name: string
  subjects: [string, string]
  /** What the aggregator says of a contribution signed for its other subject, given at this index */
  otherSubject: (index: number) => RegExp
  /** A contribution signed for this subject under another kind or k value, and what the aggregator says of it */
  otherContext: { make: () => Contribution, says: (index: number) => RegExp }
  contribute: (subject: string, metrics: Record<string, number>, member: number) => Contribution
  aggregate: (subject: string, contributions: Contribution[], options?: TypedAggregateOptions) => EventTemplate
}

/** What the v2 context check says of a contribution signed under one context for an event of another */
const signedFor = (signed: [number, string, string], published: [number, string, string]) => (index: number): RegExp =>
  new RegExp(`^Contribution index ${index} was signed for kind ${signed[0]} with ${signed[1]} = ${escaped(signed[2])}, but this event is kind ${published[0]} with ${published[1]} = ${escaped(published[2])}\\. `)

const user = 'd1'.repeat(32)
const eventId = 'e1'.repeat(32)
const paper = address('paper-1')
const identifier = 'https://example.com/q1'

/** Every aggregator, with contributions signed as proof v2 */
const PROOF_V2: ProofV2Aggregator[] = [
  {
    name: 'aggregateContributions',
    subjects: [user, 'd2'.repeat(32)],
    otherSubject: signedFor([30382, 'p', 'd2'.repeat(32)], [30382, 'p', user]),
    otherContext: {
      make: () => asJson(contributeEventAssertion(circle, user, { rank: 20 }, privKeys[1], at(1))),
      says: signedFor([30383, 'e', user], [30382, 'p', user]),
    },
    contribute: (subject, metrics, member) => asJson(contributeAssertion(circle, subject, metrics, privKeys[member], at(member), { proofVersion: 'v2' })),
    aggregate: (subject, contributions, options) => aggregateContributions(circle, subject, contributions, options),
  },
  {
    name: 'aggregateEventContributions',
    subjects: [eventId, 'e2'.repeat(32)],
    otherSubject: signedFor([30383, 'e', 'e2'.repeat(32)], [30383, 'e', eventId]),
    otherContext: {
      make: () => asJson(contributeAssertion(circle, eventId, { rank: 20 }, privKeys[1], at(1), { proofVersion: 'v2' })),
      says: signedFor([30382, 'p', eventId], [30383, 'e', eventId]),
    },
    contribute: (subject, metrics, member) => asJson(contributeEventAssertion(circle, subject, metrics, privKeys[member], at(member))),
    aggregate: (subject, contributions, options) => aggregateEventContributions(circle, subject, contributions, options),
  },
  {
    name: 'aggregateAddressableContributions',
    subjects: [paper, address('paper-2')],
    otherSubject: signedFor([30384, 'a', address('paper-2')], [30384, 'a', paper]),
    otherContext: {
      make: () => asJson(contributeIdentifierAssertion(circle, paper, kTag, { rank: 20 }, privKeys[1], at(1))),
      says: signedFor([30385, 'k', kTag], [30384, 'a', paper]),
    },
    contribute: (subject, metrics, member) => asJson(contributeAddressableAssertion(circle, subject, metrics, privKeys[member], at(member))),
    aggregate: (subject, contributions, options) => aggregateAddressableContributions(circle, subject, contributions, options),
  },
  {
    name: 'aggregateIdentifierContributions',
    subjects: [identifier, 'https://example.com/q2'],
    // The v2 context holds the k value, not the identifier, which the election id holds
    otherSubject: index => new RegExp(`^Signature electionId does not match trust circle subject at contribution index ${index}$`),
    otherContext: {
      make: () => asJson(contributeIdentifierAssertion(circle, identifier, 'isbn', { rank: 20 }, privKeys[1], at(1))),
      says: signedFor([30385, 'k', 'isbn'], [30385, 'k', kTag]),
    },
    contribute: (subject, metrics, member) => asJson(contributeIdentifierAssertion(circle, subject, kTag, metrics, privKeys[member], at(member))),
    aggregate: (subject, contributions, options) => aggregateIdentifierContributions(circle, subject, kTag, contributions, options),
  },
]

describe.each(PROOF_V2)('$name names the index the caller gave a contribution the checks before publishing refuse', aggregator => {
  const subject = aggregator.subjects[0]
  const sound = [0, 2].map(member => aggregator.contribute(subject, { rank: 10 * (member + 1) }, member))
  const bounds: TypedAggregateOptions = { contributionBounds: { rank: { max: 100 } } }

  it.each([
    ['signed for another subject', () => aggregator.contribute(aggregator.subjects[1], { rank: 20 }, 1), undefined, aggregator.otherSubject],
    ['signed for this subject under another kind or k value', aggregator.otherContext.make, undefined, aggregator.otherContext.says],
    ['outside the contribution bounds', () => aggregator.contribute(subject, { rank: 120 }, 1), bounds,
      (index: number) => new RegExp(`^Contribution index ${index} metric "rank" value 120 is above the contribution maximum 100$`)],
    ['whose signature has a response altered', () => alteredResponse(aggregator.contribute(subject, { rank: 20 }, 1)), undefined,
      (index: number) => new RegExp(`^Invalid LSAG signature at contribution index ${index}$`)],
  ] as Array<[string, () => Contribution, TypedAggregateOptions | undefined, (index: number) => RegExp]>)('a contribution %s, in every order', { timeout: TIMEOUT }, (_what, make, options, says) => {
    const refused = make()
    for (const order of permutations([sound[0], refused, sound[1]])) {
      expect(() => aggregator.aggregate(subject, order, options)).toThrow(says(order.indexOf(refused)))
    }
  })
})

describe.each(AGGREGATORS)('$name publishes its metric tags in name order', aggregator => {
  const subject = aggregator.subjects[0]
  const contributions = MIXED.map((metrics, member) => aggregator.contribute(subject, metrics, member))

  it('publishes the same event, its metric tags in name order, for every order of contributions that each name their metrics in their own order', { timeout: TIMEOUT }, () => {
    const published = aggregator.aggregate(subject, contributions)
    expect(metricNames(published)).toEqual(IN_NAME_ORDER)
    for (const order of permutations(contributions)) {
      expect(aggregator.aggregate(subject, order)).toEqual(published)
    }
  })

  it('orders metric names by UTF-16 code unit, as Array.prototype.sort orders strings', () => {
    const named: Array<Record<string, number>> = [
      { alpha_cnt: 1, Zeta_cnt: 2, 20: 3, 100: 4 },
      { Zeta_cnt: 5, alpha_cnt: 6, 100: 7 },
      { alpha_cnt: 8, 20: 9, Zeta_cnt: 10 },
    ]
    const sent = named.map((metrics, member) => aggregator.contribute(subject, metrics, member))
    const names = ['alpha_cnt', 'Zeta_cnt', '20', '100']
    const published = aggregator.aggregate(subject, sent).tags.map(tag => tag[0]).filter(name => names.includes(name))
    expect(published).toEqual(['100', '20', 'Zeta_cnt', 'alpha_cnt'])
  })

  it('keeps every other tag in its place', () => {
    const scoped = createTrustCircle(pubKeys, { scope: 'fed-1' })
    const sent = MIXED.slice(0, 3).map((metrics, member) => aggregator.contribute(subject, metrics, member, scoped))
    const event = aggregator.aggregate(subject, sent, { expiration: 1_900_000_000, alt: 'A score' }, scoped)
    expect(event.tags.map(tag => tag[0])).toEqual([
      'd', aggregator.subjectTag, 'expiration', 'alt', ...IN_NAME_ORDER, 'veil-ring', 'veil-threshold', 'veil-agg',
      ...(aggregator.version === 'v2' ? ['veil-version'] : []), 'veil-scope', 'veil-sig', 'veil-sig', 'veil-sig',
    ])
  })

  it('aggregates and checks each metric in the order the contributions given name them', () => {
    const named = aggregator.contribute(subject, { zap_cnt: 1e308, rank: 1e308 }, 0)
    const reversed = aggregator.contribute(subject, { rank: 1e308, zap_cnt: 1e308 }, 1)
    expect(() => aggregator.aggregate(subject, [named, reversed], { aggregate: 'sum' }))
      .toThrow(/^aggregateFn returned non-finite value for metric "zap_cnt": Infinity$/)
    expect(() => aggregator.aggregate(subject, [reversed, named], { aggregate: 'sum' }))
      .toThrow(/^aggregateFn returned non-finite value for metric "rank": Infinity$/)
  })

  it('gives verifyProof the result it gives for the event as the contributions given name their metrics', { timeout: TIMEOUT }, () => {
    const given = descending(contributions)
    const published = aggregator.aggregate(subject, given)
    const asNamed = asNamedInOrderGiven(published, given)
    expect(metricNames(published)).not.toEqual(metricNames(asNamed))

    const optionSets: VerifyOptions[] = [
      {},
      {
        requireAggregate: 'median',
        expectedKind: published.kind,
        acceptedCircleIds: [circle.circleId],
        rejectSubjectInRing: true,
        contributionBounds: { rank: { min: 0, max: 100, integer: true, required: true } },
        limits: {},
      },
    ]
    for (const options of optionSets) {
      const result = verifyProof(published, options)
      expect(result.valid).toBe(true)
      expect(result).toEqual(verifyProof(asNamed, options))
    }
  })
})
