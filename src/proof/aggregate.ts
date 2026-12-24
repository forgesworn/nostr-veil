import { lsagVerify, hasDuplicateKeyImage, MAX_RING_SIZE } from '@forgesworn/ring-sig'
import type { EventTemplate } from '../nip85/types.js'
import { NIP85_KINDS } from '../nip85/types.js'
import type {
  AggregateFn,
  AggregateName,
  AggregateTagValue,
  Contribution,
  ContributionBounds,
  ProofContext,
  ProofVersion,
  SubjectTag,
  TrustCircle,
} from './types.js'
import { contributionBoundViolations, contributionBoundsProblem } from './bounds.js'
import { canonicalMessage, canonicalMessageV2, computeCircleId, electionId, electionIdV2 } from './circle.js'
import { reservedMetricNameReason } from './metric-names.js'
import { parseSignatureTag, parseSignedMessage } from './veil-sig.js'
import { DEFAULT_LSAG_DOMAIN, forRingSig } from './lsag-domain.js'
import { DEFAULT_VERIFY_LIMITS, eventLimitExcess, givenLimits, limitExcessText, limitsProblem, resolveLimits, signatureWorkProblem } from './limits.js'
import type { ResolvedLimits } from './limits.js'
import { field, hasField, optionalField } from '../field.js'
import type { VerifyLimits } from './verify.js'

/**
 * Tags the publisher may set on a veil event. The circle does not sign them:
 * the publisher's own Nostr signature covers them, as it covers `content`.
 */
export interface PublisherTagOptions {
  /** NIP-40 expiration: unix time in seconds, emitted as an `expiration` tag. */
  expiration?: number
  /** NIP-31 alt: a short human-readable summary, emitted as an `alt` tag. */
  alt?: string
}

/** A check the aggregator applies to every contribution before it publishes. */
export interface ContributionBoundsOptions {
  /**
   * Refuse to aggregate when a contribution carries a value outside these
   * bounds. Use the bounds your verifiers apply, so you never publish an event
   * they will reject.
   */
  contributionBounds?: ContributionBounds
}

/** The limits the aggregator holds the event it builds to. */
export interface AggregateLimitsOptions {
  /**
   * Refuse to build an event over one of these limits, read and resolved as
   * `verifyProof` reads and resolves its own, over `DEFAULT_VERIFY_LIMITS`.
   * `Infinity` lifts a limit, and a value that is not a limit throws as
   * `verifyProof` reports it (`limits.maxRingSize must be a non-negative
   * number`). Then a `d` tag or ring over a limit, which every contribution
   * shares, throws `The aggregated event would fail verifyProof: ...`. Then a
   * contribution over a limit throws, naming its index (`Contribution index 1
   * would fail verifyProof: signed metric name exceeds maximum length (64)`),
   * so the rest can be aggregated without it. Last, more tags than the limit
   * on the template as returned throws `The aggregated event would fail
   * verifyProof: ...`. Left out, or `undefined`, no limit is applied, as
   * before. Any value but `undefined` is read as `verifyProof` reads it, so
   * `null` applies the defaults, and so does `limits: enabled && myLimits`
   * where `enabled` is false. The check covers the template as returned, so
   * tags added to it afterwards are not checked.
   */
  limits?: Partial<VerifyLimits>
}

export type AggregateOptions = AggregateFn | ({
  aggregateFn?: AggregateFn
  aggregate?: AggregateName
  kind?: number
  proofVersion?: ProofVersion
} & PublisherTagOptions & ContributionBoundsOptions & AggregateLimitsOptions)
export type TypedAggregateOptions = AggregateFn | ({
  aggregateFn?: AggregateFn
  aggregate?: AggregateName
  proofVersion?: ProofVersion
} & PublisherTagOptions & ContributionBoundsOptions & AggregateLimitsOptions)

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 !== 0
    ? sorted[mid]
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2)
}

/**
 * Built-in named aggregate functions. The `veil-agg` tag records which one
 * produced an event's metric tags, letting `verifyProof` recompute the
 * aggregate without the function being supplied out-of-band.
 */
