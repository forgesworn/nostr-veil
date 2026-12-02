import { canonicalMessage, canonicalMessageV2 } from './circle.js'
import { reservedMetricNameReason } from './metric-names.js'
import type { SubjectTag } from './types.js'
import type { VerifyLimits } from './verify.js'
import { field } from '../field.js'

/*
 * How verifyProof reads one veil-sig tag and the message it signs. The
 * aggregator reads each tag it is about to publish the same way, so that it
 * does not publish a contribution the verifier would turn away.
 *
 * Internal: not re-exported from `nostr-veil/proof`.
 */

export const HEX64_RE = /^[0-9a-f]{64}$/
const KEY_IMAGE_RE = /^[0-9a-f]{66}$/

interface SignedMessageV1 {
  circleId: string
  subject: string
  metrics: Record<string, number>
  proofVersion?: undefined
}

export interface SignedMessageV2 {
  circleId: string
  subject: string
  metrics: Record<string, number>
  proofVersion: 'v2'
  kind: number
  subjectTag: SubjectTag
  subjectTagValue: string
}

export type SignedMessage = SignedMessageV1 | SignedMessageV2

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

export function parseSignedMessage(message: string, limits: VerifyLimits): SignedMessage {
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

  const circleId = field(parsed, 'circleId')
  const subject = field(parsed, 'subject')
  const rawMetrics = field(parsed, 'metrics')
  if (typeof circleId !== 'string' || typeof subject !== 'string' || !isRecord(rawMetrics)) {
    throw new Error('signed message has invalid shape')
  }

  const metrics = parseMetrics(rawMetrics, limits)

  if (field(parsed, 'proofVersion') === 'v2') {
    const rawKind = field(parsed, 'kind')
    const rawSubjectTag = field(parsed, 'subjectTag')
    const rawSubjectTagValue = field(parsed, 'subjectTagValue')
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

  if (field(parsed, 'proofVersion') !== undefined) {
    throw new Error('signed message proof version is unsupported')
  }

  if (message !== canonicalMessage(circleId, subject, metrics)) {
    throw new Error('signed message is not canonical')
  }

  return { circleId, subject, metrics }
}

export interface ParsedSignature {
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

export function parseSignatureTag(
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

  const c0 = field(parsed, 'c0')
  const eid = field(parsed, 'electionId')
  const message = field(parsed, 'message')
  const responses = field(parsed, 'responses')
  const domain = field(parsed, 'domain')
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
