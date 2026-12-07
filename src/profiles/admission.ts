import { schnorr } from '@noble/curves/secp256k1.js'
import { field } from '../field.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { matches } from '../nip85/shape.js'
import { isAuthenticBundle } from './authentic.js'
import { stoppedAtField } from './fields.js'
import { hexListKey, readHexList } from './hexlist.js'
import { verifyProductionDeployment } from './production.js'
import { NOW_INVALID, verificationTime, withoutRepeatedTimeError } from './time.js'
import type { EventTemplate } from '../nip85/types.js'
import type { SignedDeploymentBundle } from './bundle.js'
import type { ProductionDeploymentVerification, VerifyProductionDeploymentOptions } from './production.js'

export const ADMISSION_CHALLENGE_TYPE = 'nostr-veil-admission-challenge'
export const ADMISSION_PRESENTATION_TYPE = 'nostr-veil-admission-presentation'

export type AdmissionDecision = 'admit' | 'manual-review' | 'rate-limit' | 'deny' | 'revoke'

export interface AdmissionChallengePayload {
  version: 1
  type: typeof ADMISSION_CHALLENGE_TYPE
  applicantPubkey: string
  audience: string
  expiresAt: number
  issuedAt: number
  nonce: string
}

export interface AdmissionChallenge extends AdmissionChallengePayload {
  id: string
}

export interface CreateAdmissionChallengeOptions {
  applicantPubkey: string
  audience: string
  expiresAt?: number
  issuedAt?: number
  maxAgeSeconds?: number
  nonce?: string
}

export interface AdmissionPresentationPayload {
  version: 1
  type: typeof ADMISSION_PRESENTATION_TYPE
  applicantPubkey: string
  audience: string
  challengeId: string
  createdAt: number
}

export interface AdmissionPresentation extends AdmissionPresentationPayload {
  signature: string
}

export interface CreateAdmissionPresentationOptions {
  createdAt?: number
}

export interface PrepareAdmissionPresentationOptions extends CreateAdmissionPresentationOptions {
  /** The public key of the signer selected by the client. */
  expectedApplicantPubkey: string
  /** The admission audience selected by the client. */
  expectedAudience: string
}

export interface VerifyAdmissionPresentationOptions {
  expectedApplicantPubkey?: string
  expectedAudience?: string
  /** Reference timestamp for freshness checks. Defaults to the current time (fail closed). */
  now?: number
  usedChallengeIds?: Iterable<string>
}

export interface AdmissionPresentationVerification {
  applicantPubkey: string
  audience: string
  challengeId: string
  errors: string[]
  replayed: boolean
  signatureValid: boolean
  valid: boolean
}

export interface VerifyAdmissionRequestOptions extends VerifyProductionDeploymentOptions {
  admitRank?: number
  expectedAudience?: string
  manualReviewRank?: number
  rateLimitRank?: number
  revokedApplicantPubkeys?: Iterable<string>
  usedChallengeIds?: Iterable<string>
}

export interface AdmissionRequestVerification {
  applicantPubkey: string
  decision: AdmissionDecision
  deployment: ProductionDeploymentVerification
  errors: string[]
  presentation: AdmissionPresentationVerification
  /**
   * For a request that passes, the lowest rank among the events
   * `verifyAdmissionRequest` is given, read from the deployment's `metrics`,
   * so in a federation the circle that scores lowest sets the band, or `null`
   * where none of them gives a rank or the policy's `metricPolicies` do not
   * name `rank`. Such a request is decided by this rank's band, the bands
   * checked from `admit` down, and no higher than `manual-review` where any
   * event gives no rank, so the decision can sit below the rank's own band.
   * One with no rank is decided as `manual-review`. Under a profile that
   * lists `rank` first, as every built-in profile with a `rank` does, the
   * profile verifier refuses a request whose events between them carry `rank`
   * from fewer signers than the threshold, so there the cap applies only to a
   * federation whose other events carry enough, and a request with no rank at
   * all is denied; under a profile that lists another metric first, both apply
   * as stated. The events are those the request is given: a deployment
   * requires one from every circle it accepts with the profile's
   * `federation.minCircles` set to their number, or from named circles with
   * the policy's `requiredCircleIds`. For a request that does
   * not pass, the decision is `deny` or `revoke`, and `rank` may be `null` or
   * leave out an event that failed its own checks.
   */
  rank: number | null
  valid: boolean
}