export const AGGREGATES: Record<AggregateName, AggregateFn> = {
  median,
  mean: values => Math.round(values.reduce((a, b) => a + b, 0) / values.length),
  sum: values => values.reduce((a, b) => a + b, 0),
  min: values => Math.min(...values),
  max: values => Math.max(...values),
}

/** True if `name` is a recognised built-in aggregate function. */
export function isAggregateName(name: string): name is AggregateName {
  return Object.prototype.hasOwnProperty.call(AGGREGATES, name)
}

/** True if `value` is a `veil-agg` tag value: a built-in aggregate name or `custom`. */
export function isAggregateTagValue(value: unknown): value is AggregateTagValue {
  return typeof value === 'string' && (value === 'custom' || isAggregateName(value))
}

function contributionBoundsFrom(options: AggregateOptions | undefined): ContributionBounds | undefined {
  if (typeof options !== 'object' || options === null) return undefined
  const bounds: unknown = field(options, 'contributionBounds')
  if (bounds === undefined) return undefined
  const problem = contributionBoundsProblem(bounds)
  if (problem !== undefined) throw new Error(problem)
  return bounds as ContributionBounds
}

function serialiseSig(sig: Contribution['signature']): string {
  // Deterministic sorted-key serialisation. The `ring` and `keyImage` fields
  // are excluded — ring is in the veil-ring tag, keyImage is the third element
  // of the veil-sig tag. Uses a replacer function (not an array allowlist)
  // to guarantee alphabetical key order across all JS engines.
  const obj: Record<string, unknown> = {
    c0: sig.c0,
    electionId: sig.electionId,
    message: sig.message,
    responses: sig.responses,
  }
  if (field(sig, 'domain') !== undefined) {
    obj.domain = field(sig, 'domain')
  }
  return JSON.stringify(obj, (_key, value) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return value
    const sorted: Record<string, unknown> = {}
    for (const k of Object.keys(value as Record<string, unknown>).sort()) {
      sorted[k] = (value as Record<string, unknown>)[k]
    }
    return sorted
  })
}

/** No limit at all: unless the caller gives limits, they are the verifier's to choose. */
const UNLIMITED: VerifyLimits = {
  maxRingSize: Infinity,
  maxSigPayloadBytes: Infinity,
  maxSignedMessageBytes: Infinity,
  maxMetricCount: Infinity,
  maxMetricNameLength: Infinity,
}

/**
 * The limits given in `options`, read and resolved as verifyProof reads and
 * resolves its own, or `undefined` where they are left out.
 */
function limitsFrom(options: AggregateOptions | TypedAggregateOptions | undefined): ResolvedLimits | undefined {
  const given = givenLimits(options)
  return given === undefined ? undefined : resolveLimits(DEFAULT_VERIFY_LIMITS, given)
}

/**
 * What verifyProof would find wrong with a contribution's signature tag, read
 * as it reads one under `limits`, or `undefined` for nothing. Under no limit
 * at all, only what no verifier accepts, whatever its limits, is found.
 */
function verifierProblem(tag: string[], ring: string[], metrics: Record<string, number>, index: number, limits: VerifyLimits): string | undefined {
  const errors: string[] = []
  const parsed = parseSignatureTag(tag, ring, index, limits, errors)
  if (parsed === null) return errors[0].replace(`Signature at index ${index} `, '')
  // The verifier turns away an empty metric name under any limit, and with no
  // limit its message would name one. The signed message holds these metrics.
  if (Object.keys(metrics).includes('')) return 'metric name must be non-empty'
  try {
    parseSignedMessage(parsed.fullSig.message, limits)
  } catch (error) {
    return (error as Error).message
  }
  return undefined
}

/**
 * What verifyProof would find wrong under `limits` with what every
 * contribution shares, or `undefined` for nothing: the `d` tag over the
 * subject limit, or the ring over the ring limit. Leaving a contribution out
 * cures neither. In verifyProof's words, and in the order it checks them.
 */
function sharedLimitProblem(subject: string, ring: string[], limits: ResolvedLimits): string | undefined {
  // The d tag alone, read as verifyProof reads it, which counts the tags first
  const excess = eventLimitExcess({ tags: [['d', subject]] }, { ...limits, maxTagCount: Infinity })
  if (excess !== undefined) return `Event ${limitExcessText(excess)}`
  if (ring.length > limits.maxRingSize) return `veil-ring exceeds maximum size (${limits.maxRingSize})`
  return undefined
}

