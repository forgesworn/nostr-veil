import { lsagVerify, hasDuplicateKeyImage } from '@forgesworn/ring-sig'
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

export type AggregateOptions = AggregateFn | ({
  aggregateFn?: AggregateFn
  aggregate?: AggregateName
  kind?: number
  proofVersion?: ProofVersion
} & PublisherTagOptions & ContributionBoundsOptions)
export type TypedAggregateOptions = AggregateFn | ({
  aggregateFn?: AggregateFn
  aggregate?: AggregateName
  proofVersion?: ProofVersion
} & PublisherTagOptions & ContributionBoundsOptions)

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

/** No limit at all: the limits are the verifier's to choose. */
const UNLIMITED: VerifyLimits = {
  maxRingSize: Infinity,
  maxSigPayloadBytes: Infinity,
  maxSignedMessageBytes: Infinity,
  maxMetricCount: Infinity,
  maxMetricNameLength: Infinity,
}

/**
 * What verifyProof would find wrong with a contribution's signature tag, read
 * as it reads one with no limit applied, or `undefined` for nothing. So only
 * what no verifier accepts, whatever its limits, is found.
 */
function verifierProblem(tag: string[], ring: string[], metrics: Record<string, number>, index: number): string | undefined {
  const errors: string[] = []
  const parsed = parseSignatureTag(tag, ring, index, UNLIMITED, errors)
  if (parsed === null) return errors[0].replace(`Signature at index ${index} `, '')
  // The verifier turns away an empty metric name under any limit, and with no
  // limit its message would name one. The signed message holds these metrics.
  if (Object.keys(metrics).includes('')) return 'metric name must be non-empty'
  try {
    parseSignedMessage(parsed.fullSig.message, UNLIMITED)
  } catch (error) {
    return (error as Error).message
  }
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

function sameStringArray(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index])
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
      throw new Error(`Invalid LSAG signature at contribution index ${i}`)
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

  // Aggregate metrics
  const allMetricKeys = new Set<string>()
  for (const c of contributions) {
    for (const key of Object.keys(c.metrics)) allMetricKeys.add(key)
  }
  const aggregatedMetrics: Record<string, number> = {}
  for (const key of allMetricKeys) {
    // Each value as verifyProof reads it back from the signed message, so that
    // an aggregateFn is given here what verifyProof will give it
    const values = contributions
      .map(c => (Object.hasOwn(c.metrics, key) ? c.metrics[key] : undefined))
      .filter((v): v is number => v !== undefined)
      .map(v => (v === 0 ? 0 : v))
    const aggregated = aggregateFn(values)
    if (!Number.isFinite(aggregated)) {
      throw new Error(`aggregateFn returned non-finite value for metric "${key}": ${aggregated}`)
    }
    aggregatedMetrics[key] = aggregated
  }

  const metricTags = Object.entries(aggregatedMetrics).map(([k, v]) => [k, String(v)])
  const sigTags = contributions.map(c => ['veil-sig', serialiseSig(c.signature), c.keyImage])
  // Each signature tag is read here as verifyProof will read it, after every
  // check above
  for (let i = 0; i < sigTags.length; i++) {
    const problem = verifierProblem(sigTags[i], circle.members, contributions[i].metrics, i)
    if (problem !== undefined) throw new Error(`Contribution index ${i} would fail verifyProof: ${problem}`)
    // nostr-veil signs under ring-sig's own domain alone. The domain is read
    // from the tag as it will be published.
    const domain = field(JSON.parse(sigTags[i][1]), 'domain')
    if (domain !== undefined && domain !== DEFAULT_LSAG_DOMAIN) {
      throw new Error(`Contribution index ${i} is signed under an LSAG domain nostr-veil does not use`)
    }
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
  tags.push(...sigTags)

  return { kind, tags, content: '' }
}

