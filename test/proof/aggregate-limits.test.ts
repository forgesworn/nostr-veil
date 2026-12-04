import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { lsagSign } from '@forgesworn/ring-sig'
import { canonicalMessageV2, createTrustCircle, electionIdV2 } from '../../src/proof/circle.js'
import {
  contributeAddressableAssertion,
  contributeAssertion,
  contributeEventAssertion,
  contributeIdentifierAssertion,
} from '../../src/proof/contribute.js'
import {
  aggregateAddressableContributions,
  aggregateContributions,
  aggregateEventContributions,
  aggregateIdentifierContributions,
} from '../../src/proof/aggregate.js'
import { verifyProof } from '../../src/proof/verify.js'
import type { VerifyLimits, VerifyOptions } from '../../src/proof/verify.js'
import type { EventTemplate } from '../../src/nip85/types.js'
import type { AggregateName, Contribution, ProofVerification, ProofVersion, TrustCircle } from '../../src/proof/types.js'

const privKeys = ['11', '22', '33'].map(byte => byte.repeat(32))
const pubKeys = privKeys.map(key => bytesToHex(schnorr.getPublicKey(hexToBytes(key))))
const circle = createTrustCircle(pubKeys)
const scoped = createTrustCircle(pubKeys, { scope: 'fed-1' })
const subject = 'dd'.repeat(32)
const eventId = 'e1'.repeat(32)
const address = `30023:${'aa'.repeat(32)}:paper-1`
const identifier = `https://example.com/${'a'.repeat(300)}`
const longName = 'm'.repeat(65)
const at = (on: TrustCircle, member: number): number => on.members.indexOf(pubKeys[member])
const asJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const USER_CONTEXT = { kind: 30382, subjectTag: 'p', subjectTagValue: subject } as const

/** Every limit verifyProof applies, lifted */
const LIFTED: VerifyLimits = {
  maxRingSize: Infinity,
  maxSigPayloadBytes: Infinity,
  maxSignedMessageBytes: Infinity,
  maxMetricCount: Infinity,
  maxMetricNameLength: Infinity,
  maxTagCount: Infinity,
  maxSubjectLength: Infinity,
}

/** One member's contribution about the kind 30382 subject, as it reaches the aggregator: as JSON */
function fromMember(metrics: Record<string, number>, member: number, proofVersion: ProofVersion = 'v2', on: TrustCircle = circle): Contribution {
  return asJson(contributeAssertion(on, subject, metrics, privKeys[member], at(on, member), { proofVersion }))
}

/** Members 0, 1 and so on contributing these metrics, in that order */
const fromMembers = (metrics: Array<Record<string, number>>, proofVersion: ProofVersion = 'v2', on: TrustCircle = circle): Contribution[] =>
  metrics.map((each, member) => fromMember(each, member, proofVersion, on))

/** A contribution signed with ring-sig itself under another LSAG domain */
function underDomain(metrics: Record<string, number>, member: number, domain: string): Contribution {
  const message = canonicalMessageV2(circle.circleId, subject, metrics, USER_CONTEXT)
  const signature = lsagSign(message, circle.members, at(circle, member), privKeys[member], electionIdV2(circle.circleId, subject, USER_CONTEXT), domain)
  return asJson({ signature, keyImage: signature.keyImage, metrics })
}

function rewrittenKeyImage(contribution: Contribution): Contribution {
  const copy = asJson(contribution)
  copy.keyImage = copy.keyImage.toUpperCase()
  copy.signature.keyImage = copy.keyImage
  return copy
}

/** A build of one input, with these options beside its own */
type Build = (extra: object) => EventTemplate
/** The contributions each build hands the aggregator, in the order it hands them */
const handedBy = new Map<Build, Contribution[]>()
/** A build that hands the aggregator these contributions */
function handing(contributions: Contribution[], aggregate: (handed: Contribution[], extra: object) => EventTemplate): Build {
  const build: Build = extra => aggregate(contributions, extra)
  handedBy.set(build, contributions)
  return build
}
/** What a build gives, as JSON, or the message it throws */
type Outcome = { gives: string } | { throws: string }

function outcome(build: () => EventTemplate): Outcome {
  try {
    return { gives: JSON.stringify(build()) }
  } catch (error) {
    return { throws: (error as Error).message }
  }
}