function publisherTags(options: AggregateOptions | undefined): string[][] {
  if (typeof options !== 'object' || options === null) return []
  const tags: string[][] = []
  const expiration = field(options, 'expiration')
  const alt = field(options, 'alt')
  if (expiration !== undefined) {
    if (typeof expiration !== 'number' || !Number.isSafeInteger(expiration) || expiration < 0) {
      throw new Error('expiration must be a unix time in seconds: a non-negative safe integer')
    }
    tags.push(['expiration', String(expiration)])
  }
  if (alt !== undefined) {
    if (typeof alt !== 'string' || alt === '') {
      throw new Error('alt must be a non-empty string')
    }
    tags.push(['alt', alt])
  }
  return tags
}

/**
 * Whether ring-sig verifies a signature read as its releases before 3.1.0 read
 * one: a key image in either case, and `c0` and each response as the text they
 * print as, so that a one-item list holding a scalar read as that scalar.
 *
 * 3.1.0 turns those away. verifyProof always did, and the aggregator has
 * always named what verifyProof would turn away, once its other checks have
 * run. A signature that fails ring-sig for nothing else is left to that check,
 * so that it is refused with the error it was always refused with. One that
 * fails for any other reason is an invalid signature, as it always was.
 */
function soundAsReadBefore(signature: object, ringSize: number): boolean {
  // ring-sig verifies no ring over its limit, so nothing is read for one
  if (!(ringSize <= MAX_RING_SIZE)) return false
  try {
    const keyImage = field(signature, 'keyImage')
    const responses = field(signature, 'responses') as { length?: unknown, [index: number]: unknown } | null | undefined
    if (typeof keyImage !== 'string' || responses?.length !== ringSize) return false
    // The seven fields ring-sig reads, each read as it reads them, so that an
    // inherited one counts here as it did in the call before
    return lsagVerify({
      keyImage: keyImage.toLowerCase(),
      c0: String(field(signature, 'c0')),
      responses: Array.from({ length: ringSize }, (_, i) => String(responses[i])),
      message: field(signature, 'message'),
      electionId: field(signature, 'electionId'),
      ring: field(signature, 'ring'),
      domain: field(signature, 'domain') ?? DEFAULT_LSAG_DOMAIN,
    } as Parameters<typeof lsagVerify>[0])
  } catch {
    return false
  }
}

function sameStringArray(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
}

/**
 * The order the contributions are published in: by key image, in its
 * canonical form (the compressed point's bytes, as lower-case hex), whatever
 * order they were passed in. Returns the caller's indices in that order. The
 * key images must be distinct, as the duplicate check has found them, so no
 * two compare equal.
 */
function keyImageOrder(keyImages: string[]): number[] {
  const canonical = keyImages.map(keyImage => keyImage.toLowerCase())
  return canonical
    .map((_, index) => index)
    .sort((a, b) => (canonical[a] < canonical[b] ? -1 : canonical[a] > canonical[b] ? 1 : 0))
}

function resolveAggregate(options?: AggregateOptions): {
  aggregateFn: AggregateFn
  aggName: AggregateName | 'custom'
  kind: number
  proofVersion: ProofVersion | undefined
} {
  let aggregateFn: AggregateFn
  let aggName: AggregateName | 'custom'
  if (typeof options === 'function') {
    aggregateFn = options
    aggName = 'custom'
  } else if (optionalField(options, 'aggregate') !== undefined) {
    if (!isAggregateName(field(options, 'aggregate') as string)) {
      throw new Error(`Unknown aggregate function: ${field(options, 'aggregate') as string}`)
    }
    aggregateFn = AGGREGATES[field(options, 'aggregate') as AggregateName]
    aggName = field(options, 'aggregate') as AggregateName
  } else if (optionalField(options, 'aggregateFn') !== undefined) {
    aggregateFn = field(options, 'aggregateFn') as AggregateFn
    aggName = 'custom'
  } else {
    aggregateFn = median
    aggName = 'median'
  }
  const kind = typeof options === 'object' && options !== null && hasField(options, 'kind')
    ? field(options, 'kind') as number | undefined ?? NIP85_KINDS.USER
    : NIP85_KINDS.USER
  const proofVersion = typeof options === 'object' && options !== null ? field(options, 'proofVersion') as ProofVersion | undefined : undefined
  return { aggregateFn, aggName, kind, proofVersion }
}