const HEX64_RE = /^[0-9a-f]{64}$/
const HEX128_RE = /^[0-9a-f]{128}$/
const DEFAULT_CHALLENGE_MAX_AGE_SECONDS = 120

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000)
}

function assertHex64(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || !HEX64_RE.test(value)) throw new Error(`${label} must be a 64-character lowercase hex string`)
}

function assertSafeUnix(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative Unix timestamp`)
  }
}

function isSafeUnix(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0
}

function assertPositiveInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive integer`)
  }
}

// What is held is checked to be a string, as the verifier turns away a
// challenge whose audience or nonce is not one
function normaliseAudience(audience: string): string {
  const value: unknown = audience.trim()
  if (typeof value !== 'string') throw new Error('audience must be a string')
  if (value === '') throw new Error('audience must be non-empty')
  if (/\s/.test(value)) throw new Error('audience must not contain whitespace')
  return value
}

function normaliseNonce(nonce: string): string {
  const value: unknown = nonce.trim().toLowerCase()
  if (typeof value !== 'string' || !/^[0-9a-f]{32,}$/.test(value) || value.length % 2 !== 0) {
    throw new Error('nonce must be at least 16 bytes of lowercase hex')
  }
  return value
}

function randomNonceHex(byteLength = 32): string {
  if (!Number.isSafeInteger(byteLength) || byteLength < 16) {
    throw new Error('nonce byte length must be at least 16')
  }
  const crypto = globalThis.crypto
  if (crypto === undefined || typeof crypto.getRandomValues !== 'function') {
    throw new Error('crypto.getRandomValues is required when nonce is not supplied')
  }
  const bytes = new Uint8Array(byteLength)
  crypto.getRandomValues(bytes)
  return bytesToHex(bytes)
}

function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, child: unknown) => {
    // A number that is not finite has no JSON form: JSON.stringify would write
    // it as null, and so would sign `1e999` and `null` as the same value. One
    // could then be put in place of the other in a signed value.
    if (typeof child === 'number' && !Number.isFinite(child)) {
      throw new Error('a signed value cannot hold a number that is not finite')
    }
    if (child !== null && typeof child === 'object' && !Array.isArray(child)) {
      // Built from entries, not by assignment. Assigning to a key named
      // `__proto__` sets a prototype and writes nothing, so that one key would
      // never reach the digest: anything put under it in a signed value would
      // ride along unsigned. JSON.parse makes it an ordinary key, and so
      // does this.
      const source = child as Record<string, unknown>
      return Object.fromEntries(Object.keys(source).sort().map(key => [key, source[key]]))
    }
    return child
  })
}

function digest(type: string, payload: unknown): Uint8Array {
  return sha256(new TextEncoder().encode(`${type}:v1\n${stableStringify(payload)}`))
}

function challengePayload(challenge: AdmissionChallenge): AdmissionChallengePayload {
  return {
    version: challenge.version,
    type: challenge.type,
    applicantPubkey: challenge.applicantPubkey,
    audience: challenge.audience,
    expiresAt: challenge.expiresAt,
    issuedAt: challenge.issuedAt,
    nonce: challenge.nonce,
  }
}

function presentationPayload(presentation: AdmissionPresentation): AdmissionPresentationPayload {
  return {
    version: presentation.version,
    type: presentation.type,
    applicantPubkey: presentation.applicantPubkey,
    audience: presentation.audience,
    challengeId: presentation.challengeId,
    createdAt: presentation.createdAt,
  }
}

function admissionChallengeId(payload: AdmissionChallengePayload): string {
  return bytesToHex(digest(ADMISSION_CHALLENGE_TYPE, payload))
}

function presentationDigest(payload: AdmissionPresentationPayload): Uint8Array {
  return digest(ADMISSION_PRESENTATION_TYPE, payload)
}