// Every contribution is signed once, here: a ring signature is random, so a
// build is handed the same contributions each time, to build the same event
const v1 = fromMembers([{ rank: 50 }, { rank: 60 }, { rank: 70 }], 'v1')
const v2 = fromMembers([{ rank: 50 }, { rank: 60 }, { rank: 70 }])
const manyMetrics = Object.fromEntries(Array.from({ length: 129 }, (_, n) => [`m${n}`, 50]))
const signed = {
  longName: fromMember({ [longName]: 50 }, 0),
  manyMetrics: fromMember(manyMetrics, 0),
  hugeName: fromMember({ ['\\'.repeat(32500)]: 50 }, 0),
  inScope: fromMembers([{ rank: 1 }, { rank: 0 }], 'v1', scoped),
  differentNames: fromMembers([{ rank: 50, followers: 1200 }, { rank: 60 }]),
}
const typed = {
  event: [0, 1, 2].map(member => asJson(contributeEventAssertion(circle, eventId, { rank: 50 + member }, privKeys[member], at(circle, member)))),
  addressable: [0, 1, 2].map(member => asJson(contributeAddressableAssertion(circle, address, { rank: 50 + member }, privKeys[member], at(circle, member)))),
  identifier: [0, 1, 2].map(member => asJson(contributeIdentifierAssertion(circle, identifier, 'web', { rank: 50 + member }, privKeys[member], at(circle, member)))),
}

// Two of the three members contribute to each input
const sound = handing(v2.slice(0, 2), (handed, extra) => aggregateContributions(circle, subject, handed, { ...extra }))
const overName = handing([signed.longName, v2[1]], (handed, extra) => aggregateContributions(circle, subject, handed, { ...extra }))

/** Inputs that each verify with every limit lifted, through every aggregator */
const inputs: Array<[string, Build]> = [
  ['aggregateContributions, v2, with expiration and alt, its members signing different metric names', handing(signed.differentNames, (handed, extra) => aggregateContributions(circle, subject, handed, { expiration: 1_900_000_000, alt: 'An anonymous score', ...extra }))],
  ['aggregateContributions, v1, in a scoped circle, under sum', handing(signed.inScope, (handed, extra) => aggregateContributions(scoped, subject, handed, { aggregate: 'sum' as AggregateName, ...extra }))],
  ['aggregateContributions, a 65-character metric name', overName],
  ['aggregateContributions, 129 metrics from one member', handing([signed.manyMetrics, v2[1]], (handed, extra) => aggregateContributions(circle, subject, handed, { ...extra }))],
  ['aggregateContributions, a metric name over the default payload and message sizes', handing([signed.hugeName, v2[1]], (handed, extra) => aggregateContributions(circle, subject, handed, { ...extra }))],
  ['aggregateEventContributions, with expiration', handing(typed.event.slice(0, 2), (handed, extra) => aggregateEventContributions(circle, eventId, handed, { expiration: 1_900_000_000, ...extra }))],
  ['aggregateAddressableContributions, with alt', handing(typed.addressable.slice(0, 2), (handed, extra) => aggregateAddressableContributions(circle, address, handed, { alt: 'An anonymous score', ...extra }))],
  ['aggregateIdentifierContributions, about a 320-character identifier', handing(typed.identifier.slice(0, 2), (handed, extra) => aggregateIdentifierContributions(circle, identifier, 'web', handed, { ...extra }))],
]

/** Each build's event without limits, built once */
const builtWithout = new Map<Build, EventTemplate>()
function without(build: Build): EventTemplate {
  if (!builtWithout.has(build)) builtWithout.set(build, build({}))
  return builtWithout.get(build)!
}

/** The size of each thing a limit bounds, on an event as built: what, the limit, its size */
function sizes(event: EventTemplate): Array<[string, keyof VerifyLimits, number]> {
  const payloads = event.tags.filter(tag => tag[0] === 'veil-sig').map(tag => tag[1])
  const messages = payloads.map(payload => (JSON.parse(payload) as { message: string }).message)
  const names = messages.map(message => Object.keys((JSON.parse(message) as { metrics: object }).metrics))
  const longest = (values: string[]): number => Math.max(...values.map(value => value.length))
  return [
    ['a ring', 'maxRingSize', event.tags.find(tag => tag[0] === 'veil-ring')!.length - 1],
    ['a longest signature payload', 'maxSigPayloadBytes', longest(payloads)],
    ['a longest signed message', 'maxSignedMessageBytes', longest(messages)],
    ['a most metrics one member signs', 'maxMetricCount', Math.max(...names.map(list => list.length))],
    ['a longest signed metric name', 'maxMetricNameLength', longest(names.flat())],
    ['a longest tag name not beginning veil-', 'maxMetricNameLength', longest(event.tags.map(tag => tag[0]).filter(name => !name.startsWith('veil-')))],
    ['a tag count', 'maxTagCount', event.tags.length],
    ['a d tag', 'maxSubjectLength', event.tags.find(tag => tag[0] === 'd')![1].length],
  ]
}

/** verifyProof turned the event away as a whole, before it read any signature */
function stoppedAtEvent(errors: string[]): boolean {
  return errors.length === 1 && /^(Event has |veil-ring exceeds maximum size )/.test(errors[0])
}

