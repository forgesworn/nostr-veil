import { lsagVerify, hasDuplicateKeyImage } from '@forgesworn/ring-sig'
import { eventLimitExcess, limitExcessText, limitsProblem, resolveLimits } from './limits.js'
import type { ResolvedLimits } from './limits.js'
import { isReadableTag, shown } from '../nip85/shape.js'
import {
  canonicalMessage,
  canonicalMessageV2,
  computeCircleId,
  electionId,
  electionIdV2,
  MAX_SCOPE_LENGTH,
  SCOPE_RE,
} from './circle.js'
import type {
  AggregateFn,
  AggregateTagValue,
  ContributionBounds,
  ProofContext,
  ProofVerification,
  ProofVersion,
  SubjectTag,
} from './types.js'
import { AGGREGATES, isAggregateName, isAggregateTagValue } from './aggregate.js'
import { contributionBoundViolations, contributionBoundsProblem } from './bounds.js'
import { proofErrorKinds } from './error-kinds.js'
import { circleNotAccepted } from './turned-away.js'
import { reservedMetricNameReason } from './metric-names.js'
import { isUnixSecondsTagValue, PUBLISHER_TAGS } from '../nip85/tags.js'
import { NIP85_KINDS } from '../nip85/types.js'

/**
 * Verify all LSAG ring signatures in a Veil-enhanced NIP-85 event.
 *
 * Checks each `veil-sig` tag against the `veil-ring`, confirms key images are
 * distinct (no double-signing), validates the threshold metadata, and confirms
 * the published metric tags match the aggregate (named by the `veil-agg` tag) of the signed contribution messages.
 *
 * @param event - A Nostr event (or template) containing `veil-ring`, `veil-threshold`, and `veil-sig` tags
 * @param options - Optional aggregate function, needed only for events whose `veil-agg` tag is `custom`. Named aggregates are resolved from the tag automatically.
 * @returns A {@link ProofVerification} with `valid`, `circleSize`, `threshold`, `distinctSigners`, `subjectInRing`, `independentSigners`, and any `errors`
 */
export interface VerifyLimits {
  /** Maximum pubkeys accepted in a veil-ring. */
  maxRingSize: number
  /** Maximum serialised JSON payload bytes/chars in one veil-sig tag. */
  maxSigPayloadBytes: number
  /** Maximum canonical signed message bytes/chars inside one signature. */
  maxSignedMessageBytes: number
  /** Maximum number of metric entries inside one signed message. */
  maxMetricCount: number
  /**
   * Maximum metric tag name length inside one signed message. No tag on the
   * event may have a longer name either, unless it is a fixed proof tag or
   * begins `veil-`, which no check reads.
   */
  maxMetricNameLength: number
  /**
   * Maximum number of tags on the event, checked before any tag is read.
   * Left out, it follows `maxRingSize` and `maxMetricCount`: room for a
   * signature from every member, as many metrics as one contribution can sign
   * and the fixed tags, with some to spare, which is 1,200 with the default
   * limits. A proof's signatures, its distinct metric names and its fixed tags
   * must together be within it, so a proof whose members sign different metric
   * names can need it raised.
   */
  maxTagCount?: number
  /**
   * Maximum length of the subject, the `d` tag's value, in UTF-16 code units.
   * The default, 512, turns away no subject that can be signed: the LSAG
   * election id holds the subject and is itself limited to 512 bytes.
   */
  maxSubjectLength?: number
}

export const DEFAULT_VERIFY_LIMITS: VerifyLimits = {
  maxRingSize: 1000,
  maxSigPayloadBytes: 128_000,
  maxSignedMessageBytes: 16_384,
  maxMetricCount: 128,
  maxMetricNameLength: 64,
  maxSubjectLength: 512,
}

const HEX64_RE = /^[0-9a-f]{64}$/
const KEY_IMAGE_RE = /^[0-9a-f]{66}$/
const DECIMAL_INTEGER_RE = /^(0|[1-9]\d*)$/
const META_TAGS = new Set(['d', 'p', 'e', 'a', 'k'])
const SUBJECT_HINT_TAGS = ['p', 'e', 'a'] as const
/** Longest allowed length of each fixed-shape proof tag (veil-ring is name plus members). */
const VEIL_TAG_LENGTHS: ReadonlyArray<readonly [string, number]> = [
  ['veil-ring', Infinity],
  ['veil-threshold', 3],
  ['veil-agg', 2],
  ['veil-version', 2],
  ['veil-scope', 2],
  ['veil-sig', 3],
]