/**
 * The ranks the deployment's events give: the lowest of them, or `null` where
 * none gives one, and whether any event gives none. The deployment's `metrics`
 * hold a rank for each event that gives one once as a number, and its profile
 * check holds an entry for each event it was given, so fewer ranks than
 * entries leaves an event without one.
 */
function ranksGiven(result: ProductionDeploymentVerification): { lowest: number | null; missing: boolean } {
  const listed = field(result.deployment.metrics, 'rank') as unknown[] | undefined
  let lowest: number | null = null
  let given = 0
  // Read one at a time: a list can be too long to spread into one call
  for (const rank of listed ?? []) {
    if (typeof rank !== 'number' || !Number.isFinite(rank)) continue
    given += 1
    lowest = lowest === null ? rank : Math.min(lowest, rank)
  }
  return { lowest, missing: given < result.deployment.profileVerification.events.length }
}

/**
 * The decision no higher than `manual-review` where an event gives no rank:
 * the ranks the others give can lower it, and cannot raise it above that
 */
function cappedDecision(decision: AdmissionDecision, rankMissing: boolean): AdmissionDecision {
  return rankMissing && (decision === 'admit' || decision === 'rate-limit') ? 'manual-review' : decision
}

function decisionForRank(rank: number | null, options: VerifyAdmissionRequestOptions): AdmissionDecision {
  const admitRank = field(options, 'admitRank') as number | undefined ?? 90
  const rateLimitRank = field(options, 'rateLimitRank') as number | undefined ?? 75
  const manualReviewRank = field(options, 'manualReviewRank') as number | undefined ?? 0

  if (rank === null) return 'manual-review'
  if (rank >= admitRank) return 'admit'
  if (rank >= rateLimitRank) return 'rate-limit'
  if (rank >= manualReviewRank) return 'manual-review'
  return 'deny'
}

/**
 * Create a relay/community admission challenge.
 *
 * This is deliberately outside the NIP-85 event. The vouch remains a normal
 * kind 30382 assertion with additive `veil-*` proof tags; the challenge only
 * binds a live admission attempt to an applicant and audience.
 */
export function createAdmissionChallenge(options: CreateAdmissionChallengeOptions): AdmissionChallenge {
  const issuedAt = field(options, 'issuedAt') as number | undefined ?? nowSeconds()
  const maxAgeSeconds = field(options, 'maxAgeSeconds') as number | undefined ?? DEFAULT_CHALLENGE_MAX_AGE_SECONDS
  const expiresAt = field(options, 'expiresAt') as number | undefined ?? issuedAt + maxAgeSeconds
  assertSafeUnix(issuedAt, 'issuedAt')
  assertSafeUnix(expiresAt, 'expiresAt')
  if (field(options, 'expiresAt') === undefined) assertPositiveInteger(maxAgeSeconds, 'maxAgeSeconds')
  if (expiresAt <= issuedAt) throw new Error('expiresAt must be greater than issuedAt')

  const payload: AdmissionChallengePayload = {
    version: 1,
    type: ADMISSION_CHALLENGE_TYPE,
    applicantPubkey: (field(options, 'applicantPubkey') as string).toLowerCase(),
    audience: normaliseAudience(field(options, 'audience') as string),
    expiresAt,
    issuedAt,
    nonce: field(options, 'nonce') === undefined ? randomNonceHex() : normaliseNonce(field(options, 'nonce') as string),
  }
  assertHex64(payload.applicantPubkey, 'applicantPubkey')

  return Object.freeze({
    ...payload,
    id: admissionChallengeId(payload),
  })
}

function createPresentationPayload(
  { applicantPubkey, audience, id }: Pick<AdmissionChallenge, 'applicantPubkey' | 'audience' | 'id'>,
  options: CreateAdmissionPresentationOptions,
): AdmissionPresentationPayload {
  const createdAt = field(options, 'createdAt') ?? nowSeconds()
  assertSafeUnix(createdAt, 'createdAt')
  return { version: 1, type: ADMISSION_PRESENTATION_TYPE, applicantPubkey, audience, challengeId: id, createdAt }
}