/**
 * Aggregate multiple anonymous contributions into a single NIP-85 event.
 *
 * Validates all LSAG signatures and checks key image uniqueness before
 * aggregating metrics (default: median), then reads each signature tag it
 * would publish as `verifyProof` reads one, with no limit applied. The
 * limits are the verifier's to choose. The result is a standard NIP-85
 * event with additional `veil-ring`, `veil-threshold`, `veil-agg`, `veil-sig`,
 * and -- for a circle with a federation scope -- `veil-scope` tags.
 *
 * @param circle - Trust circle the contributions belong to
 * @param subject - The d-tag value (must match what contributors signed)
 * @param contributions - Array of {@link Contribution} objects from circle members
 * @param options - Optional configuration
 * @param options.aggregate - Name of a built-in aggregate function: 'median' (default), 'mean', 'sum', 'min', or 'max'. Recorded in the `veil-agg` tag so verifiers can recompute the aggregate automatically.
 * @param options.aggregateFn - A custom function to combine metric values. Recorded as `veil-agg: custom`; verifiers must be passed the same function. Prefer `aggregate` for the standard functions.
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
 * @returns An unsigned {@link EventTemplate} with proof tags — sign and publish as a standard Nostr event
 * @throws If any LSAG signature is invalid, duplicate key images are detected, an unknown aggregate name is supplied, a contribution is outside `contributionBounds`, or `expiration`, `alt` or the bounds are malformed
 * @throws If `verifyProof` would turn away a contribution's signature tag whatever its limits. The error names the contribution's index (`Contribution index 1 would fail verifyProof: ...`), so it can be left out.
 * @throws If a contribution is signed under an LSAG domain other than ring-sig's own (`Contribution index 1 is signed under an LSAG domain nostr-veil does not use`)
 */
export function aggregateContributions(
  circle: TrustCircle,
  subject: string,
  contributions: Contribution[],
  options?: AggregateOptions
): EventTemplate {
  // A kind 30382 subject is a pubkey, which verifyProof requires as 64 lowercase hex
  assertHex64(subject, 'subject')
  return aggregateContributionsWithSubjectTags(circle, subject, contributions, options, [['p', subject]])
}

/**
 * Aggregate anonymous contributions into a kind 30383 event assertion.
 *
 * Emits `d` and `e` tags that both point at the event id.
 * The proof version follows the contributions (the typed contribute helpers
 * sign v2 by default), unless `proofVersion` is given.
 */
export function aggregateEventContributions(
  circle: TrustCircle,
  eventId: string,
  contributions: Contribution[],
  options?: TypedAggregateOptions,
): EventTemplate {
  assertHex64(eventId, 'eventId')
  return aggregateContributionsWithSubjectTags(
    circle,
    eventId,
    contributions,
    optionsWithKind(options, NIP85_KINDS.EVENT),
    [['e', eventId]],
  )
}

/**
 * Aggregate anonymous contributions into a kind 30384 addressable event assertion.
 *
 * Emits `d` and `a` tags that both point at the NIP-33 address.
 * The proof version follows the contributions (the typed contribute helpers
 * sign v2 by default), unless `proofVersion` is given.
 */
export function aggregateAddressableContributions(
  circle: TrustCircle,
  address: string,
  contributions: Contribution[],
  options?: TypedAggregateOptions,
): EventTemplate {
  assertAddress(address)
  return aggregateContributionsWithSubjectTags(
    circle,
    address,
    contributions,
    optionsWithKind(options, NIP85_KINDS.ADDRESSABLE),
    [['a', address]],
  )
}

/**
 * Aggregate anonymous contributions into a kind 30385 identifier assertion.
 *
 * Emits `d` for the identifier and `k` for its NIP-73 type (`web`, `isbn`,
 * `podcast:guid`, `<blockchain>:tx` and so on). With v2 contributions (the
 * default from `contributeIdentifierAssertion`) the kind and `k` value are
 * bound into the signed messages; v1 leaves the `k` value unsigned.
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
  return aggregateContributionsWithSubjectTags(
    circle,
    identifier,
    contributions,
    optionsWithKind(options, NIP85_KINDS.IDENTIFIER),
    [['k', kTag]],
  )
}