/**
 * The limits verifyProof reads on the event before it reaches the check that
 * gives `text`, lifted so that it reaches it. It reads the tag count, then each
 * tag in turn, the d tag first, and the ring after them.
 */
function liftedBefore(text: string): Partial<VerifyLimits> {
  if (text.startsWith('veil-ring exceeds maximum size')) return { maxTagCount: Infinity, maxMetricNameLength: Infinity, maxSubjectLength: Infinity }
  if (text.startsWith('Event has a d tag longer than')) return { maxTagCount: Infinity }
  return {}
}

/** Where each contribution handed to the aggregator sits among the event's signatures, which are in key-image order */
function placesIn(event: EventTemplate, handed: Contribution[]): (index: number) => number {
  const images = event.tags.filter(tag => tag[0] === 'veil-sig').map(tag => tag[2])
  return index => images.indexOf(handed[index].keyImage)
}

/**
 * The aggregator's error names a fault verifyProof finds, in verifyProof's own
 * words: the signature of the contribution it names by the index it was
 * handed at, or the event as a whole. Where verifyProof stopped at the event
 * before the check the aggregator names, it names the same fault once the
 * limits it read before that check are lifted.
 */
function expectSameFault(thrown: string, errors: string[], recheck: (lifted: Partial<VerifyLimits>) => ProofVerification, placeOf: (index: number) => number): void {
  const signature = /^Contribution index (\d+) would fail verifyProof: (.+)$/s.exec(thrown)
  if (signature !== null) {
    if (!stoppedAtEvent(errors)) expect(errors).toContain(`Signature at index ${placeOf(Number(signature[1]))} ${signature[2]}`)
    return
  }
  expect(thrown).toMatch(/^The aggregated event would fail verifyProof: /)
  const text = thrown.replace('The aggregated event would fail verifyProof: ', '')
  if (errors.includes(text)) return
  expect(stoppedAtEvent(errors), `${text} | ${errors.join(' | ')}`).toBe(true)
  expect(recheck(liftedBefore(text)).errors).toContain(text)
}

/**
 * Given `limits`, the aggregator throws where verifyProof under the same limits
 * turns away the event built without them, and otherwise returns that event.
 */
function expectAsVerifyProof(build: Build, limits: unknown, event: EventTemplate, verdict: ProofVerification): void {
  expectOutcomeAsVerdict(outcome(() => build({ limits })), event, verdict, limits, handedBy.get(build)!)
}

/**
 * What the aggregator gave, given `limits`, held to verifyProof's verdict on
 * the event built without them
 */
function expectOutcomeAsVerdict(got: Outcome, event: EventTemplate, verdict: ProofVerification, limits: unknown, handed: Contribution[]): void {
  if (verdict.valid) {
    expect(got).toEqual({ gives: JSON.stringify(event) })
    return
  }
  expect(got).toHaveProperty('throws')
  const thrown = (got as { throws: string }).throws
  if (verdict.errors.length === 1 && /^limits\.\w+ must be a non-negative number$/.test(verdict.errors[0])) {
    expect(thrown).toBe(verdict.errors[0])
    return
  }
  // The limits as verifyProof resolves them, which reads only their own enumerable fields, with the lifted ones over them
  expectSameFault(thrown, verdict.errors, lifted => verifyProof(event, { limits: { ...(limits as object), ...lifted } }), placesIn(event, handed))
}

type OracleRow = [string, Partial<VerifyLimits>, Build, EventTemplate, ProofVerification]

/** Each limit at the size on the event, one under it, and lifted, for every input */
const oracleRows: OracleRow[] = inputs.flatMap(([label, build]) => {
  const event = without(build)
  const seen = new Set<string>()
  return sizes(event).flatMap(([what, limit, size]) => [size, size - 1, Infinity].flatMap((value): OracleRow[] => {
    if (seen.has(`${limit} ${value}`)) return []
    seen.add(`${limit} ${value}`)
    const limits = { [limit]: value }
    return [[`${label}: ${limit} ${value} against ${what} of ${size}`, limits, build, event, verifyProof(event, { limits })]]
  }))
})

