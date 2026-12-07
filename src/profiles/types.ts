import type { EventTemplate, ValidationResult } from '../nip85/types.js'
import type {
  AggregateFn,
  AggregateTagValue,
  ContributionBound,
  ContributionBounds,
  FederationVerification,
  ProofVerification,
  ProofVersion,
  SubjectTag,
} from '../proof/types.js'
import type { VerifyLimits } from '../proof/verify.js'
import type { AdmissionChallenge, AdmissionPresentation } from './admission.js'
import type { VerificationIssue } from './issues.js'

export type UseCaseProfileStatus = 'supported' | 'profile-needed'

export type SubjectFormat =
  | 'pubkey'
  | 'event'
  | 'address'
  | 'identifier'
  | 'relay'
  | 'nip05'
  | 'domain'
  | 'git'
  | 'lnurlp'
  | 'maintainer'
  | 'nip96'
  | 'package'
  | 'package-digest'
  | 'service'
  | 'vendor'
  | 'verifier'
  | 'source'
  | 'doi'
  | 'geo'

export interface MetricProfile {
  name: string
  meaning: string
  direction: 'higher-is-better' | 'lower-is-better' | 'count' | 'application-defined'
  /**
   * Bounds every single contribution's value must satisfy. Set this whenever
   * the profile's aggregate is not `median`: under `sum`, `mean`, `min` or
   * `max` one member's value can move the published result.
   *
   * A signature that leaves the metric out still counts towards
   * `distinctSigners` unless the bound sets `required: true`, which fails the
   * proof instead. Without it, the profile verifier holds only the profile's
   * first-listed metric to the signer threshold: at least that many distinct
   * signers must give it. A metric listed after it can rest on fewer values
   * than the threshold, down to one.
   */
  contribution?: ContributionBound
}

export interface FederationProfile {
  /** The number of distinct circles required. Use 1 to combine assertions from one circle. */
  minCircles: number
  requireScope: boolean
  /**
   * The distinct signers each event of the federation must have on its own,
   * with one set aside where the subject is a member of that event's ring.
   * Where any signer of an event gives the profile's first-listed metric, as
   * many must give it, so that no circle's value for it rests on fewer
   * members; an event that gives it from no one publishes no value for it.
   * Each event is held to it apart, so a member of two circles counts in
   * each, and two events from one circle are each held to it. Left out, no
   * event is held to a number of its own, and only the federation's total is
   * checked, as before: that is not the same as 1, which still sets aside a
   * lone signer who may be the subject. A positive integer.
   */
  minSignersPerCircle?: number
}

export interface UseCaseRequiredControl {
  risk: string
  control: string
}

export interface UseCaseProfile {
  id: string
  title: string
  group: string
  status: UseCaseProfileStatus
  kind: number
  subjectTag: SubjectTag
  subjectTagValue?: string
  subjectFormats: SubjectFormat[]
  proofVersion: ProofVersion
  minDistinctSigners: number
  maxAgeSeconds: number
  /**
   * The aggregate function an event must be published with, read from its
   * `veil-agg` tag. The publisher picks that tag and the circle does not sign
   * it, so a profile that leaves this unset accepts the same signatures
   * republished as a `max` or a `min`. Every built-in profile sets it.
   */
  aggregate?: AggregateTagValue
  /**
   * The metrics a member may sign, at least one. The profile verifier
   * refuses an assertion holding a signed metric not listed here, as
   * `metric.unknown`, unless the deployment policy names it in
   * `metricPolicies` (or a bare call in `knownMetrics`). List the primary
   * metric first: the profile verifier requires at least the signer threshold
   * of distinct signers to give the first-listed metric, with one set aside
   * where the subject is a ring member, and across a federation counts each
   * member once. Where the federation sets `minSignersPerCircle`, each
   * circle's event that gives the metric is held to that number as well.
   */
  metrics: MetricProfile[]
  federation?: FederationProfile
  failurePolicy: string[]
  proofClaims?: string[]
  proofLimitations?: string[]
  recommendedActions?: string[]
  requiredControls?: UseCaseRequiredControl[]
}

export interface UseCaseProfileDefinitionValidation extends ValidationResult {
  warnings: string[]
}

