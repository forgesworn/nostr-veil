import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { field, optionalField } from '../field.js'
import { verifySignedEvent } from '../signing.js'
import { isProblem, plainCopy, plainRules } from './plain-data.js'
import { createDeploymentPolicy, verifyDeploymentPolicy } from './policy.js'
import { ANONYMOUS_CREDENTIAL_ATTESTATION_COSIGNING_PROFILE } from './profiles.js'
import { nowSeconds } from './time.js'
import type { EventTemplate } from '../nip85/types.js'
import type { SignedEvent } from '../signing.js'

const CREDENTIAL_KIND = 31000
const HTTP_AUTH_KIND = 27235
const AUTH_LIFETIME = 60
const CHALLENGE_LIFETIME = 120
const STATUS_LIFETIME = 30
const HEX64 = /^[0-9a-f]{64}$/u
const PRESENTATION_DATA = plainRules({ root: 'presentation', nullPrototype: true })

/** A verifier-issued record. Store this before giving the holder its challenge. */
export interface CredentialPresentationChallenge {
  credentialId: string
  audience: string
  nonce: string
  issuedAt: number
  expiresAt: number
}

export interface CredentialPresentationRequest {
  credential: SignedEvent
  endorsement: SignedEvent
  /** The decoded NIP-98 event from the Authorization header. */
  authorization: SignedEvent
  /** Exact UTF-8 text received as the POST body. */
  body: string
}

export interface CredentialStatusObservation {
  /** The issuer's current event for the exact kind, pubkey and d tag. */
  event: SignedEvent
  /** Time the verifier's trusted source confirmed the current record. */
  checkedAt: number
}

/** Take this configuration and state from the verifier, outside the holder request. */
export interface VerifyCredentialPresentationOptions {
  audience: string
  issuerPubkey: string
  credentialSchema: string
  acceptedCircleIds: readonly string[]
  acceptedPublishers: readonly string[]
  challenge?: CredentialPresentationChallenge
  status?: CredentialStatusObservation
  now?: number
  /** Atomically consume the matching issued challenge before the exclusive deadline. */
  consumeChallenge: (challenge: Readonly<CredentialPresentationChallenge>, acceptBefore: number) => boolean | Promise<boolean>
}