function optionsWithKind(options: TypedAggregateOptions | undefined, kind: number): AggregateOptions {
  if (typeof options === 'function') return { aggregateFn: options, kind }
  return { ...options, kind }
}

/**
 * The options a typed helper reads `limits` from: the copy it made, where the
 * copy holds `limits`, as it does where the caller's own enumerable field
 * holds it, so that its value is the one copying read; and otherwise the
 * options as the caller gave them, which hold it any other way or not at all
 */
function limitsSource(copy: AggregateOptions, given: TypedAggregateOptions | undefined): AggregateOptions | TypedAggregateOptions | undefined {
  return Object.hasOwn(copy, 'limits') ? copy : given
}

function assertHex64(value: string, label: string): void {
  if (!/^[0-9a-f]{64}$/.test(value)) {
    throw new Error(`${label} must be a 64-character lowercase hex string`)
  }
}

function assertAddress(value: string): void {
  if (!/^(0|[1-9]\d*):[0-9a-f]{64}:.*$/.test(value)) {
    throw new Error('address must be a NIP-33 address: kind:pubkey:d-tag')
  }
}

function assertKTag(value: string): void {
  if (typeof value !== 'string' || !/^[\x21-\x7e]{1,64}$/.test(value)) {
    throw new Error('kTag must be a NIP-73 type of 1 to 64 printable ASCII characters without spaces, such as web or isbn')
  }
}

function assertSubjectTag(value: string): asserts value is SubjectTag {
  if (value !== 'p' && value !== 'e' && value !== 'a' && value !== 'k') {
    throw new Error(`Unsupported v2 subject tag: ${value}`)
  }
}

function resolveV2Context(
  subject: string,
  kind: number,
  subjectTags: string[][],
): Required<Pick<ProofContext, 'kind' | 'subjectTag' | 'subjectTagValue'>> {
  const tag = subjectTags[0]
  if (tag === undefined || typeof tag[0] !== 'string' || typeof tag[1] !== 'string' || tag[1] === '') {
    throw new Error('proof v2 requires a non-empty subject hint tag')
  }
  assertSubjectTag(tag[0])
  return {
    kind,
    subjectTag: tag[0],
    subjectTagValue: tag[1] ?? subject,
  }
}

/** The proof version a contribution was signed with, read from its signed message. */
function contributionVersion(contribution: Contribution): ProofVersion {
  try {
    const parsed: unknown = JSON.parse(contribution.signature.message)
    return typeof parsed === 'object' && parsed !== null && field(parsed, 'proofVersion') === 'v2' ? 'v2' : 'v1'
  } catch {
    return 'v1'
  }
}

/**
 * An explicit proofVersion wins. Otherwise follow the contributions, so an
 * aggregator on this release still combines v1 contributions from members on
 * an older one; contributions that mix versions cannot be combined.
 */
function resolveProofVersion(requested: ProofVersion | undefined, contributions: Contribution[]): ProofVersion {
  const versions = new Set(contributions.map(contributionVersion))
  if (versions.size > 1) {
    throw new Error('Contributions mix proof versions v1 and v2; every member must sign with the same version')
  }
  const signed = versions.values().next().value as ProofVersion | undefined
  if (requested !== undefined && signed !== undefined && requested !== signed) {
    throw new Error(`Contributions were signed as proof ${signed}, but proofVersion ${requested} was requested`)
  }
  return requested ?? signed ?? 'v2'
}