export type VerifyOptions = AggregateFn | {
  /**
   * The circles whose proofs you accept, by circle id (`computeCircleId` of
   * the sorted members). A proof that verifies says nothing about who is in
   * the ring, as anyone can make a circle. A proof from a circle not on the
   * list is turned away before any signature is checked, so junk from an
   * unknown circle costs one hash and no LSAG check. Each id is 64-character
   * lowercase hex. A value that is not a list, or an entry that is not such
   * an id, fails every proof, and an empty list accepts no circle.
   */
  acceptedCircleIds?: Iterable<string>
  aggregateFn?: AggregateFn
  /**
   * Expected event kind. Strongly recommended for v1 proofs: their signatures
   * are not bound to the event kind, so a valid proof can be re-published under
   * a different NIP-85 kind with the same d-tag. Pass the kind you intend to
   * consume (or require proof version v2 via `requireProofVersion`). Kinds
   * outside 30382-30385 are always rejected, whatever is passed here.
   */
  expectedKind?: number
  /**
   * Limits over the defaults in {@link DEFAULT_VERIFY_LIMITS}. A limit left
   * out takes its default. Each must be a non-negative number, `Infinity` to
   * lift it. Any other value, such as `NaN` or a string, fails the proof, as a
   * limit compared against it would be switched off.
   */
  limits?: Partial<VerifyLimits>
  requireProofVersion?: ProofVersion
  /**
   * Reject the event unless it was published with this aggregate function. The
   * `veil-agg` tag is the publisher's choice and the circle does not sign it,
   * so anyone can republish the same signatures under another function: three
   * scores of 20, 20 and 95 read as 20 under `median` and 95 under `max`, and
   * both verify. Name the function your application expects. An event with no
   * `veil-agg` tag reads as `median`. For `custom`, pass `aggregateFn` too.
   */
  requireAggregate?: AggregateTagValue
  /**
   * Reject the event if any contribution carries a value outside these bounds.
   * A key image stops a member contributing twice, not contributing one large
   * value, so a tally read from `sum` needs each ballot bounded, for example
   * `{ rank: { min: 0, max: 1, integer: true, required: true } }`.
   */
  contributionBounds?: ContributionBounds
  /**
   * Fail closed when the d-tag subject is itself a veil-ring member. A ring
   * signature hides which member signed, so one of the valid signatures may be
   * the subject's own. Default false: the proof stays valid and the result
   * reports `subjectInRing` and `independentSigners` for the caller to judge.
   */
  rejectSubjectInRing?: boolean
}

interface SignedMessageV1 {
  circleId: string
  subject: string
  metrics: Record<string, number>
  proofVersion?: undefined
}

interface SignedMessageV2 {
  circleId: string
  subject: string
  metrics: Record<string, number>
  proofVersion: 'v2'
  kind: number
  subjectTag: SubjectTag
  subjectTagValue: string
}

type SignedMessage = SignedMessageV1 | SignedMessageV2

function aggregateFnFromOptions(options?: VerifyOptions): AggregateFn {
  return typeof options === 'function'
    ? options
    : options?.aggregateFn ?? AGGREGATES.median
}

function limitsFromOptions(options?: VerifyOptions): ResolvedLimits {
  return resolveLimits(DEFAULT_VERIFY_LIMITS, typeof options === 'function' ? undefined : options?.limits)
}

function rejectsSubjectInRing(options?: VerifyOptions): boolean {
  return typeof options === 'function' ? false : options?.rejectSubjectInRing === true
}

/**
 * Build a failed {@link ProofVerification}. No signatures are counted, so
 * `distinctSigners` and `independentSigners` are 0. `subjectInRing` is false
 * unless the ring has already been parsed and checked.
 */
function failure(
  errors: string[],
  fields: { circleSize?: number; threshold?: number; subjectInRing?: boolean } = {},
): ProofVerification {
  return {
    valid: false,
    circleSize: fields.circleSize ?? 0,
    threshold: fields.threshold ?? 0,
    distinctSigners: 0,
    subjectInRing: fields.subjectInRing ?? false,
    independentSigners: 0,
    errors,
  }
}

function requiredProofVersion(options?: VerifyOptions): ProofVersion | undefined {
  return typeof options === 'function' ? undefined : options?.requireProofVersion
}

/**
 * Read the policy options that constrain how the event was aggregated. Both
 * can arrive from signed deployment configuration, so a malformed value is an
 * error to report, not a setting to ignore.
 */
function aggregationPolicyFrom(options: VerifyOptions | undefined): {
  requireAggregate?: AggregateTagValue
  contributionBounds?: ContributionBounds
  error?: string
} {
  if (typeof options === 'function' || options === undefined) return {}

  const requireAggregate: unknown = options.requireAggregate
  if (requireAggregate !== undefined && !isAggregateTagValue(requireAggregate)) {
    return { error: 'requireAggregate must be one of median, mean, sum, min, max or custom' }
  }

  const contributionBounds: unknown = options.contributionBounds
  if (contributionBounds !== undefined) {
    const problem = contributionBoundsProblem(contributionBounds)
    if (problem !== undefined) return { error: problem }
  }

  return {
    ...(requireAggregate === undefined ? {} : { requireAggregate }),
    ...(contributionBounds === undefined ? {} : { contributionBounds: contributionBounds as ContributionBounds }),
  }
}

/**
 * Check the `veil-agg` tag names the aggregate the caller requires. An absent
 * tag reads as median, as it does when the metric tags are recomputed.
 */