describe('aggregating with limits, against verifyProof under the same limits', () => {
  it.each(inputs)('%s: the event built without limits verifies with every limit lifted', (_label, build) => {
    expect(verifyProof(without(build), { limits: LIFTED }).errors).toEqual([])
  })

  it.each(oracleRows)('%s', (_title, limits, build, event, verdict) => {
    expectAsVerifyProof(build, limits, event, verdict)
  })

  it('the rows reach each check verifyProof applies a limit in, and each limit passes on some row and fails on another', () => {
    const errors = oracleRows.flatMap(([, , , , verdict]) => verdict.errors)
    for (const check of [
      /^veil-ring exceeds maximum size \(\d+\)$/,
      /^Signature at index \d+ signature payload exceeds maximum size \(\d+\)$/,
      /^Signature at index \d+ signed message exceeds maximum size \(\d+\)$/,
      /^Signature at index \d+ signed message exceeds maximum metric count \(\d+\)$/,
      /^Signature at index \d+ signed metric name exceeds maximum length \(\d+\)$/,
      /^Event has a tag name longer than \d+ characters$/,
      /^Event has \d+ tags, more than the limit of \d+$/,
      /^Event has a d tag longer than \d+ characters$/,
    ]) {
      expect(errors.some(error => check.test(error)), String(check)).toBe(true)
    }
    for (const limit of Object.keys(LIFTED)) {
      const verdicts = oracleRows.filter(([, limits]) => Object.hasOwn(limits, limit)).map(([, , , , verdict]) => verdict.valid)
      expect(verdicts, limit).toContain(true)
      expect(verdicts, limit).toContain(false)
    }
  })
})

describe('the tag limit left out, which follows the ring and metric limits', () => {
  // Three members each signing 34 metric names of their own: 102 metric tags
  const names = (prefix: string): Record<string, number> => Object.fromEntries(Array.from({ length: 34 }, (_, n) => [`${prefix}${n}`, 50]))
  const contributions = fromMembers([names('a'), names('b'), names('c')])
  const build: Build = extra => aggregateContributions(circle, subject, contributions, { ...extra })
  const event = build({})

  it('the event built without limits has 111 tags', () => {
    expect(event.tags).toHaveLength(111)
  })

  it.each([
    [{ maxRingSize: 3, maxMetricCount: 34 }],
    [{ maxRingSize: 3, maxMetricCount: 35 }],
    [{ maxRingSize: 3, maxMetricCount: 36 }],
    [{ maxRingSize: 3, maxMetricCount: 34, maxTagCount: 111 }],
  ] as Array<[Partial<VerifyLimits>]>)('with limits %o: throws where verifyProof under them turns the event away, and returns the same template where it does not', limits => {
    expectAsVerifyProof(build, limits, event, verifyProof(event, { limits }))
  })

  it('with a ring limit of 3 and a metric limit of 34, both name the tag limit of 109 they leave room for', () => {
    const limits = { maxRingSize: 3, maxMetricCount: 34 }

    expect(verifyProof(event, { limits }).errors).toEqual(['Event has 111 tags, more than the limit of 109'])
    expect(outcome(() => build({ limits }))).toEqual({ throws: 'The aggregated event would fail verifyProof: Event has 111 tags, more than the limit of 109' })
    expect(outcome(() => build({ limits: { maxRingSize: 3, maxMetricCount: 36 } }))).toEqual({ gives: JSON.stringify(event) })
  })
})

describe('limits that are not an object of limits', () => {
  const odd: Array<[string, unknown]> = [
    ['null', null],
    ['false, which enabled && limits gives where enabled is false', false],
    ['a string', 'maxTagCount'],
    ['a number', 5],
    ['-1', -1],
    ['Infinity', Infinity],
    ['{}', {}],
    ['a Map', new Map([['maxMetricNameLength', 1]])],
    ['an array', [1, 2]],
    ['an array holding a limit field', Object.assign([], { maxMetricNameLength: 1 })],
    ['NaN in a field', { maxRingSize: Number.NaN }],
    ['a numeric string in a field', { maxMetricNameLength: '64' }],
    ['-1 in a field', { maxTagCount: -1 }],
    ['null in a field', { maxSubjectLength: null }],
    ['Infinity in a field', { maxMetricNameLength: Infinity }],
    ['undefined in a field', { maxMetricNameLength: undefined }],
    ['a function holding a limit field', Object.assign(() => undefined, { maxMetricNameLength: 1 })],
    ['an object inheriting a limit field', Object.create({ maxMetricNameLength: 1 }) as object],
  ]
  const builds: Array<[string, Build]> = [
    ['sound contributions', sound],
    ['a 65-character metric name', overName],
  ]
  const rows = odd.flatMap(([what, limits]) => builds.map(([input, build]) => [what, input, limits, build] as const))

  it.each(rows)('limits of %s, on %s: throws where verifyProof under them turns the event away, and returns the same template where it does not', (_what, _input, limits, build) => {
    const event = without(build)
    expectAsVerifyProof(build, limits, event, verifyProof(event, { limits: limits as Partial<VerifyLimits> }))
  })
})