/** Name the mismatch when a v2 contribution was signed for another kind or subject tag. */
function assertV2ContextMatches(
  contributions: Contribution[],
  context: Required<Pick<ProofContext, 'kind' | 'subjectTag' | 'subjectTagValue'>>,
): void {
  for (let i = 0; i < contributions.length; i++) {
    let signed: { kind?: unknown; subjectTag?: unknown; subjectTagValue?: unknown }
    try {
      signed = JSON.parse(contributions[i].signature.message) as typeof signed
    } catch {
      continue
    }
    if (typeof field(signed, 'kind') !== 'number' || typeof field(signed, 'subjectTag') !== 'string' || typeof field(signed, 'subjectTagValue') !== 'string') {
      continue // malformed: the signed-message check below rejects it
    }
    if (field(signed, 'kind') !== context.kind || field(signed, 'subjectTag') !== context.subjectTag || field(signed, 'subjectTagValue') !== context.subjectTagValue) {
      throw new Error(
        `Contribution index ${i} was signed for kind ${field(signed, 'kind')} with ${field(signed, 'subjectTag')} = ${field(signed, 'subjectTagValue')}, ` +
        `but this event is kind ${context.kind} with ${context.subjectTag} = ${context.subjectTagValue}. ` +
        'Use the matching typed helpers (contributeEventAssertion with aggregateEventContributions, and so on) with the same subject, or proofVersion v1 throughout.',
      )
    }
  }
}