/**
 * Sign an admission challenge as the applicant.
 *
 * The resulting presentation proves control of the applicant pubkey for this
 * challenge. It does not modify the NIP-85 vouch assertion.
 */
export function createAdmissionPresentation(
  challenge: AdmissionChallenge,
  privateKey: string,
  options: CreateAdmissionPresentationOptions = {},
): AdmissionPresentation {
  assertHex64(privateKey, 'privateKey')
  const applicantPubkey = bytesToHex(schnorr.getPublicKey(hexToBytes(privateKey)))
  if (applicantPubkey !== challenge.applicantPubkey) {
    throw new Error('privateKey does not match challenge applicantPubkey')
  }

  const payload = createPresentationPayload({ applicantPubkey, audience: challenge.audience, id: challenge.id }, options)
  return Object.freeze({
    ...payload,
    signature: bytesToHex(schnorr.sign(presentationDigest(payload), hexToBytes(privateKey))),
  })
}

function checkAdmissionChallenge(challenge: AdmissionChallenge) {
  const errors: string[] = []
  // Undefined when the challenge cannot be serialised at all: a field nested
  // thousands deep overflows the stack, and a number that is not finite has no
  // JSON form. No id matches such a challenge.
  let expectedChallengeId: string | undefined
  try {
    expectedChallengeId = admissionChallengeId(challengePayload(challenge))
  } catch {
    expectedChallengeId = undefined
  }
  const challengeIssuedAtValid = isSafeUnix(challenge.issuedAt)
  const challengeExpiresAtValid = isSafeUnix(challenge.expiresAt)

  if (challenge.version !== 1) errors.push('challenge version must be 1')
  if (challenge.type !== ADMISSION_CHALLENGE_TYPE) {
    errors.push(`challenge type must be ${ADMISSION_CHALLENGE_TYPE}`)
  }
  // A pattern is tested only against a string. Testing it against anything
  // else converts that first, which can throw.
  if (!matches(HEX64_RE, challenge.applicantPubkey)) {
    errors.push('challenge applicantPubkey must be a 64-character lowercase hex string')
  }
  if (typeof challenge.audience !== 'string' || challenge.audience.trim() === '' || /\s/.test(challenge.audience)) {
    errors.push('challenge audience must be non-empty and must not contain whitespace')
  }
  if (typeof challenge.nonce !== 'string' || !/^[0-9a-f]{32,}$/.test(challenge.nonce) || challenge.nonce.length % 2 !== 0) {
    errors.push('challenge nonce must be at least 16 bytes of lowercase hex')
  }
  if (!challengeIssuedAtValid) errors.push('challenge issuedAt must be a non-negative Unix timestamp')
  if (!challengeExpiresAtValid) errors.push('challenge expiresAt must be a non-negative Unix timestamp')
  if (challengeIssuedAtValid && challengeExpiresAtValid && challenge.expiresAt <= challenge.issuedAt) {
    errors.push('challenge expiresAt must be greater than issuedAt')
  }
  if (!matches(HEX64_RE, challenge.id)) errors.push('challenge id must be a 64-character lowercase hex string')
  if (challenge.id !== expectedChallengeId) errors.push('challenge id does not match challenge payload')
  return { errors, challengeIssuedAtValid, challengeExpiresAtValid }
}

/**
 * Prepare a presentation for an application-held BIP-340 key. Use the client's
 * independently selected public key and audience, and its own clock.
 * Sign the 32 bytes encoded by `digest` and add the lowercase hex signature to `payload`.
 */