export type CredentialPresentationVerification = {
  valid: true
  credentialId: string
  holderPubkey: string
  credentialSchema: string
} | {
  valid: false
  reason: 'challenge-invalid' | 'credential-invalid' | 'holder-proof-invalid' | 'credential-status-unavailable'
    | 'credential-revoked' | 'credential-replaced' | 'endorsement-invalid' | 'challenge-used' | 'challenge-store-unavailable'
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isHex64(value: unknown): value is string {
  return typeof value === 'string' && value.length === 64 && HEX64.test(value)
}

function isHttpsAudience(value: unknown): value is string {
  if (typeof value !== 'string' || !value.startsWith('https://') || /[#\s]/u.test(value)) return false
  try {
    const url = new URL(value)
    return url.href === value && url.username === '' && url.password === ''
  } catch {
    return false
  }
}

function validChallenge(challenge: CredentialPresentationChallenge | undefined, now: number): challenge is CredentialPresentationChallenge {
  return challenge != null && isTimestamp(now) && isHex64(challenge.credentialId) && isHex64(challenge.nonce)
    && isHttpsAudience(challenge.audience) && isTimestamp(challenge.issuedAt) && isTimestamp(challenge.expiresAt)
    && challenge.issuedAt <= now && now < challenge.expiresAt
    && challenge.expiresAt - challenge.issuedAt <= CHALLENGE_LIFETIME
}

function requestBody(challenge: CredentialPresentationChallenge): string {
  return JSON.stringify({ credentialId: challenge.credentialId, nonce: challenge.nonce })
}

function payloadHash(body: string): string {
  return bytesToHex(sha256(new TextEncoder().encode(body)))
}

/** Build the private POST body and unsigned NIP-98 event for the holder to sign. */
export function buildCredentialPresentationRequest(
  challenge: CredentialPresentationChallenge,
  now = nowSeconds(),
): { body: string; authorization: EventTemplate } {
  const issued = plainRecord<CredentialPresentationChallenge>(challenge)
  if (!validChallenge(issued, now)) throw new Error('Credential presentation challenge is invalid or expired')
  const body = requestBody(issued)
  return {
    body,
    authorization: {
      kind: HTTP_AUTH_KIND,
      content: '',
      created_at: now,
      tags: [['u', issued.audience], ['method', 'POST'], ['payload', payloadHash(body)]],
    },
  }
}

/** Take a snapshot before checking signatures and reading the fields they bind. */
function plainRecord<T>(input: unknown): T | undefined {
  try {
    const result = plainCopy(input, 'presentation', new Set(), 0, PRESENTATION_DATA)
    if (!isProblem(result) && result.copy !== null && typeof result.copy === 'object' && !Array.isArray(result.copy)) {
      return result.copy as unknown as T
    }
  } catch {
    // A malformed request cannot supply a signed record.
  }
  return undefined
}

function authenticEvent(event: SignedEvent | undefined, kind: number): event is SignedEvent {
  return event != null && event.kind === kind && isTimestamp(event.created_at)
    && Array.isArray(event.tags) && event.tags.every(tag => Array.isArray(tag) && tag.every(value => typeof value === 'string'))
    && verifySignedEvent(event)
}

/** Undefined is absent, null is ambiguous or malformed. */
function tagValue(event: SignedEvent, name: string): string | undefined | null {
  const tags = event.tags.filter(tag => tag[0] === name)
  if (tags.length === 0) return undefined
  return tags.length === 1 && tags[0][1] !== undefined ? tags[0][1] : null
}

function tagTimestamp(event: SignedEvent, name: string): number | undefined {
  const value = tagValue(event, name)
  if (value === undefined) return undefined
  const timestamp = Number(value)
  return isTimestamp(timestamp) && String(timestamp) === value ? timestamp : Number.NaN
}

/** Verify a direct-claim NIP-VA credential and its anonymous endorsement, then spend the challenge. */
export async function verifyCredentialPresentation(
  input: CredentialPresentationRequest,
  options: VerifyCredentialPresentationOptions,
): Promise<CredentialPresentationVerification> {
  const now = optionalField(options, 'now') ?? nowSeconds()
  const challenge = plainRecord<CredentialPresentationChallenge>(optionalField(options, 'challenge'))
  if (!validChallenge(challenge, now) || challenge.audience !== field(options, 'audience')) {
    return { valid: false, reason: 'challenge-invalid' }
  }

  const request = plainRecord<CredentialPresentationRequest>(input)
  const credential = request?.credential
  if (!authenticEvent(credential, CREDENTIAL_KIND) || credential.id !== challenge.credentialId
    || credential.pubkey !== field(options, 'issuerPubkey') || credential.created_at > now
    || tagValue(credential, 'type') !== 'credential' || tagValue(credential, 'status') !== undefined
    || credential.tags.some(tag => (tag[0] === 'e' || tag[0] === 'a') && tag[3] === 'assertion')) {
    return { valid: false, reason: 'credential-invalid' }
  }
  const holderPubkey = tagValue(credential, 'p')
  const address = tagValue(credential, 'd')
  const schema = tagValue(credential, 'schema')
  const expiration = tagTimestamp(credential, 'expiration')
  const validFrom = tagTimestamp(credential, 'valid_from')
  const validTo = tagTimestamp(credential, 'valid_to')
  if (!isHex64(holderPubkey) || typeof address !== 'string' || !address.startsWith('credential:') || address.length <= 'credential:'.length
    || typeof schema !== 'string' || schema.trim() === '' || schema !== field(options, 'credentialSchema')
    || !isTimestamp(expiration) || expiration <= now || (validFrom !== undefined && (!isTimestamp(validFrom) || validFrom > now))
    || (validTo !== undefined && (!isTimestamp(validTo) || validTo <= now))) {
    return { valid: false, reason: 'credential-invalid' }
  }

  const authorization = request?.authorization
  const body = requestBody(challenge)
  if (request?.body !== body || !authenticEvent(authorization, HTTP_AUTH_KIND) || authorization.pubkey !== holderPubkey
    || authorization.content !== '' || authorization.created_at < challenge.issuedAt || authorization.created_at > now
    || now - authorization.created_at >= AUTH_LIFETIME || tagValue(authorization, 'u') !== challenge.audience
    || tagValue(authorization, 'method') !== 'POST' || tagValue(authorization, 'payload') !== payloadHash(body)) {
    return { valid: false, reason: 'holder-proof-invalid' }
  }

  const status = plainRecord<CredentialStatusObservation>(field(options, 'status'))
  const current = status?.event
  if (status === undefined || !isTimestamp(status.checkedAt) || status.checkedAt < challenge.issuedAt
    || status.checkedAt > now || now - status.checkedAt >= STATUS_LIFETIME || !authenticEvent(current, CREDENTIAL_KIND)
    || current.created_at > status.checkedAt || current.pubkey !== credential.pubkey
    || tagValue(current, 'type') !== 'credential' || tagValue(current, 'd') !== address) {
    return { valid: false, reason: 'credential-status-unavailable' }
  }
  if (tagValue(current, 'status') === 'revoked') return { valid: false, reason: 'credential-revoked' }
  if (current.id !== credential.id) return { valid: false, reason: 'credential-replaced' }

  const endorsement = request?.endorsement
  const acceptedPublishers = field(options, 'acceptedPublishers')
  if (endorsement == null || !isTimestamp(endorsement.created_at)
    || !Array.isArray(acceptedPublishers) || acceptedPublishers.length === 0) {
    return { valid: false, reason: 'endorsement-invalid' }
  }
  const profile = ANONYMOUS_CREDENTIAL_ATTESTATION_COSIGNING_PROFILE
  try {
    const confirmation = { min: 100, max: 100, required: true, integer: true }
    const policy = createDeploymentPolicy(profile, {
      expectedSubject: credential.id,
      acceptedCircleIds: field(options, 'acceptedCircleIds'),
      acceptedPublishers: [...acceptedPublishers],
      metricPolicies: { rank: confirmation },
      contributionBounds: { rank: confirmation },
      maxFutureSeconds: 0,
      now,
    })
    if (!verifyDeploymentPolicy(endorsement, policy, { now }).valid) return { valid: false, reason: 'endorsement-invalid' }
  } catch {
    return { valid: false, reason: 'endorsement-invalid' }
  }

  const endorsementExpiration = tagTimestamp(endorsement, 'expiration')
  if (endorsementExpiration !== undefined && (!isTimestamp(endorsementExpiration) || endorsementExpiration <= now)) {
    return { valid: false, reason: 'endorsement-invalid' }
  }
  const acceptBefore = Math.min(challenge.expiresAt, expiration, validTo ?? expiration,
    authorization.created_at + AUTH_LIFETIME, status.checkedAt + STATUS_LIFETIME,
    endorsementExpiration ?? Infinity, endorsement.created_at + profile.maxAgeSeconds + 1)
  try {
    const consumeChallenge = field(options, 'consumeChallenge')
    if (typeof consumeChallenge !== 'function') return { valid: false, reason: 'challenge-store-unavailable' }
    if (await consumeChallenge.call(options, Object.freeze(challenge), acceptBefore) !== true) {
      return { valid: false, reason: 'challenge-used' }
    }
  } catch {
    return { valid: false, reason: 'challenge-store-unavailable' }
  }
  return { valid: true, credentialId: credential.id, holderPubkey, credentialSchema: schema }
}