function checkRequiredAggregate(tags: string[][], required: AggregateTagValue, errors: string[]): void {
  const aggTags = tags.filter(t => t[0] === 'veil-agg')
  if (aggTags.length > 1) {
    errors.push('Multiple veil-agg tags')
    return
  }
  const actual: unknown = aggTags.length === 0 ? 'median' : aggTags[0][1]
  if (actual !== required) {
    proofErrorKinds.push(errors, `veil-agg is "${String(actual)}" but "${required}" is required`, 'aggregate-mismatch')
  }
}

/**
 * Determine which aggregate function to verify the metric tags against.
 * Reads the `veil-agg` tag; an absent tag means median (pre-veil-agg events).
 * Returns null and records an error when the function cannot be determined.
 */
function resolveAggregateFn(
  tags: string[][],
  options: VerifyOptions | undefined,
  errors: string[],
): AggregateFn | null {
  const aggTags = tags.filter(t => t[0] === 'veil-agg')
  if (aggTags.length > 1) {
    errors.push('Multiple veil-agg tags')
    return null
  }
  if (aggTags.length === 0) {
    // No veil-agg tag: pre-veil-agg event, median unless the caller overrides.
    return aggregateFnFromOptions(options)
  }
  const value = aggTags[0][1]
  if (typeof value !== 'string' || value === '') {
    errors.push('Invalid veil-agg tag')
    return null
  }
  if (value === 'custom') {
    if (typeof options === 'function' || options?.aggregateFn) {
      return aggregateFnFromOptions(options)
    }
    errors.push('veil-agg is "custom": pass the aggregate function via options to verify the metric tags')
    return null
  }
  if (!isAggregateName(value)) {
    errors.push(`Unknown veil-agg function: ${value}`)
    return null
  }
  return AGGREGATES[value]
}

/**
 * Resolve the dedup scope an event's electionIds are built from. A `veil-scope`
 * tag names a federation scope shared across circles. Absent, the scope is the
 * circleId: per-circle isolation, and how every pre-veil-scope event verifies.
 * Returns null and records an error when the tag is malformed.
 */
function resolveScope(tags: string[][], circleId: string, errors: string[]): string | null {
  const scopeTags = tags.filter(t => t[0] === 'veil-scope')
  if (scopeTags.length > 1) {
    errors.push('Multiple veil-scope tags')
    return null
  }
  if (scopeTags.length === 0) {
    return circleId
  }
  const value = scopeTags[0][1]
  if (typeof value !== 'string' || value === '') {
    errors.push('Invalid veil-scope tag')
    return null
  }
  if (value.length > MAX_SCOPE_LENGTH) {
    errors.push(`veil-scope exceeds maximum length (${MAX_SCOPE_LENGTH})`)
    return null
  }
  if (!SCOPE_RE.test(value)) {
    errors.push('veil-scope is not a valid scope slug')
    return null
  }
  return value
}

function parseDecimalInteger(value: string | undefined): number | undefined {
  if (value === undefined || !DECIMAL_INTEGER_RE.test(value)) return undefined
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) ? parsed : undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertSubjectTag(value: string): asserts value is SubjectTag {
  if (value !== 'p' && value !== 'e' && value !== 'a' && value !== 'k') {
    throw new Error(`signed message subjectTag is not supported: ${value}`)
  }
}

function parseMetrics(rawMetrics: Record<string, unknown>, limits: VerifyLimits): Record<string, number> {
  const entries = Object.entries(rawMetrics)
  if (entries.length > limits.maxMetricCount) {
    throw new Error(`signed message exceeds maximum metric count (${limits.maxMetricCount})`)
  }

  const metrics: Record<string, number> = {}
  for (const [key, value] of entries) {
    if (key.length === 0 || key.length > limits.maxMetricNameLength) {
      throw new Error(`signed metric name exceeds maximum length (${limits.maxMetricNameLength})`)
    }
    const reason = reservedMetricNameReason(key)
    if (reason !== undefined) {
      throw new Error(`signed metric rejected: ${reason}`)
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`signed metric "${key}" is not a finite number`)
    }
    metrics[key] = value
  }
  return metrics
}

function parseSignedMessage(message: string, limits: VerifyLimits): SignedMessage {
  if (message.length > limits.maxSignedMessageBytes) {
    throw new Error(`signed message exceeds maximum size (${limits.maxSignedMessageBytes})`)
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(message)
  } catch {
    throw new Error('signed message is not valid JSON')
  }

  if (!isRecord(parsed)) {
    throw new Error('signed message must be a JSON object')
  }

  const { circleId, subject, metrics: rawMetrics } = parsed
  if (typeof circleId !== 'string' || typeof subject !== 'string' || !isRecord(rawMetrics)) {
    throw new Error('signed message has invalid shape')
  }

  const metrics = parseMetrics(rawMetrics, limits)

  if (parsed.proofVersion === 'v2') {
    const rawKind = parsed.kind
    const rawSubjectTag = parsed.subjectTag
    const rawSubjectTagValue = parsed.subjectTagValue
    if (typeof rawKind !== 'number' || !Number.isSafeInteger(rawKind) || rawKind < 0) {
      throw new Error('signed message kind is invalid')
    }
    if (typeof rawSubjectTag !== 'string') {
      throw new Error('signed message subjectTag is invalid')
    }
    assertSubjectTag(rawSubjectTag)
    if (typeof rawSubjectTagValue !== 'string' || rawSubjectTagValue === '') {
      throw new Error('signed message subjectTagValue is invalid')
    }

    const context = { kind: rawKind, subjectTag: rawSubjectTag, subjectTagValue: rawSubjectTagValue }
    if (message !== canonicalMessageV2(circleId, subject, metrics, context)) {
      throw new Error('signed message is not canonical')
    }

    return {
      circleId,
      kind: rawKind,
      metrics,
      proofVersion: 'v2',
      subject,
      subjectTag: rawSubjectTag,
      subjectTagValue: rawSubjectTagValue,
    }
  }

  if (parsed.proofVersion !== undefined) {
    throw new Error('signed message proof version is unsupported')
  }

  if (message !== canonicalMessage(circleId, subject, metrics)) {
    throw new Error('signed message is not canonical')
  }

  return { circleId, subject, metrics }
}