export function prepareAdmissionPresentation(
  givenChallenge: AdmissionChallenge,
  options: PrepareAdmissionPresentationOptions,
): Readonly<{ payload: Readonly<AdmissionPresentationPayload>; digest: string }> {
  const challenge = { ...challengePayload(givenChallenge), id: givenChallenge.id }
  const { errors } = checkAdmissionChallenge(challenge)
  if (errors.length > 0) throw new Error(errors[0])
  if (challenge.applicantPubkey !== field(options, 'expectedApplicantPubkey')) {
    throw new Error('Admission challenge applicant does not match expected applicant')
  }
  if (challenge.audience !== field(options, 'expectedAudience')) {
    throw new Error('Admission challenge audience does not match expected audience')
  }
  const payload = createPresentationPayload(challenge, options)
  if (payload.createdAt < challenge.issuedAt) throw new Error('presentation createdAt is before challenge issuedAt')
  if (payload.createdAt > challenge.expiresAt) throw new Error('presentation createdAt is after challenge expiry')
  return Object.freeze({ payload: Object.freeze(payload), digest: bytesToHex(presentationDigest(payload)) })
}

export function verifyAdmissionPresentation(
  givenPresentation: AdmissionPresentation,
  givenChallenge: AdmissionChallenge,
  options: VerifyAdmissionPresentationOptions = {},
): AdmissionPresentationVerification {
  // A presentation comes from the applicant and can be anything. One that is
  // not an object reads as one with nothing in it, and so fails every check
  // below. The same goes for a challenge that was read back from storage.
  const presentation = (givenPresentation !== null && typeof givenPresentation === 'object'
    ? givenPresentation
    : {}) as AdmissionPresentation
  const challenge = (givenChallenge !== null && typeof givenChallenge === 'object'
    ? givenChallenge
    : {}) as AdmissionChallenge
  const { errors, challengeIssuedAtValid, challengeExpiresAtValid } = checkAdmissionChallenge(challenge)
  const presentationCreatedAtValid = isSafeUnix(presentation.createdAt)

  if (presentation.version !== 1) errors.push('presentation version must be 1')
  if (presentation.type !== ADMISSION_PRESENTATION_TYPE) {
    errors.push(`presentation type must be ${ADMISSION_PRESENTATION_TYPE}`)
  }
  if (!matches(HEX64_RE, presentation.challengeId)) {
    errors.push('presentation challengeId must be a 64-character lowercase hex string')
  }
  if (presentation.challengeId !== challenge.id) errors.push('presentation challengeId does not match challenge')
  if (presentation.audience !== challenge.audience) errors.push('presentation audience does not match challenge')
  if (presentation.applicantPubkey !== challenge.applicantPubkey) {
    errors.push('presentation applicant does not match challenge')
  }
  if (field(options, 'expectedAudience') !== undefined && challenge.audience !== field(options, 'expectedAudience')) {
    errors.push('admission audience does not match expected audience')
  }
  if (field(options, 'expectedApplicantPubkey') !== undefined && presentation.applicantPubkey !== field(options, 'expectedApplicantPubkey')) {
    errors.push('admission applicant does not match expected applicant')
  }
  if (!presentationCreatedAtValid) errors.push('presentation createdAt must be a non-negative Unix timestamp')
  // Undefined when the caller's now cannot be compared. Then the challenge is
  // not compared against it, and the presentation fails for that instead.
  const now = verificationTime(field(options, 'now'))
  if (now === undefined) errors.push(NOW_INVALID)
  if (now !== undefined && challengeIssuedAtValid && challengeExpiresAtValid) {
    if (challenge.issuedAt > now) errors.push('admission challenge issuedAt is in the future')
    if (now > challenge.expiresAt) errors.push('admission challenge is expired')
  }
  if (presentationCreatedAtValid && challengeIssuedAtValid && presentation.createdAt < challenge.issuedAt) {
    errors.push('presentation createdAt is before challenge issuedAt')
  }
  if (presentationCreatedAtValid && challengeExpiresAtValid && presentation.createdAt > challenge.expiresAt) {
    errors.push('presentation createdAt is after challenge expiry')
  }

  // The operator's list of used challenges, each id read in any case; one it
  // cannot read fails the presentation rather than let a replay through
  const used = readHexList(field(options, 'usedChallengeIds'), 'usedChallengeIds', 'challenge ids', 'challenge id')
  if (used.problem !== undefined) errors.push(used.problem)
  const id = hexListKey(challenge.id)
  const replayed = id !== undefined && used.values.has(id)
  if (replayed) errors.push('admission challenge has already been used')

  const signatureShapeValid = matches(HEX128_RE, presentation.signature)
  const applicantShapeValid = matches(HEX64_RE, presentation.applicantPubkey)
  if (!signatureShapeValid) errors.push('presentation signature must be a 128-character lowercase hex string')
  if (!applicantShapeValid) errors.push('presentation applicantPubkey must be a 64-character lowercase hex string')

  let signatureValid = false
  if (signatureShapeValid && applicantShapeValid) {
    try {
      signatureValid = schnorr.verify(
        hexToBytes(presentation.signature),
        presentationDigest(presentationPayload(presentation)),
        hexToBytes(presentation.applicantPubkey),
      )
    } catch {
      signatureValid = false
    }
    if (!signatureValid) errors.push('presentation signature is invalid')
  }

  return {
    applicantPubkey: presentation.applicantPubkey,
    audience: presentation.audience,
    challengeId: challenge.id,
    errors,
    replayed,
    signatureValid,
    valid: errors.length === 0,
  }
}