export interface VerifyUseCaseProfileOptions {
  acceptedCircleIds?: Iterable<string>
  /** Require this aggregate function in place of the one the profile pins. */
  aggregate?: AggregateTagValue
  aggregateFn?: AggregateFn
  /**
   * Bounds on each contribution, by metric name. An entry here replaces the
   * profile's bound for that metric; metrics not named keep the profile's.
   */
  contributionBounds?: ContributionBounds
  expectedSubject?: string
  expectedSubjectTagValue?: string
  /**
   * Metric names a member may sign beside those the profile lists. A signed
   * metric that is neither is refused as `metric.unknown`.
   * `verifyDeploymentPolicy` passes the names in the policy's
   * `metricPolicies`. A value that is not a list names none, and an entry
   * that is not a string, or a hole, names nothing. It is the caller's own
   * option, read as given like the verifier's other options: a getter or a
   * proxy that throws while it is read makes the verifier throw.
   */
  knownMetrics?: readonly string[]
  /**
   * Limits on what the verifier reads, over the defaults in
   * `DEFAULT_VERIFY_LIMITS`, as `verifyProof` takes them. An event with more
   * tags than `maxTagCount`, a tag name longer than any proof tag or signed
   * metric can have, or a subject longer than `maxSubjectLength` is turned
   * away as `event.limit_exceeded` before any check reads its tags. A limit
   * that is not a non-negative number is reported as
   * `verification.limits_invalid`, and no event is checked.
   */
  limits?: Partial<VerifyLimits>
  /**
   * Freshness window in seconds, in place of the profile's. 0 switches the
   * window off. A value that is not a non-negative integer is an error: read
   * as it stands, a word or a negative number would switch the window off too.
   */
  maxAgeSeconds?: number
  /**
   * How far ahead of `now` an assertion's `created_at` may be, in seconds,
   * before it is rejected. It is the upper end of the freshness window, so
   * setting it while `maxAgeSeconds` is 0 is an error. Only the signer sets
   * `created_at`, and an event dated ahead stays inside the window until that
   * date plus the window. Default: `DEFAULT_MAX_FUTURE_SECONDS`.
   */
  maxFutureSeconds?: number
  /**
   * Distinct signers required, in place of the profile's. As many must give
   * the profile's first-listed metric. A value that is not a positive integer
   * is an error: read as it stands, a word or 0 would let a single signer
   * through.
   */
  minDistinctSigners?: number
  now?: number
  /**
   * Circles that must each present an event: one whose ring names the circle.
   * Each circle named here that no event's ring names is reported as
   * `federation.circle_missing`. Name only circles the deployment accepts, as
   * an event from any other is turned away. `verifyDeploymentPolicy` passes
   * the policy's `requiredCircleIds`. Read once, as given.
   */
  requiredCircleIds?: Iterable<string>
  requireKnownCircle?: boolean
}

export interface VerifiedProfileEvent {
  event: EventTemplate
  circleId: string | null
  proof: ProofVerification
  subject: string | null
  syntax: ValidationResult
}

export interface UseCaseProfileVerification {
  valid: boolean
  errors: string[]
  issues?: VerificationIssue[]
  events: VerifiedProfileEvent[]
  federation?: FederationVerification
  profile: UseCaseProfile
}

export interface AnonymousAdmissionOptions {
  /** Exact audience shared by the gate and its clients. */
  audience: string
  /** The approved roster of distinct enrolment keys for the whole period. */
  members: readonly string[]
  startsAt: number
  /** Exclusive end of the period and its session grants, in Unix seconds. */
  endsAt: number
}

export interface AnonymousAdmissionProof {
  readonly keyImage: string
  readonly c0: string
  readonly responses: readonly string[]
}

export interface AnonymousAdmissionRequest {
  challenge: AdmissionChallenge
  presentation: AdmissionPresentation
  proof: AnonymousAdmissionProof
}

export interface AnonymousAdmissionGrant {
  readonly gateId: string
  readonly periodId: string
  readonly sessionPubkey: string
  readonly keyImage: string
  readonly admittedAt: number
  readonly expiresAt: number
}

export type AnonymousAdmissionStoreResult = 'admitted' | 'challenge-unavailable' | 'already-admitted' | 'revoked'

/**
 * In one transaction, check that the challenge was issued for this gate and
 * is still unused and unexpired by the store's clock. Check bans and enforce
 * uniqueness of both the key image and session key within the period. Consume
 * the challenge and store the grant together. A revoked grant still occupies
 * its slot until the period expires.
 */
export type CommitAnonymousAdmission = (
  challenge: Readonly<AdmissionChallenge>,
  grant: AnonymousAdmissionGrant,
) => AnonymousAdmissionStoreResult | Promise<AnonymousAdmissionStoreResult>

export type AnonymousAdmissionDecision = { admitted: true; grant: AnonymousAdmissionGrant } | {
  admitted: false
  reason: Exclude<AnonymousAdmissionStoreResult, 'admitted'> | 'invalid-challenge' | 'invalid-session-proof'
    | 'invalid-membership-proof' | 'store-unavailable'
}

export interface AnonymousAdmissionGate {
  readonly id: string
  readonly periodId: string
  readonly audience: string
  readonly startsAt: number
  readonly endsAt: number
  /** Store the issued challenge before returning it to the client. */
  createChallenge(sessionPubkey: string, now?: number): AdmissionChallenge
  /** Construct locally from the trusted roster and the client's own keys. */
  createRequest(challenge: AdmissionChallenge, sessionPrivateKey: string, memberPrivateKey: string, now?: number): AnonymousAdmissionRequest
  admit(request: AnonymousAdmissionRequest, commit: CommitAnonymousAdmission, now?: number): Promise<AnonymousAdmissionDecision>
}

export interface AnonymousAdmissionGateWithPresentation extends AnonymousAdmissionGate {
  /** Construct locally from the trusted roster, the device-signed presentation and the enrolment key. */
  createRequestFromPresentation(
    challenge: AdmissionChallenge,
    presentation: AdmissionPresentation,
    memberPrivateKey: string,
    now?: number,
  ): AnonymousAdmissionRequest
}