function extractPublishedMetrics(tags: string[][]): { metrics: Record<string, string>; errors: string[] } {
  const metrics: Record<string, string> = {}
  const errors: string[] = []

  for (const tag of tags) {
    const name = tag[0]
    if (META_TAGS.has(name) || PUBLISHER_TAGS.has(name) || name.startsWith('veil-')) continue
    if (name === '__proto__') {
      errors.push('Tag name "__proto__" is not allowed')
      continue
    }
    if (tag[1] === undefined) {
      errors.push(`Metric "${name}" is missing a value`)
      continue
    }
    // The circle signs only the name and value, so anything after them would
    // be publisher-controlled text riding on a circle-signed tag.
    if (tag.length > 2) {
      errors.push(`Metric "${name}" has extra elements the circle did not sign`)
      continue
    }
    if (Object.prototype.hasOwnProperty.call(metrics, name)) {
      errors.push(`Duplicate metric tag "${name}"`)
      continue
    }
    metrics[name] = tag[1]
  }

  return { metrics, errors }
}

function aggregateSignedMetrics(
  messages: SignedMessage[],
  aggregateFn: AggregateFn,
  errors: string[],
): Record<string, number> {
  const allMetricKeys = new Set<string>()
  for (const message of messages) {
    for (const key of Object.keys(message.metrics)) allMetricKeys.add(key)
  }

  const aggregatedMetrics: Record<string, number> = {}
  for (const key of allMetricKeys) {
    const values = messages
      .map(message => (Object.hasOwn(message.metrics, key) ? message.metrics[key] : undefined))
      .filter((v): v is number => v !== undefined)
    const aggregated = aggregateFn(values)
    if (!Number.isFinite(aggregated)) {
      errors.push(`aggregateFn returned non-finite value for metric "${key}": ${aggregated}`)
      continue
    }
    aggregatedMetrics[key] = aggregated
  }
  return aggregatedMetrics
}

function comparePublishedMetrics(
  publishedMetrics: Record<string, string>,
  signedMetrics: Record<string, number>,
  errors: string[],
): void {
  for (const [key, value] of Object.entries(signedMetrics)) {
    const published = Object.hasOwn(publishedMetrics, key) ? publishedMetrics[key] : undefined
    if (published === undefined) {
      errors.push(`Missing metric "${key}" derived from signed contributions`)
      continue
    }
    if (published !== String(value)) {
      errors.push(`Published metric "${key}" (${published}) does not match signed contributions (${value})`)
    }
  }

  for (const key of Object.keys(publishedMetrics)) {
    if (!Object.prototype.hasOwnProperty.call(signedMetrics, key)) {
      errors.push(`Published metric "${key}" is not signed by any contribution`)
    }
  }
}

interface ParsedSignature {
  fullSig: {
    c0: string
    electionId: string
    keyImage: string
    message: string
    responses: string[]
    ring: string[]
    domain?: string
  }
  keyImage: string
}

function parseSignatureTag(
  tag: string[],
  ring: string[],
  index: number,
  limits: VerifyLimits,
  errors: string[],
): ParsedSignature | null {
  const payload = tag[1]
  if (typeof payload !== 'string') {
    errors.push(`Signature at index ${index} missing signature payload`)
    return null
  }
  if (payload.length > limits.maxSigPayloadBytes) {
    errors.push(`Signature at index ${index} signature payload exceeds maximum size (${limits.maxSigPayloadBytes})`)
    return null
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(payload)
  } catch {
    errors.push(`Signature at index ${index} signature payload is not valid JSON`)
    return null
  }
  if (!isRecord(parsed)) {
    errors.push(`Signature at index ${index} signature payload must be a JSON object`)
    return null
  }

  const keyImage = tag[2]
  if (typeof keyImage !== 'string' || !KEY_IMAGE_RE.test(keyImage)) {
    errors.push(`Signature at index ${index} key image is invalid`)
    return null
  }

  const { c0, electionId: eid, message, responses, domain } = parsed
  if (typeof c0 !== 'string' || !HEX64_RE.test(c0)) {
    errors.push(`Signature at index ${index} c0 is invalid`)
    return null
  }
  if (typeof eid !== 'string' || eid === '') {
    errors.push(`Signature at index ${index} missing electionId`)
    return null
  }
  if (typeof message !== 'string') {
    errors.push(`Signature at index ${index} missing signed message`)
    return null
  }
  if (message.length > limits.maxSignedMessageBytes) {
    errors.push(`Signature at index ${index} signed message exceeds maximum size (${limits.maxSignedMessageBytes})`)
    return null
  }
  if (!Array.isArray(responses) || responses.length !== ring.length) {
    errors.push(`Signature at index ${index} response count does not match veil-ring size`)
    return null
  }
  for (let responseIndex = 0; responseIndex < responses.length; responseIndex++) {
    if (typeof responses[responseIndex] !== 'string' || !HEX64_RE.test(responses[responseIndex])) {
      errors.push(`Signature at index ${index} response ${responseIndex} is invalid`)
      return null
    }
  }
  if (domain !== undefined && typeof domain !== 'string') {
    errors.push(`Signature at index ${index} domain is invalid`)
    return null
  }

  return {
    fullSig: {
      c0,
      electionId: eid,
      keyImage,
      message,
      responses,
      ring,
      ...(domain === undefined ? {} : { domain }),
    },
    keyImage,
  }
}