// Each aggregator, handed its options untouched, with two members' contributions
const aggregators: Array<[string, (options?: object) => EventTemplate]> = [
  ['aggregateContributions', options => aggregateContributions(circle, subject, v2.slice(0, 2), options)],
  ['aggregateEventContributions', options => aggregateEventContributions(circle, eventId, typed.event.slice(0, 2), options)],
  ['aggregateAddressableContributions', options => aggregateAddressableContributions(circle, address, typed.addressable.slice(0, 2), options)],
  ['aggregateIdentifierContributions', options => aggregateIdentifierContributions(circle, identifier, 'web', typed.identifier.slice(0, 2), options)],
]
/** Each aggregator's event built without limits */
const events = new Map(aggregators.map(([name, build]) => [name, build()]))
/** The contributions each aggregator is handed, in the order it is handed them */
const handedTo = new Map<string, Contribution[]>([
  ['aggregateContributions', v2.slice(0, 2)],
  ['aggregateEventContributions', typed.event.slice(0, 2)],
  ['aggregateAddressableContributions', typed.addressable.slice(0, 2)],
  ['aggregateIdentifierContributions', typed.identifier.slice(0, 2)],
])

describe('limits held other than as an own enumerable field of the options', () => {
  // Each aggregator with one member's contribution twice, which it refuses without limits
  const duplicated: Array<(options?: object) => EventTemplate> = [
    options => aggregateContributions(circle, subject, [v2[0], v2[0]], options),
    options => aggregateEventContributions(circle, eventId, [typed.event[0], typed.event[0]], options),
    options => aggregateAddressableContributions(circle, address, [typed.addressable[0], typed.addressable[0]], options),
    options => aggregateIdentifierContributions(circle, identifier, 'web', [typed.identifier[0], typed.identifier[0]], options),
  ]
  /** Options holding `limits` where a copy of their own enumerable fields leaves it out */
  const shapes: Array<[string, (limits: unknown) => object]> = [
    ['inherited', limits => Object.create({ limits }) as object],
    ['own but not enumerable', limits => Object.defineProperty({}, 'limits', { value: limits, enumerable: false })],
    ['as a getter on a class prototype', limits => new (class { get limits(): unknown { return limits } })()],
    ['by a proxy that answers only through get', limits => new Proxy({}, { get: (_target, name) => (name === 'limits' ? limits : undefined) })],
  ]
  const given: Array<Partial<VerifyLimits>> = [{ maxMetricNameLength: 3 }, { maxRingSize: 2 }, {}]
  const rows = aggregators.flatMap(([name, build]) => shapes.flatMap(([shape, hold]) => given.map(limits => [name, shape, limits, build, hold] as const)))
  /** Options inheriting a `limits` getter that throws */
  const throwing = (): object => Object.create({ get limits(): never { throw new Error('limits read') } }) as object

  it.each(rows)('%s, limits held %s, %o: throws where verifyProof reading the same options turns the event away, and returns the same template where it does not', (name, _shape, limits, build, hold) => {
    const event = events.get(name)!
    expectOutcomeAsVerdict(outcome(() => build(hold(limits))), event, verifyProof(event, hold(limits) as VerifyOptions), limits, handedTo.get(name)!)
  })

  it.each(aggregators)('%s reads limits held through an inherited getter, which throws', (_name, build) => {
    expect(outcome(() => build(throwing()))).toEqual({ throws: 'limits read' })
  })

  it.each(aggregators.map(([name], index) => [name, duplicated[index]] as const))('%s reads limits held through an inherited getter only after the checks it makes without them', (_name, refused) => {
    const before = outcome(() => refused())
    expect(before).toHaveProperty('throws')
    expect(outcome(() => refused(throwing()))).toEqual(before)
  })
})