function aggregateContributionsWithSubjectTags(
  circle: TrustCircle,
  subject: string,
  contributions: Contribution[],
  options: AggregateOptions | undefined,
  subjectTags: string[][],
  // The options `limits` is read from, as verifyProof reads it, once. The
  // typed helpers hand on as `options` a copy with the kind added, which holds
  // only the caller's own enumerable fields, each read once in copying.
  given: AggregateOptions | TypedAggregateOptions | undefined,
): EventTemplate {
  const { aggregateFn, aggName, kind, proofVersion: requested } = resolveAggregate(options)
  const contributionBounds = contributionBoundsFrom(options)
  const proofVersion = resolveProofVersion(requested, contributions)
  const publisherTagList = publisherTags(options)
  if (circle.size !== circle.members.length) {
    throw new Error(`Trust circle size mismatch: size=${circle.size}, members=${circle.members.length}`)
  }
  if (circle.circleId !== computeCircleId(circle.members)) {
    throw new Error('Trust circle circleId does not match its members')
  }

  const proofContext = proofVersion === 'v2'
    ? resolveV2Context(subject, kind, subjectTags)
    : undefined
  if (proofContext !== undefined) assertV2ContextMatches(contributions, proofContext)
  const scope = field(circle, 'scope') as string | undefined ?? circle.circleId
  const expectedElectionId = proofContext === undefined
    ? electionId(scope, subject)
    : electionIdV2(scope, subject, proofContext)

  // Validate all signatures
  // The first contribution ring-sig refuses only for how a field is written.
  // The check of each signature tag, further on, refuses one that arrives as
  // JSON, and the guard after it refuses any other
  let firstLeftToTagCheck: number | undefined
  for (let i = 0; i < contributions.length; i++) {
    const contribution = contributions[i]
    if (contribution.keyImage !== contribution.signature.keyImage) {
      throw new Error(`Detached key image does not match signature at contribution index ${i}`)
    }
    if (!sameStringArray(contribution.signature.ring, circle.members)) {
      throw new Error(`Signature ring does not match trust circle at contribution index ${i}`)
    }
    if (contribution.signature.electionId !== expectedElectionId) {
      throw new Error(`Signature electionId does not match trust circle subject at contribution index ${i}`)
    }
    for (const name of Object.keys(contribution.metrics)) {
      const reason = reservedMetricNameReason(name)
      if (reason !== undefined) throw new Error(`${reason} (contribution index ${i})`)
    }
    const expectedMessage = proofContext === undefined
      ? canonicalMessage(circle.circleId, subject, contribution.metrics)
      : canonicalMessageV2(circle.circleId, subject, contribution.metrics, proofContext)
    if (contribution.signature.message !== expectedMessage) {
      throw new Error(`Signature signed message does not match contribution metrics at contribution index ${i}`)
    }
    if (contributionBounds !== undefined) {
      const violations = contributionBoundViolations(contribution.metrics, contributionBounds)
      if (violations.length > 0) throw new Error(`Contribution index ${i} ${violations.join('; ')}`)
    }
    if (!lsagVerify(forRingSig(contribution.signature))) {
      if (!soundAsReadBefore(contribution.signature, circle.members.length)) {
        throw new Error(`Invalid LSAG signature at contribution index ${i}`)
      }
      firstLeftToTagCheck ??= i
    }
  }

  // Check key image uniqueness
  const keyImages: string[] = []
  for (const c of contributions) {
    if (hasDuplicateKeyImage(c.keyImage, keyImages)) {
      throw new Error(`Duplicate key image detected: ${c.keyImage}`)
    }
    keyImages.push(c.keyImage)
  }

  // The contributions are published in key-image order. Every check that
  // names a contribution reads them in the caller's order, by the caller's
  // index.
  const order = keyImageOrder(keyImages)
  const published = order.map(index => contributions[index])

  // Aggregate metrics, and check each, in the order the caller's contributions
  // name them
  const allMetricKeys = new Set<string>()
  for (const c of contributions) {
    for (const key of Object.keys(c.metrics)) allMetricKeys.add(key)
  }
  const aggregatedMetrics: Array<[string, number]> = []
  for (const key of allMetricKeys) {
    // Each value as verifyProof reads it back from the signed message, and in
    // the order it reads them, so that an aggregateFn is given here what
    // verifyProof will give it
    const values = published
      .map(c => (Object.hasOwn(c.metrics, key) ? c.metrics[key] : undefined))
      .filter((v): v is number => v !== undefined)
      .map(v => (v === 0 ? 0 : v))
    const aggregated = aggregateFn(values)
    if (!Number.isFinite(aggregated)) {
      throw new Error(`aggregateFn returned non-finite value for metric "${key}": ${aggregated}`)
    }
    aggregatedMetrics.push([key, aggregated])
  }

  // The metric tags are published in name order (by UTF-16 code unit, as
  // Array.prototype.sort orders strings), whatever order the contributions
  // name them in
  const metricTags = aggregatedMetrics
    .map(([k, v]) => [k, String(v)])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const sigTags = contributions.map(c => ['veil-sig', serialiseSig(c.signature), c.keyImage])
  // Each signature tag is read here as verifyProof will read it, after every
  // check above
  for (let i = 0; i < sigTags.length; i++) {
    const problem = verifierProblem(sigTags[i], circle.members, contributions[i].metrics, i, UNLIMITED)
    if (problem !== undefined) throw new Error(`Contribution index ${i} would fail verifyProof: ${problem}`)
    // nostr-veil signs under ring-sig's own domain alone. The domain is read
    // from the tag as it will be published.
    const domain = field(JSON.parse(sigTags[i][1]), 'domain')
    if (domain !== undefined && domain !== DEFAULT_LSAG_DOMAIN) {
      throw new Error(`Contribution index ${i} is signed under an LSAG domain nostr-veil does not use`)
    }
  }
  // No contribution ring-sig refused is published. The loop above refuses each
  // that arrives as JSON; an object that writes itself out as a sound tag, as
  // one with a toJSON of its own can, is refused here
  if (firstLeftToTagCheck !== undefined) {
    throw new Error(`Invalid LSAG signature at contribution index ${firstLeftToTagCheck}`)
  }

  // The caller's limits are read and applied only now, after every check
  // above, so what is refused without them is refused with the same error
  const limits = limitsFrom(given)
  if (limits !== undefined) {
    const malformed = limitsProblem(limits)
    if (malformed !== undefined) throw new Error(malformed)
    // What every contribution shares first, so that leaving out each in turn
    // is not the way to find it
    const shared = sharedLimitProblem(subject, circle.members, limits)
    if (shared !== undefined) throw new Error(`The aggregated event would fail verifyProof: ${shared}`)
    for (let i = 0; i < sigTags.length; i++) {
      const problem = verifierProblem(sigTags[i], circle.members, contributions[i].metrics, i, limits)
      if (problem !== undefined) throw new Error(`Contribution index ${i} would fail verifyProof: ${problem}`)
    }
    const workProblem = signatureWorkProblem(circle.members.length, sigTags.length, limits)
    if (workProblem !== undefined) throw new Error(`The aggregated event would fail verifyProof: ${workProblem}`)
  }

  const tags: string[][] = [
    ['d', subject],
    ...subjectTags,
    ...publisherTagList,
    ...metricTags,
    ['veil-ring', ...circle.members],
    ['veil-threshold', String(contributions.length), String(circle.size)],
    ['veil-agg', aggName],
  ]
  if (proofVersion === 'v2') {
    tags.push(['veil-version', '2'])
  }
  // Only a scoped circle emits veil-scope: unscoped events stay byte-identical
  // to pre-veil-scope output, and verifyProof treats an absent tag as circle-scoped.
  if (field(circle, 'scope') !== undefined) {
    tags.push(['veil-scope', field(circle, 'scope') as string])
  }
  tags.push(...order.map(index => sigTags[index]))

  const template: EventTemplate = { kind, tags, content: '' }
  // Then the tags of the event as it is returned, which leaving out a
  // contribution can bring within the limits: their count, and each name.
  // Tags added afterwards are the publisher's own.
  if (limits !== undefined) {
    const excess = eventLimitExcess(template, limits)
    if (excess !== undefined) throw new Error(`The aggregated event would fail verifyProof: Event ${limitExcessText(excess)}`)
  }
  return template
}