function declaredProofVersion(tags: string[][], errors: string[]): ProofVersion | undefined {
  const versionTags = tags.filter(t => t[0] === 'veil-version')
  if (versionTags.length > 1) {
    errors.push('Multiple veil-version tags')
    return undefined
  }
  if (versionTags.length === 0) return undefined
  if (versionTags[0][1] !== '2') {
    errors.push(`Unknown veil-version: ${versionTags[0][1]}`)
    return undefined
  }
  return 'v2'
}

function proofVersionOf(message: SignedMessage): ProofVersion {
  return message.proofVersion ?? 'v1'
}

function expectedElectionId(
  scope: string,
  subject: string,
  message: SignedMessage,
): string {
  if (message.proofVersion !== 'v2') {
    return electionId(scope, subject)
  }
  const context: Required<Pick<ProofContext, 'kind' | 'subjectTag' | 'subjectTagValue'>> = {
    kind: message.kind,
    subjectTag: message.subjectTag,
    subjectTagValue: message.subjectTagValue,
  }
  return electionIdV2(scope, subject, context)
}

function subjectTagValue(tags: string[][], name: SubjectTag): string | undefined {
  const values = tags.filter(t => t[0] === name).map(t => t[1]).filter((v): v is string => typeof v === 'string')
  if (values.length !== 1) return undefined
  return values[0]
}

function validateV2EventBinding(
  event: { kind: number; tags: string[][] },
  subject: string,
  message: SignedMessageV2,
  index: number,
  errors: string[],
): boolean {
  let valid = true
  if (message.kind !== event.kind) {
    errors.push(`Signature at index ${index} signed message kind mismatch`)
    valid = false
  }

  const tagValue = subjectTagValue(event.tags, message.subjectTag)
  if (tagValue === undefined) {
    errors.push(`Signature at index ${index} bound subject tag ${message.subjectTag} missing or duplicated`)
    valid = false
  } else if (tagValue !== message.subjectTagValue) {
    errors.push(`Signature at index ${index} bound subject tag ${message.subjectTag} mismatch`)
    valid = false
  }

  if (message.subjectTag !== 'k' && message.subjectTagValue !== subject) {
    errors.push(`Signature at index ${index} bound subject tag value does not match d-tag`)
    valid = false
  }

  return valid
}

/** The kinds a ring proof may be published on: NIP-85 user, event, addressable and identifier assertions. */
const ASSERTION_KINDS: ReadonlySet<number> = new Set([
  NIP85_KINDS.USER,
  NIP85_KINDS.EVENT,
  NIP85_KINDS.ADDRESSABLE,
  NIP85_KINDS.IDENTIFIER,
])

/**
 * Reads the `acceptedCircleIds` option, once. A list that cannot be read, or holds
 * an entry that is not a circle id, is a list that cannot be trusted to name
 * the circles meant, so it fails every proof rather than accept the rest.
 */
export function readAcceptedCircleIds(given: unknown): { ids?: Set<string>, problem?: string } {
  if (given === undefined) return {}
  const notAList = { problem: 'acceptedCircleIds must be a list of circle ids' }
  // A string is iterable, but an id on its own is not a list of them
  if (given === null || typeof given !== 'object') return notAList
  // A list this function read already, handed on by verifyFederation
  if (readLists.has(given as Set<string>)) return { ids: given as Set<string> }
  const ids = new Set<string>()
  let first = -1
  let bad = 0
  try {
    // Read inside the guard: a proxy or a getter can throw on the read itself
    if (typeof (given as Iterable<unknown>)[Symbol.iterator] !== 'function') return notAList
    let index = 0
    for (const entry of given as Iterable<unknown>) {
      if (typeof entry === 'string' && HEX64_RE.test(entry)) {
        ids.add(entry)
      } else {
        if (first === -1) first = index
        bad++
      }
      index++
    }
  } catch {
    return notAList
  }
  if (bad > 0) {
    const more = bad > 1 ? ` (and ${bad - 1} more)` : ''
    return { problem: `acceptedCircleIds[${first}] is not a 64-character lowercase hex circle id${more}` }
  }
  readLists.add(ids)
  return { ids }
}