describe('limits read through a getter of the options', () => {
  /** A proxy that reports `limits` as an own enumerable field, and answers it through `answer` */
  const reporting = (answer: () => unknown): object => new Proxy({}, {
    ownKeys: () => ['limits'],
    getOwnPropertyDescriptor: (_target, name) => (name === 'limits' ? { value: undefined, writable: true, enumerable: true, configurable: true } : undefined),
    get: (_target, name) => (name === 'limits' ? answer() : undefined),
  })
  /** An answer of `limits` on its first read and nothing after */
  const firstOnly = (limits: unknown): (() => unknown) => {
    let read = false
    return () => {
      if (read) return undefined
      read = true
      return limits
    }
  }
  /** Options whose `limits` gives the limits on its first read only */
  const firstRead: Array<[string, (limits: unknown) => object]> = [
    ['an own enumerable getter', limits => {
      const answer = firstOnly(limits)
      return { get limits(): unknown { return answer() } }
    }],
    ['a proxy that reports it as an own enumerable field', limits => reporting(firstOnly(limits))],
  ]
  const strict: Array<Partial<VerifyLimits>> = [{ maxMetricNameLength: 3 }, { maxRingSize: 2 }]
  const rows = aggregators.flatMap(([name, build]) => firstRead.flatMap(([shape, hold]) => strict.map(limits => [name, shape, limits, build, hold] as const)))

  it.each(rows)('%s, limits given by %s on its first read only, %o: throws where verifyProof reading the same options fresh turns the event away', (name, _shape, limits, build, hold) => {
    const event = events.get(name)!
    expectOutcomeAsVerdict(outcome(() => build(hold(limits))), event, verifyProof(event, hold(limits) as VerifyOptions), limits, handedTo.get(name)!)
  })

  /** Options holding `limits` of {} in each way, calling `count` on each read */
  const counted: Array<[string, (count: () => void) => object]> = [
    ['an own enumerable getter', count => ({ get limits(): unknown { count(); return {} } })],
    ['an own getter that is not enumerable', count => Object.defineProperty({}, 'limits', { get: () => { count(); return {} }, enumerable: false })],
    ['an inherited getter', count => Object.create({ get limits(): unknown { count(); return {} } }) as object],
    ['a getter on a class prototype', count => new (class { get limits(): unknown { count(); return {} } })()],
    ['a proxy that answers only through get', count => new Proxy({}, { get: (_target, name) => (name === 'limits' ? (count(), {}) : undefined) })],
    ['a proxy that reports it as an own enumerable field', count => reporting(() => (count(), {}))],
  ]
  const countRows = aggregators.flatMap(([name, build]) => counted.map(([shape, hold]) => [name, shape, build, hold] as const))

  it.each(countRows)('%s reads limits held by %s once in a call', (_name, _shape, build, hold) => {
    let reads = 0
    const options = hold(() => { reads++ })

    expect(outcome(() => build(options))).toHaveProperty('gives')
    expect(reads).toBe(1)
  })
})

describe('limits left out', () => {
  it.each(inputs)('%s: builds the same template with limits given as undefined as with none', (_label, build) => {
    expect(outcome(() => build({ limits: undefined }))).toEqual({ gives: JSON.stringify(without(build)) })
  })

  it('reads no limits from an aggregate function given in place of options', () => {
    const max = (values: number[]): number => Math.max(...values)
    const holding = Object.assign((values: number[]): number => Math.max(...values), { limits: { maxMetricNameLength: 1 } })
    const contributions = [signed.longName, v2[1]]
    const events = typed.event.slice(0, 2)

    expect(outcome(() => aggregateContributions(circle, subject, contributions, holding))).toEqual(outcome(() => aggregateContributions(circle, subject, contributions, max)))
    expect(outcome(() => aggregateEventContributions(circle, eventId, events, holding))).toEqual(outcome(() => aggregateEventContributions(circle, eventId, events, max)))
  })
})