/**
 * Aggregate multiple anonymous contributions into a single NIP-85 event.
 *
 * Validates all LSAG signatures and checks key image uniqueness before
 * aggregating metrics (default: median), then reads each signature tag it
 * would publish as `verifyProof` reads one, with no limit applied. The
 * limits are the verifier's to choose, unless `limits` is given. The result
 * is a standard NIP-85 event with additional `veil-ring`, `veil-threshold`,
 * `veil-agg`, `veil-sig`, and -- for a circle with a federation scope --
 * `veil-scope` tags.
 *
 * The contributions are published in key-image order and the metric tags in
 * name order, whatever order the contributions are passed in or name their
 * metrics in. Where an error names a contribution by index, it is the index in
 * the list passed.
 *
 * @param circle - Trust circle the contributions belong to
 * @param subject - The d-tag value (must match what contributors signed)
 * @param contributions - Array of {@link Contribution} objects from circle members
 * @param options - Optional configuration
 * @param options.aggregate - Name of a built-in aggregate function: 'median' (default), 'mean', 'sum', 'min', or 'max'. Recorded in the `veil-agg` tag so verifiers can recompute the aggregate automatically.
 * @param options.aggregateFn - A custom function to combine metric values. Recorded as `veil-agg: custom`; verifiers must be passed the same function. Prefer `aggregate` for the standard functions. It is handed the values in the order of the signature tags it publishes, which is the order `verifyProof` hands them in.
 * @param options.kind - NIP-85 assertion kind (default: 30382 USER). This
 *   legacy option is kept for compatibility and still emits the user-style
 *   `p` subject tag. Prefer `aggregateEventContributions`,
 *   `aggregateAddressableContributions`, or `aggregateIdentifierContributions`
 *   for non-user assertion kinds.
 * @param options.expiration - Optional NIP-40 expiration, unix time in seconds.
 *   Emitted as an `expiration` tag. The circle does not sign it; the
 *   publisher's Nostr signature covers it. The typed helpers accept it too.
 * @param options.alt - Optional NIP-31 alt text, emitted as an `alt` tag on the
 *   same terms as `expiration`.
 * @param options.contributionBounds - Optional bounds on each contribution, by
 *   metric name. A contribution outside them throws. Set it whenever the
 *   aggregate is not median: a key image stops a second contribution, not one
 *   large value. The typed helpers accept it too.
 * @param options.limits - Optional limits, as `verifyProof` takes them. Given,
 *   the aggregator refuses to build an event over one of them, after every
 *   other check: first a `d` tag or ring over a limit, which every
 *   contribution shares, then a contribution over a limit, naming its index,
 *   then the tags of the event as it is returned. Left out, a
 *   contribution that only a limit turns away still aggregates, as before.
 *   The typed helpers accept it too. The contribute helpers do not: they
 *   build a contribution, not an event, and the aggregator checks each
 *   contribution it is given.
 * @returns An unsigned {@link EventTemplate} with proof tags — sign and publish as a standard Nostr event
 * @throws If any LSAG signature is invalid, duplicate key images are detected, an unknown aggregate name is supplied, a contribution is outside `contributionBounds`, or `expiration`, `alt` or the bounds are malformed
 * @throws If `verifyProof` would turn away a contribution's signature tag whatever its limits. The error names the contribution's index (`Contribution index 1 would fail verifyProof: ...`), so it can be left out.
 * @throws If a contribution is signed under an LSAG domain other than ring-sig's own (`Contribution index 1 is signed under an LSAG domain nostr-veil does not use`)
 * @throws If `limits` is given and holds a value that is not a limit (`limits.maxRingSize must be a non-negative number`), or the `d` tag or ring (`The aggregated event would fail verifyProof: ...`), a contribution (`Contribution index 1 would fail verifyProof: ...`) or the tags of the event as returned (`The aggregated event would fail verifyProof: ...`) is over one of them, checked in that order
 */