/** Lists of accepted circle ids already read, kept only by this module */
const readLists = new WeakSet<Set<string>>()

export function verifyProof(event: {
  kind: number
  tags: string[][]
  content: string
}, options?: VerifyOptions): ProofVerification {
  const errors: string[] = []
  const limits = limitsFromOptions(options)
  const requiredVersion = requiredProofVersion(options)
  const expectedKind = typeof options === 'function' ? undefined : options?.expectedKind
  const aggregationPolicy = aggregationPolicyFrom(options)
  if (aggregationPolicy.error !== undefined) {
    return failure([aggregationPolicy.error])
  }
  const { requireAggregate, contributionBounds } = aggregationPolicy
  const limitsError = limitsProblem(limits)
  if (limitsError !== undefined) {
    return failure([limitsError])
  }
  const accepted = readAcceptedCircleIds(typeof options === 'function' ? undefined : options?.acceptedCircleIds)
  if (accepted.problem !== undefined) {
    return failure([accepted.problem])
  }

  // An event from a relay can be anything. One that is not an object has no
  // kind, and is turned away with the events of no NIP-85 kind below.
  if (event === null || typeof event !== 'object') {
    return failure(['Event kind undefined is not a NIP-85 assertion kind (30382-30385)'])
  }

  // Bind the assertion class: v1 signatures are not bound to the event kind,
  // so without this check a proof can be replayed under a different NIP-85 kind
  if (expectedKind !== undefined && event.kind !== expectedKind) {
    errors.push(`Event kind ${shown(event.kind)} does not match expected kind ${expectedKind}`)
    return failure(errors)
  }

  // A ring proof is only defined on the four NIP-85 assertion kinds. Without
  // this, a proof copied onto any other kind (an attestation, a note, a label)
  // verifies, and a caller who forgets expectedKind reads it as an endorsement.
  if (!ASSERTION_KINDS.has(event.kind)) {
    return failure([`Event kind ${shown(event.kind)} is not a NIP-85 assertion kind (30382-30385)`])
  }

  // Every tag name must be a string, or later checks would throw instead of failing closed
  if (!Array.isArray(event.tags)) {
    return failure(['Malformed tag: every tag must be an array whose name is a string'])
  }
  // Before any tag is read: each check below reads every tag, and the errors
  // of some name tags one by one
  const excess = eventLimitExcess(event, limits)
  if (excess !== undefined) {
    return failure([`Event ${limitExcessText(excess)}`])
  }
  if (event.tags.some(t => !Array.isArray(t) || typeof t[0] !== 'string')) {
    return failure(['Malformed tag: every tag must be an array whose name is a string'])
  }
  // And every element after the name, as NIP-01 has it. The checks below
  // compare tag values, test them against patterns and print them, and each of
  // those converts an object to a string: that throws on one whose toString is
  // not a function, which JSON can carry, and overflows the stack on a list
  // nested deep enough.
  if (event.tags.some(t => !isReadableTag(t))) {
    return failure(['Malformed tag: every tag element must be a string'])
  }

  // Require d tag -- without it the electionId check cannot bind signatures to a subject
  const dTags = event.tags.filter(t => t[0] === 'd')
  const dTag = dTags[0]
  if (!dTag) {
    return failure(['Missing d tag'])
  }
  // A second d tag would let relays index the proof under a subject it was not made for
  if (dTags.length > 1) {
    return failure(['Multiple d tags'])
  }
  if (typeof dTag[1] !== 'string' || dTag[1] === '') {
    return failure(['Invalid d tag'])
  }
  if (dTag.length > 2) {
    return failure(['d tag has extra elements the circle did not sign'])
  }
  const subject = dTag[1]
  // On kind 30382 the subject is a pubkey, which NIP-85 writes as 64
  // lowercase hex, as the profiles have always required
  if (event.kind === NIP85_KINDS.USER && !HEX64_RE.test(subject)) {
    return failure(['Kind 30382 d tag must be a 64-character lowercase hex pubkey'])
  }

  // NIP-85: p, e and a tags MAY repeat the d value as a relay hint. On every kind
  // each may appear at most once and must name the subject, so a proof cannot
  // be indexed under someone else (#p queries, notifications).
  for (const hintTag of SUBJECT_HINT_TAGS) {
    const hints = event.tags.filter(t => t[0] === hintTag)
    if (hints.length > 1) {
      errors.push(`Multiple ${hintTag} tags: the subject tag must appear at most once`)
    } else if (hints.length === 1 && hints[0][1] !== subject) {
      errors.push(`Subject tag ${hintTag} does not match d tag`)
    }
  }
  const kTags = event.tags.filter(t => t[0] === 'k')
  if (kTags.length > 1) {
    errors.push('Multiple k tags: the subject tag must appear at most once')
  }
  // k names the NIP-73 identifier type and belongs only on kind 30385; on any
  // other kind nothing signs it, so it would only mis-index the proof (#k).
  if (kTags.length > 0 && event.kind !== NIP85_KINDS.IDENTIFIER) {
    errors.push('k tag is only allowed on kind 30385')
  }
  if (kTags.some(t => t.length > 2)) {
    errors.push('k tag has extra elements the circle did not sign')
  }

  // The publisher may set expiration and alt; the circle does not sign them.
  // Each may appear at most once and must be well formed.
  const expirations = event.tags.filter(t => t[0] === 'expiration')
  if (expirations.length > 1) {
    errors.push('Multiple expiration tags')
  } else if (expirations.length === 1 && !isUnixSecondsTagValue(expirations[0][1])) {
    errors.push('Invalid expiration tag: must be a unix time in seconds')
  }
  const alts = event.tags.filter(t => t[0] === 'alt')
  if (alts.length > 1) {
    errors.push('Multiple alt tags')
  } else if (alts.length === 1 && (typeof alts[0][1] !== 'string' || alts[0][1] === '')) {
    errors.push('Invalid alt tag: must be a non-empty string')
  }

  // The proof tags have a fixed shape. A second copy, or anything after the
  // expected elements, is not covered by the proof and could be read
  // differently by another implementation, so it is rejected.
  // (Duplicate veil-agg, veil-version and veil-scope tags are rejected where
  // those tags are read.)
  const shapeErrors: string[] = []
  for (const [name, length] of VEIL_TAG_LENGTHS) {
    const found = event.tags.filter(t => t[0] === name)
    if ((name === 'veil-ring' || name === 'veil-threshold') && found.length > 1) {
      shapeErrors.push(`Multiple ${name} tags`)
    }
    if (found.some(t => t.length > length)) {
      shapeErrors.push(`${name} tag has extra elements`)
    }
  }
  if (shapeErrors.length > 0) {
    return failure([...errors, ...shapeErrors])
  }

  const ringTag = event.tags.find(t => t[0] === 'veil-ring')
  if (!ringTag) {
    return failure(['Missing veil-ring tag'])
  }
  const ring = ringTag.slice(1)

  if (ring.length < 2) {
    return failure(['veil-ring requires at least 2 members'], { circleSize: ring.length })
  }

  // Guard against relay-supplied DoS: unbounded ring inflates memory + verification time
  if (ring.length > limits.maxRingSize) {
    return failure([`veil-ring exceeds maximum size (${limits.maxRingSize})`], { circleSize: ring.length })
  }

  // Validate ring members are valid hex pubkeys in sorted order
  for (let i = 0; i < ring.length; i++) {
    if (!HEX64_RE.test(ring[i])) {
      return failure([`Invalid pubkey format in veil-ring at index ${i}`], { circleSize: ring.length })
    }
    if (i > 0 && ring[i] <= ring[i - 1]) {
      return failure(['veil-ring pubkeys are not in sorted order'], { circleSize: ring.length })
    }
  }

  // The ring is valid, so its circle can be named. A caller who accepts only
  // some circles has the rest turned away here, before any signature is read
  const circleId = computeCircleId(ring)
  if (accepted.ids !== undefined && !accepted.ids.has(circleId)) {
    return circleNotAccepted(ring.length)
  }

  // The ring is parsed and validated. A ring signature hides which member
  // signed, so a subject that is a ring member may have signed for itself.
  // Meaningful for kind 30382, where the subject is a pubkey. On other kinds
  // the d-tag is an event id, address or identifier, which is a member key
  // only if it is written as one, so the same check is computed on every kind.
  // A pubkey is the same key in any case, and the ring is in lower case, so
  // the subject is looked for in lower case: missed, it would let a member
  // count their own signature about themselves. A member key is 64
  // characters, so nothing longer is lower-cased.
  const subjectInRing = subject.length === 64 && ring.includes(subject.toLowerCase())

  // Require veil-threshold tag
  const thresholdTag = event.tags.find(t => t[0] === 'veil-threshold')
  if (!thresholdTag) {
    return failure(['Missing veil-threshold tag'], { circleSize: ring.length, subjectInRing })
  }
  const threshold = parseDecimalInteger(thresholdTag[1])
  const declaredCircleSize = parseDecimalInteger(thresholdTag[2])
  const circleSize = ring.length

  // Validate threshold is a sane integer
  if (threshold === undefined || threshold < 1 || threshold > ring.length) {
    errors.push(`Invalid threshold: ${thresholdTag[1]}`)
    return failure(errors, { circleSize, subjectInRing })
  }
  if (declaredCircleSize !== circleSize) {
    errors.push(`veil-threshold circle size ${thresholdTag[2]} does not match veil-ring size ${circleSize}`)
    return failure(errors, { circleSize, threshold, subjectInRing })
  }

  const sigTags = event.tags.filter(t => t[0] === 'veil-sig')
  if (sigTags.length === 0) {
    errors.push('No veil-sig tags found')
    return failure(errors, { circleSize, threshold, subjectInRing })
  }

  // Cap sig tags at ring size -- legitimate events cannot have more sigs than members
  if (sigTags.length > ring.length) {
    errors.push(`Too many veil-sig tags (${sigTags.length}) for ring of size ${ring.length}`)
    return failure(errors, { circleSize, threshold, subjectInRing })
  }

  // Circle ID was derived from the already-validated sorted ring
  const expectedCircleId = circleId
  // Scope comes from the veil-scope tag, or defaults to the circleId
  const scope = resolveScope(event.tags, expectedCircleId, errors)
  if (scope === null) {
    return failure(errors, { circleSize, threshold, subjectInRing })
  }
  const declaredVersion = declaredProofVersion(event.tags, errors)
  if (errors.length > 0) {
    return failure(errors, { circleSize, threshold, subjectInRing })
  }

  // The publisher chooses veil-agg and the circle does not sign it. Checked
  // here, not earlier, so the signatures are still counted and a caller sees a
  // sound proof published under the wrong function for what it is.
  if (requireAggregate !== undefined) {
    checkRequiredAggregate(event.tags, requireAggregate, errors)
  }

  const keyImages: string[] = []
  const signedMessages: SignedMessage[] = []
  let validSigs = 0

  for (let i = 0; i < sigTags.length; i++) {
    const parsedSig = parseSignatureTag(sigTags[i], ring, i, limits, errors)
    if (parsedSig === null) continue

    let signedMessage: SignedMessage
    try {
      signedMessage = parseSignedMessage(parsedSig.fullSig.message, limits)
    } catch (e) {
      errors.push(`Signature at index ${i} ${(e as Error).message}`)
      continue
    }

    const messageVersion = proofVersionOf(signedMessage)
    if (requiredVersion !== undefined && messageVersion !== requiredVersion) {
      errors.push(`Signature at index ${i} proof version mismatch: expected ${requiredVersion}`)
      continue
    }
    if (declaredVersion !== undefined && messageVersion !== declaredVersion) {
      errors.push(`Signature at index ${i} proof version does not match veil-version tag`)
      continue
    }

    // Bind the signature to this event's subject and semantic context. v1 keeps
    // the historical electionId, while v2 also binds kind and subject hint tag.
    const expectedEid = expectedElectionId(scope, subject, signedMessage)
    if (parsedSig.fullSig.electionId !== expectedEid) {
      errors.push(`Signature at index ${i} electionId mismatch`)
      continue
    }
    if (signedMessage.circleId !== expectedCircleId) {
      errors.push(`Signature at index ${i} signed message circleId mismatch`)
      continue
    }
    if (signedMessage.subject !== subject) {
      errors.push(`Signature at index ${i} signed message subject mismatch`)
      continue
    }
    if (signedMessage.proofVersion === 'v2' && !validateV2EventBinding(event, subject, signedMessage, i, errors)) {
      continue
    }

    // A key image limits a member to one contribution, not to a sane value
    if (contributionBounds !== undefined) {
      const violations = contributionBoundViolations(signedMessage.metrics, contributionBounds)
      if (violations.length > 0) {
        for (const violation of violations) {
          proofErrorKinds.push(errors, `Signature at index ${i} ${violation}`, 'contribution-out-of-bounds')
        }
        continue
      }
    }

    if (!lsagVerify(parsedSig.fullSig)) {
      errors.push(`Invalid LSAG signature at index ${i}`)
      continue
    }

    if (hasDuplicateKeyImage(parsedSig.keyImage, keyImages)) {
      errors.push(`Duplicate key image at index ${i}`)
      continue
    }

    keyImages.push(parsedSig.keyImage)
    signedMessages.push(signedMessage)
    validSigs++
  }

  if (validSigs !== threshold) {
    errors.push(`veil-threshold signer count ${threshold} does not match ${validSigs} valid signatures`)
  }

  if (errors.length === 0) {
    // A required built-in aggregate is the function to recompute with, whatever
    // the caller supplied. Otherwise an event with no veil-agg tag would read as
    // median for the requirement above and then be recomputed with the caller's
    // own aggregateFn, letting a max through a median requirement.
    const aggregateFn = requireAggregate !== undefined && requireAggregate !== 'custom'
      ? AGGREGATES[requireAggregate]
      : resolveAggregateFn(event.tags, options, errors)
    if (aggregateFn !== null) {
      const published = extractPublishedMetrics(event.tags)
      // One at a time: there is an error for each metric tag it cannot take,
      // and so as many as the event has tags, more than one call can be given
      for (const error of published.errors) errors.push(error)
      const signedMetrics = aggregateSignedMetrics(signedMessages, aggregateFn, errors)
      comparePublishedMetrics(published.metrics, signedMetrics, errors)
    }
  }

  if (subjectInRing && rejectsSubjectInRing(options)) {
    errors.push('Subject is a veil-ring member')
  }

  return {
    valid: errors.length === 0 && validSigs === threshold,
    circleSize,
    threshold,
    distinctSigners: validSigs,
    subjectInRing,
    // Key images allow at most one signature per scope from the subject, so one
    // valid signature may be theirs when the subject is in the ring.
    independentSigners: subjectInRing ? Math.max(0, validSigs - 1) : validSigs,
    errors,
  }
}