describe('the errors', () => {
  const tags = without(sound).tags.length

  it.each([
    [{ maxSigPayloadBytes: 100 }, 'Contribution index 0 would fail verifyProof: signature payload exceeds maximum size (100)'],
    [{ maxSignedMessageBytes: 100 }, 'Contribution index 0 would fail verifyProof: signed message exceeds maximum size (100)'],
    [{ maxMetricCount: 0 }, 'Contribution index 0 would fail verifyProof: signed message exceeds maximum metric count (0)'],
    [{ maxMetricNameLength: 3 }, 'Contribution index 0 would fail verifyProof: signed metric name exceeds maximum length (3)'],
    [{ maxRingSize: 2 }, 'The aggregated event would fail verifyProof: veil-ring exceeds maximum size (2)'],
    [{ maxTagCount: tags - 1 }, `The aggregated event would fail verifyProof: Event has ${tags} tags, more than the limit of ${tags - 1}`],
    // The d tag is checked on its own before the contributions, with the tag count left to the template
    [{ maxTagCount: 0 }, `The aggregated event would fail verifyProof: Event has ${tags} tags, more than the limit of 0`],
    [{ maxSubjectLength: 63 }, 'The aggregated event would fail verifyProof: Event has a d tag longer than 63 characters'],
    [{ maxRingSize: Number.NaN }, 'limits.maxRingSize must be a non-negative number'],
    [{ maxRingSize: 2, maxMetricNameLength: 3 }, 'The aggregated event would fail verifyProof: veil-ring exceeds maximum size (2)'],
    [{ maxSubjectLength: 63, maxMetricNameLength: 3 }, 'The aggregated event would fail verifyProof: Event has a d tag longer than 63 characters'],
    [{ maxSubjectLength: 63, maxRingSize: 2 }, 'The aggregated event would fail verifyProof: Event has a d tag longer than 63 characters'],
    [{ maxTagCount: tags - 1, maxMetricNameLength: 3 }, 'Contribution index 0 would fail verifyProof: signed metric name exceeds maximum length (3)'],
    [{ maxMetricNameLength: 3, maxTagCount: Number.NaN }, 'limits.maxTagCount must be a non-negative number'],
  ] as Array<[Partial<VerifyLimits>, string]>)('with limits %o, the error is %s', (limits, message) => {
    expect(outcome(() => sound({ limits }))).toEqual({ throws: message })
  })

  it('with a tag limit of 0, gives the tag count verifyProof gives', () => {
    expect(verifyProof(without(sound), { limits: { maxTagCount: 0 } }).errors).toEqual([`Event has ${tags} tags, more than the limit of 0`])
  })

  it('counts the tags it adds for expiration, alt and the scope against maxTagCount', () => {
    const contributions = fromMembers([{ rank: 50 }, { rank: 60 }], 'v2', scoped)
    const publisher = { expiration: 1_900_000_000, alt: 'An anonymous score' }
    const event = aggregateContributions(scoped, subject, contributions, publisher)
    const count = event.tags.length
    expect(event.tags.map(tag => tag[0])).toEqual(expect.arrayContaining(['expiration', 'alt', 'veil-scope']))

    expect(outcome(() => aggregateContributions(scoped, subject, contributions, { ...publisher, limits: { maxTagCount: count } }))).toEqual({ gives: JSON.stringify(event) })
    expect(outcome(() => aggregateContributions(scoped, subject, contributions, { ...publisher, limits: { maxTagCount: count - 1 } })))
      .toEqual({ throws: `The aggregated event would fail verifyProof: Event has ${count} tags, more than the limit of ${count - 1}` })
  })

  it('names the first contribution over a limit, in order', () => {
    const contributions = [v2[0], fromMember({ [longName]: 60 }, 1), fromMember(manyMetrics, 2)]

    expect(outcome(() => aggregateContributions(circle, subject, contributions, { limits: {} })))
      .toEqual({ throws: 'Contribution index 1 would fail verifyProof: signed metric name exceeds maximum length (64)' })
  })
})

describe('each aggregator that takes limits', () => {
  const longNamed = {
    user: [v2[0], fromMember({ [longName]: 60 }, 1), v2[2]],
    event: [typed.event[0], asJson(contributeEventAssertion(circle, eventId, { [longName]: 60 }, privKeys[1], at(circle, 1))), typed.event[2]],
    addressable: [typed.addressable[0], asJson(contributeAddressableAssertion(circle, address, { [longName]: 60 }, privKeys[1], at(circle, 1))), typed.addressable[2]],
    identifier: [typed.identifier[0], asJson(contributeIdentifierAssertion(circle, identifier, 'web', { [longName]: 60 }, privKeys[1], at(circle, 1))), typed.identifier[2]],
  }
  const builders: Array<[string, (contributions: Contribution[], options?: object) => EventTemplate, Contribution[]]> = [
    ['aggregateContributions', (contributions, options) => aggregateContributions(circle, subject, contributions, options), longNamed.user],
    ['aggregateEventContributions', (contributions, options) => aggregateEventContributions(circle, eventId, contributions, options), longNamed.event],
    ['aggregateAddressableContributions', (contributions, options) => aggregateAddressableContributions(circle, address, contributions, options), longNamed.addressable],
    ['aggregateIdentifierContributions', (contributions, options) => aggregateIdentifierContributions(circle, identifier, 'web', contributions, options), longNamed.identifier],
  ]

  it.each(builders)('%s with limits names a contribution over a limit, and builds from the rest', (_name, build, contributions) => {
    expect(outcome(() => build(contributions, { limits: {} })))
      .toEqual({ throws: 'Contribution index 1 would fail verifyProof: signed metric name exceeds maximum length (64)' })

    const rest = [contributions[0], contributions[2]]
    const event = build(rest, { limits: {} })
    expect(verifyProof(event).errors).toEqual([])
    expect(event).toEqual(build(rest))
  })

  it.each(builders)('%s without limits builds from a contribution over a limit, as before', (_name, build, contributions) => {
    const event = build(contributions)
    expect(verifyProof(event, { limits: LIFTED }).errors).toEqual([])
    expect(verifyProof(event).valid).toBe(false)
  })

  it.each(builders)('%s with limits names a ring over maxRingSize before a contribution over a limit', (_name, build, contributions) => {
    expect(outcome(() => build(contributions, { limits: { maxRingSize: 2 } })))
      .toEqual({ throws: 'The aggregated event would fail verifyProof: veil-ring exceeds maximum size (2)' })
  })

  it.each(builders)('%s with limits refuses an event whose ring is over maxRingSize', (_name, build, contributions) => {
    expect(outcome(() => build([contributions[0], contributions[2]], { limits: { maxRingSize: 2 } })))
      .toEqual({ throws: 'The aggregated event would fail verifyProof: veil-ring exceeds maximum size (2)' })
  })

  it('aggregateIdentifierContributions with limits refuses a d tag over maxSubjectLength', () => {
    const contributions = typed.identifier.slice(0, 2)
    expect(outcome(() => aggregateIdentifierContributions(circle, identifier, 'web', contributions, { limits: { maxSubjectLength: identifier.length - 1 } })))
      .toEqual({ throws: `The aggregated event would fail verifyProof: Event has a d tag longer than ${identifier.length - 1} characters` })
    expect(outcome(() => aggregateIdentifierContributions(circle, identifier, 'web', contributions, { limits: { maxSubjectLength: identifier.length } })))
      .toEqual(outcome(() => aggregateIdentifierContributions(circle, identifier, 'web', contributions)))
  })
})