export function aggregateContributions(
  circle: TrustCircle,
  subject: string,
  contributions: Contribution[],
  options?: AggregateOptions
): EventTemplate {
  // A kind 30382 subject is a pubkey, which verifyProof requires as 64 lowercase hex
  assertHex64(subject, 'subject')
  return aggregateContributionsWithSubjectTags(circle, subject, contributions, options, [['p', subject]], options)
}

/**
 * Aggregate anonymous contributions into a kind 30383 event assertion.
 *
 * Emits `d` and `e` tags that both point at the event id.
 * The proof version follows the contributions (the typed contribute helpers
 * sign v2 by default), unless `proofVersion` is given. Takes the options of
 * {@link aggregateContributions} except `kind`, including `limits`, and
 * publishes the contributions in key-image order and the metric tags in name
 * order, as it does.
 */
export function aggregateEventContributions(
  circle: TrustCircle,
  eventId: string,
  contributions: Contribution[],
  options?: TypedAggregateOptions,
): EventTemplate {
  assertHex64(eventId, 'eventId')
  const copy = optionsWithKind(options, NIP85_KINDS.EVENT)
  return aggregateContributionsWithSubjectTags(circle, eventId, contributions, copy, [['e', eventId]], limitsSource(copy, options))
}

/**
 * Aggregate anonymous contributions into a kind 30384 addressable event assertion.
 *
 * Emits `d` and `a` tags that both point at the NIP-33 address.
 * The proof version follows the contributions (the typed contribute helpers
 * sign v2 by default), unless `proofVersion` is given. Takes the options of
 * {@link aggregateContributions} except `kind`, including `limits`, and
 * publishes the contributions in key-image order and the metric tags in name
 * order, as it does.
 */
export function aggregateAddressableContributions(
  circle: TrustCircle,
  address: string,
  contributions: Contribution[],
  options?: TypedAggregateOptions,
): EventTemplate {
  assertAddress(address)
  const copy = optionsWithKind(options, NIP85_KINDS.ADDRESSABLE)
  return aggregateContributionsWithSubjectTags(circle, address, contributions, copy, [['a', address]], limitsSource(copy, options))
}

/**
 * Aggregate anonymous contributions into a kind 30385 identifier assertion.
 *
 * Emits `d` for the identifier and `k` for its NIP-73 type (`web`, `isbn`,
 * `podcast:guid`, `<blockchain>:tx` and so on). With v2 contributions (the
 * default from `contributeIdentifierAssertion`) the kind and `k` value are
 * bound into the signed messages; v1 leaves the `k` value unsigned. Takes the
 * options of {@link aggregateContributions} except `kind`, including `limits`,
 * and publishes the contributions in key-image order and the metric tags in
 * name order, as it does.
 */
export function aggregateIdentifierContributions(
  circle: TrustCircle,
  identifier: string,
  kTag: string,
  contributions: Contribution[],
  options?: TypedAggregateOptions,
): EventTemplate {
  if (identifier === '') {
    throw new Error('identifier must be non-empty')
  }
  assertKTag(kTag)
  const copy = optionsWithKind(options, NIP85_KINDS.IDENTIFIER)
  return aggregateContributionsWithSubjectTags(circle, identifier, contributions, copy, [['k', kTag]], limitsSource(copy, options))
}