export function verifyAdmissionRequest(
  events: EventTemplate | readonly EventTemplate[],
  bundle: SignedDeploymentBundle,
  challenge: AdmissionChallenge,
  presentation: AdmissionPresentation,
  options: VerifyAdmissionRequestOptions = {},
): AdmissionRequestVerification {
  const deployment = verifyProductionDeployment(events, bundle, options)
  // The subject the bundle vouches for is read only from an authentic bundle.
  // The policy of any other was not applied, and vouches for nobody: the
  // request is denied for what the bundle check has already reported. Nor
  // does a policy the verifier stopped at for a field of the wrong type.
  const authentic = isAuthenticBundle(deployment.bundle) && !stoppedAtField(deployment.deployment.issues)
  // Its policy is still JSON: one that is not an object, or whose subject is
  // not a string, vouches for nobody either, and the deployment reports why
  const policy: unknown = authentic ? bundle.policy : undefined
  const subject: unknown = policy !== null && typeof policy === 'object'
    ? field(policy, 'expectedSubject')
    : undefined
  const vouchedFor: string | undefined = typeof subject === 'string' ? subject : undefined
  // The applicant comes from the presentation, which need not be an object
  const applicant = (presentation !== null && typeof presentation === 'object'
    ? presentation.applicantPubkey
    : undefined) as string
  const presentationVerification = verifyAdmissionPresentation(presentation, challenge, {
    expectedApplicantPubkey: vouchedFor,
    expectedAudience: field(options, 'expectedAudience') as string | undefined,
    now: field(options, 'now') as number | undefined,
    usedChallengeIds: field(options, 'usedChallengeIds') as Iterable<string> | undefined,
  })
  // Both parts read the same now, and each reports one it cannot compare
  const errors = withoutRepeatedTimeError([
    ...presentationVerification.errors,
    ...deployment.errors,
  ])

  if (authentic && vouchedFor !== applicant) {
    errors.push('admission vouch subject does not match presentation applicant')
  }

  // The operator's revocation list, each key read in any case. An applicant on
  // it is revoked even where another entry cannot be read, and a list with one
  // it cannot read denies the rest, rather than admit someone it names
  const revocations = readHexList(field(options, 'revokedApplicantPubkeys'), 'revokedApplicantPubkeys', 'pubkeys', 'pubkey')
  const applicantKey = hexListKey(applicant)
  const revoked = applicantKey !== undefined && revocations.values.has(applicantKey)
  if (revoked) errors.push('admission applicant is revoked')
  if (revocations.problem !== undefined) errors.push(revocations.problem)

  const ranks = ranksGiven(deployment)
  const rank = ranks.lowest
  const valid = presentationVerification.valid && deployment.valid && !revoked
    && revocations.problem === undefined && authentic && vouchedFor === applicant
  const decision = revoked
    ? 'revoke'
    : valid
      ? cappedDecision(decisionForRank(rank, options), ranks.missing)
      : 'deny'

  return {
    applicantPubkey: applicant,
    decision,
    deployment,
    errors,
    presentation: presentationVerification,
    rank,
    valid,
  }
}