describe('what the aggregator refuses without limits', () => {
  const other = createTrustCircle(['44', '55', '77'].map(byte => bytesToHex(schnorr.getPublicKey(hexToBytes(byte.repeat(32))))))
  const altered = asJson(v2[0])
  altered.signature.c0 = altered.signature.c0.slice(0, -1) + (altered.signature.c0.endsWith('0') ? '1' : '0')
  const unsigned = asJson(v2[0])
  unsigned.metrics = { rank: 51 }
  const elsewhere = underDomain({ [longName]: 50 }, 0, 'example-app')
  const huge = fromMembers([{ rank: 1e308 }, { rank: 1e308 }])
  const otherKind = [asJson(contributeIdentifierAssertion(circle, eventId, 'isbn', { rank: 1 }, privKeys[0], at(circle, 0)))]
  const pair = v2.slice(0, 2)
  const refused: Array<[string, Build]> = [
    ['a duplicate key image', extra => aggregateContributions(circle, subject, [v2[0], v2[0]], { ...extra })],
    ['an invalid LSAG signature', extra => aggregateContributions(circle, subject, [altered, v2[1]], { ...extra })],
    ['metrics that differ from those signed', extra => aggregateContributions(circle, subject, [unsigned, v2[1]], { ...extra })],
    ['a ring that does not match the circle', extra => aggregateContributions(other, subject, pair, { ...extra })],
    ['a key image verifyProof cannot read, after a contribution over a limit', extra => aggregateContributions(circle, subject, [signed.longName, rewrittenKeyImage(v2[1])], { ...extra })],
    ['an LSAG domain nostr-veil does not use, on a contribution over a limit', extra => aggregateContributions(circle, subject, [elsewhere, v2[1]], { ...extra })],
    ['an unknown aggregate name', extra => aggregateContributions(circle, subject, pair, { aggregate: 'mode' as AggregateName, ...extra })],
    ['a malformed expiration', extra => aggregateContributions(circle, subject, pair, { expiration: -1, ...extra })],
    ['malformed contribution bounds', extra => aggregateContributions(circle, subject, pair, { contributionBounds: { rank: { min: 2, max: 1 } }, ...extra })],
    ['a contribution outside the bounds', extra => aggregateContributions(circle, subject, pair, { contributionBounds: { rank: { max: 55 } }, ...extra })],
    ['contributions of both proof versions', extra => aggregateContributions(circle, subject, [v1[0], v2[1]], { ...extra })],
    ['a subject in upper case', extra => aggregateContributions(circle, subject.toUpperCase(), pair, { ...extra })],
    ['a sum that is not finite', extra => aggregateContributions(circle, subject, huge, { aggregate: 'sum' as AggregateName, ...extra })],
    ['contributions signed for another kind', extra => aggregateEventContributions(circle, eventId, otherKind, { ...extra })],
    ['an empty identifier', extra => aggregateIdentifierContributions(circle, '', 'web', typed.identifier, { ...extra })],
  ]
  const given: Array<[string, unknown]> = [
    ['{}', {}],
    ['strict', { maxRingSize: 1, maxSigPayloadBytes: 1, maxSignedMessageBytes: 1, maxMetricCount: 0, maxMetricNameLength: 1, maxTagCount: 1, maxSubjectLength: 1 }],
    ['holding NaN', { maxRingSize: Number.NaN }],
  ]
  const before = new Map(refused.map(([what, build]) => [what, outcome(() => build({}))]))
  const rows = refused.flatMap(([what, build]) => given.map(([how, limits]) => [what, how, build, limits] as const))

  it.each(refused)('refuses %s without limits', what => {
    expect(before.get(what)).toHaveProperty('throws')
  })

  it.each(rows)('refuses %s with the same error with limits %s as with none', (what, _how, build, limits) => {
    expect(outcome(() => build({ limits }))).toEqual(before.get(what))
  })
})
