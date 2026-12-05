import { syntaxErrorKinds } from '../nip85/error-kinds.js'
import { field } from '../field.js'
import { validateAssertionStrict } from '../nip85/validators.js'
import { readableEvent, shown } from '../nip85/shape.js'
import { isAggregateTagValue } from '../proof/aggregate.js'
import { contributionBoundsProblem } from '../proof/bounds.js'
import { isCollection } from '../proof/collection.js'
import { computeCircleId } from '../proof/circle.js'
import { proofErrorKinds } from '../proof/error-kinds.js'
import { verifyFederation } from '../proof/federate.js'
import { eventLimitExcess, limitExcessText, limitsProblem, resolveLimits } from '../proof/limits.js'
import { DEFAULT_VERIFY_LIMITS, readAcceptedCircleIds, verifyProof } from '../proof/verify.js'
import { circleNotAccepted } from '../proof/turned-away.js'
import { parseSignatureTag, parseSignedMessage } from '../proof/veil-sig.js'
import { isUnixSecondsTagValue } from '../nip85/tags.js'
import { boundsAsRead } from './bounds-read.js'
import { subjectMatchesAnyFormat } from './canonical.js'
import { CodedErrors } from './coded.js'
import { profileFieldProblems } from './fields.js'
import { NOW_INVALID, verificationTime } from './time.js'
import type { EventTemplate } from '../nip85/types.js'
import type { ProofErrorKind } from '../proof/error-kinds.js'
import type { ResolvedLimits } from '../proof/limits.js'
import type { ContributionBound, ContributionBounds, ProofVerification } from '../proof/types.js'
import type { VerificationIssueCode } from './issues.js'
import type {
  UseCaseProfile,
  UseCaseProfileVerification,
  VerifiedProfileEvent,
  VerifyUseCaseProfileOptions,
} from './types.js'

/**
 * How far ahead of the verifier's clock an assertion may be dated, in seconds,
 * when the caller sets no `maxFutureSeconds`. Enough for ordinary clock drift,
 * and short beside the 300-second window the built-in profiles use.
 */
export const DEFAULT_MAX_FUTURE_SECONDS = 60

/**
 * The signer threshold: the caller's option, or else the profile's.
 * `signers < threshold` is false for a word or an object, and nothing is below
 * zero, so a malformed value read as it stands would let a single signer
 * through. It is reported instead, and undefined comes back so that no count
 * is compared against it. The rule is the one `createDeploymentPolicy` and the
 * profile definition apply: a positive integer. Only an absent option is
 * unset, and the profile is checked too, because the one inside a bundle
 * arrives as JSON.
 */
function minDistinctSignersFrom(
  profile: UseCaseProfile,
  options: VerifyUseCaseProfileOptions,
  found: CodedErrors,
): number | undefined {
  const value: unknown = field(options, 'minDistinctSigners') === undefined
    ? field(profile, 'minDistinctSigners')
    : field(options, 'minDistinctSigners')
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    found.add('policy.min_distinct_signers_invalid', 'minDistinctSigners must be a positive integer')
    return undefined
  }
  return value
}

/**
 * The freshness window in seconds: the caller's option, or else the profile's.
 * `maxAgeSeconds > 0` is false for a word, an object or a negative number, so
 * a malformed value read as it stands would switch the window off, and the
 * future bound inside it, without a word. It is reported instead, and
 * undefined comes back so that no date is compared against it. Only an absent
 * option is unset: null is what NaN becomes in JSON. The profile is checked
 * too, because the one inside a bundle arrives as JSON.
 */
function maxAgeSecondsFrom(
  profile: UseCaseProfile,
  options: VerifyUseCaseProfileOptions,
  found: CodedErrors,
): number | undefined {
  const value: unknown = field(options, 'maxAgeSeconds') === undefined ? field(profile, 'maxAgeSeconds') : field(options, 'maxAgeSeconds')
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    found.add('policy.max_age_seconds_invalid', 'maxAgeSeconds must be a non-negative integer')
    return undefined
  }
  return value
}

/**
 * The allowance for a `created_at` ahead of `now`. A value that is not a
 * non-negative integer is an error: compared as it stands, a string or NaN
 * would make the test false and take the bound away. It is reported once for
 * the run and undefined comes back, so that no date is compared against it and
 * no event is called future-dated for a fault in the policy. That includes
 * null, which is what NaN becomes in JSON; only an absent value is unset.
 *
 * The allowance is the upper end of the freshness window. With the window off
 * no date is checked, so a value set beside it would be read and then dropped.
 * That is an error too. A malformed window has already been reported and is
 * not reported again here.
 */
function maxFutureSecondsFrom(
  options: VerifyUseCaseProfileOptions,
  maxAgeSeconds: number | undefined,
  found: CodedErrors,
): number | undefined {
  const value: unknown = field(options, 'maxFutureSeconds')
  if (value === undefined) return DEFAULT_MAX_FUTURE_SECONDS
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    found.add('policy.max_future_seconds_invalid', 'maxFutureSeconds must be a non-negative integer')
    return undefined
  }
  if (maxAgeSeconds === 0) {
    found.add(
      'policy.max_future_seconds_invalid',
      'maxFutureSeconds is set while maxAgeSeconds turns the freshness window off',
    )
  }
  return value
}

function tagValues(event: EventTemplate, name: string): string[] {
  return event.tags
    .filter(tag => tag[0] === name)
    .map(tag => tag[1])
    .filter((value): value is string => typeof value === 'string')
}

function singletonTagValue(event: EventTemplate, name: string, found: CodedErrors, prefix: string): string | null {
  const values = tagValues(event, name)
  // A tag the event must carry once is a fault of its shape
  if (values.length === 0) {
    found.add('nip85.syntax_invalid', `${prefix} missing ${name} tag`, prefix)
    return null
  }
  if (values.length > 1) {
    found.add('nip85.syntax_invalid', `${prefix} duplicate ${name} tag`, prefix)
    return null
  }
  return values[0]
}

const HEX64 = /^[0-9a-f]{64}$/u

/** The circle an event's ring names, with the ring's size, or null where it names none */
function namedCircle(given: EventTemplate, event: EventTemplate): { id: string, size: number } | null {
  const rings = event.tags.filter(tag => tag[0] === 'veil-ring')
  if (rings.length === 0) return null
  // A ring names a circle only as one tag of two or more member keys in sorted
  // order, which the proof verifier requires too. The circle id joins the
  // members with ':', so a ring of 'A:B' would name the circle of A and B. A
  // second ring tag counts whether it can be read or not, as the proof
  // verifier sees the event as given. Its tags are a list here, as the event
  // read from it has a ring. A ring larger than the proof verifier allows
  // still names its circle, which a deployment may accept, and the proof
  // check fails it. The proof verifier says what is wrong with any other ring.
  const ringTags = (given.tags as unknown[]).filter(tag => Array.isArray(tag) && tag[0] === 'veil-ring').length
  const ring = rings[0].slice(1)
  const named = ringTags === 1 && ring.length >= 2 && ring.every((member, index) =>
    typeof member === 'string' && HEX64.test(member) && (index === 0 || member > ring[index - 1]))
  return named ? { id: computeCircleId(ring), size: ring.length } : null
}

/**
 * The code for one error of a proof. The proof verifier says which of its
 * errors break a requirement the caller set, the aggregate or the bounds on a
 * contribution; every other is a proof that is not sound. Nothing is read
 * from the error's words, which quote the event.
 */
function proofCode(kind: ProofErrorKind | undefined): VerificationIssueCode {
  if (kind === 'aggregate-mismatch') return 'proof.aggregate_mismatch'
  if (kind === 'contribution-out-of-bounds') return 'proof.contribution_out_of_bounds'
  return 'proof.invalid'
}

function acceptedCircleSet(options: VerifyUseCaseProfileOptions): Set<string> | undefined {
  return field(options, 'acceptedCircleIds') === undefined
    ? undefined
    : new Set(field(options, 'acceptedCircleIds'))
}

/**
 * The circles a proof must come from to have its signatures checked, handed
 * to the proof verifier and the federation check for the proofs the profile
 * check does pass to them. The circle check turns away every circle outside
 * the accepted set, unless the caller accepts any circle. Only an entry that
 * can name a circle is handed down: no other matches one, and the proof
 * verifier would fail every proof for it.
 */
function proofCircleSet(
  acceptedCircles: Set<string> | undefined,
  options: VerifyUseCaseProfileOptions,
): Set<string> | undefined {
  const ids = acceptedCircles !== undefined && acceptedCircles.size > 0
    ? [...acceptedCircles].filter(id => typeof id === 'string' && HEX64.test(id))
    : field(options, 'requireKnownCircle') === false ? undefined : []
  if (ids === undefined) return undefined
  // Read as the proof verifier reads a list, once, so that no event's check
  // reads it again
  return readAcceptedCircleIds(ids).ids ?? new Set(ids)
}

/** The proof settings of a run, read once */
interface ProofSettings {
  requireAggregate: VerifyUseCaseProfileOptions['aggregate'] | UseCaseProfile['aggregate']
  contributionBounds: ContributionBounds | undefined
  sound: boolean
}

/** Whether this proof was turned away for its circle, by the profile check or the proof verifier, before any signature was read. */
function turnedAwayForCircle(proof: ProofVerification): boolean {
  return !proof.valid
    && proof.errors.some((_error, position) => proofErrorKinds.of(proof.errors, position) === 'circle-not-accepted')
}

/**
 * The per-contribution bounds to enforce: each metric's bound from the
 * profile, with any bound the caller supplies for a metric taking its place.
 * Left unvalidated here; `verifyProof` checks the shape and fails closed.
 */
function contributionBoundsFor(
  profile: UseCaseProfile,
  options: VerifyUseCaseProfileOptions,
): ContributionBounds | undefined {
  // No prototype, so a metric named like an Object.prototype member cannot be read from it
  const bounds = Object.create(null) as Record<string, ContributionBound>
  for (const metric of field(profile, 'metrics')) {
    if (field(metric, 'contribution') !== undefined) bounds[field(metric, 'name')] = field(metric, 'contribution')!
  }
  const supplied: unknown = field(options, 'contributionBounds')
  if (supplied !== undefined) {
    // A malformed value is passed through whole so verifyProof reports it
    if (typeof supplied !== 'object' || supplied === null || Array.isArray(supplied) || isCollection(supplied)) {
      return supplied as ContributionBounds
    }
    Object.assign(bounds, supplied)
  }
  return Object.keys(bounds).length === 0 ? undefined : bounds
}

/** One signature of a proof that verified: its key image, and the metrics its member signed */
interface SignedContribution {
  keyImage: string
  metrics: Readonly<Record<string, number>>
}

/** An event as the profile checks read it, with the signatures of a proof that verified */
interface CheckedEvent {
  verified: VerifiedProfileEvent
  /** Empty where the proof did not verify */
  signed: readonly SignedContribution[]
}

/**
 * The signatures of a proof that verified, each with the metrics its member
 * signed, read from its signed message as `verifyProof` reads it and under the
 * same limits. The metric tags are the publisher's, and are not read. The
 * proof verified, so every signature tag reads here as it read there.
 */
function signedContributions(event: EventTemplate, limits: ResolvedLimits): SignedContribution[] {
  const ring = event.tags.find(tag => tag[0] === 'veil-ring')?.slice(1) ?? []
  const signed: SignedContribution[] = []
  const unread: string[] = []
  event.tags.filter(tag => tag[0] === 'veil-sig').forEach((tag, index) => {
    const parsed = parseSignatureTag(tag, ring, index, limits, unread)
    if (parsed === null) return
    try {
      signed.push({ keyImage: parsed.keyImage, metrics: parseSignedMessage(parsed.fullSig.message, limits).metrics })
    } catch {
      // Not reached: verifyProof read this message under the same limits
    }
  })
  return signed
}

/**
 * The name of the profile's first-listed metric, which the signer threshold
 * holds as it holds the signatures, or undefined where it lists none. The
 * profile's fields have been checked, so each metric is an object with a name.
 */
function firstListedMetric(profile: UseCaseProfile): string | undefined {
  const metrics = field(profile, 'metrics')
  return metrics.length === 0 ? undefined : field(metrics[0], 'name')
}

/**
 * The metric names a member may sign: those the profile lists, and those the
 * caller names in `knownMetrics`, as the deployment policy names its
 * `metricPolicies`. A `knownMetrics` that is not a list names none, so that
 * more is refused, not less. It is the caller's own option, read as given.
 */
function knownMetricNames(profile: UseCaseProfile, options: VerifyUseCaseProfileOptions): ReadonlySet<string> {
  const known = new Set(field(profile, 'metrics').map(metric => field(metric, 'name')))
  const named: unknown = field(options, 'knownMetrics')
  if (Array.isArray(named)) {
    for (let index = 0; index < named.length; index++) {
      // Only the list's own entries: a hole names nothing, and is not read
      // through the prototypes, where a field added there would answer for it
      if (!Object.hasOwn(named, index)) continue
      const name: unknown = named[index]
      if (typeof name === 'string') known.add(name)
    }
  }
  return known
}

function verifyEvent(
  profile: UseCaseProfile,
  given: EventTemplate,
  index: number,
  options: VerifyUseCaseProfileOptions,
  acceptedCircles: Set<string> | undefined,
  proofCircles: Set<string> | undefined,
  proofSettings: () => ProofSettings,
  minDistinctSigners: number | undefined,
  minSignersPerCircle: number | undefined,
  now: number | undefined,
  maxAgeSeconds: number | undefined,
  maxFutureSeconds: number | undefined,
  limits: ResolvedLimits,
  knownMetrics: ReadonlySet<string>,
  found: CodedErrors,
): CheckedEvent {
  const prefix = `event[${index}]`
  // Every error of this event opens with its place and is filed under it
  const raise = (code: VerificationIssueCode, text: string): void => found.add(code, `${prefix} ${text}`, prefix)
  const syntax = validateAssertionStrict(given)
  if (!syntax.valid) {
    // The validator says which of its errors is a metric value that is not a
    // number. Every other is a syntax failure, whatever it quotes from the tags.
    syntax.errors.forEach((error, position) => {
      const kind = syntaxErrorKinds.of(syntax.errors, position)
      raise(kind === 'metric-not-finite' ? 'metric.invalid_value' : 'nip85.syntax_invalid', `syntax: ${error}`)
    })
  }
  // An event from a relay can be anything. The reads below see only the tags
  // that can be read: on the event as given they would throw where they
  // should turn it away. The syntax check does not read every tag, so the
  // production report fails the profile, circle, proof and metric controls
  // for an event too malformed to read. The proof verifier is still handed
  // the event as given.
  const event = readableEvent(given)

  if (event.kind !== field(profile, 'kind')) {
    raise('profile.kind_mismatch', `kind ${shown(event.kind)} does not match profile kind ${field(profile, 'kind')}`)
  }

  const subject = singletonTagValue(event, 'd', found, prefix)
  if (subject !== null && !subjectMatchesAnyFormat(subject, field(profile, 'subjectFormats'))) {
    raise('profile.subject_format_invalid', `subject does not match profile formats: ${field(profile, 'subjectFormats').join(', ')}`)
  }
  if (field(options, 'expectedSubject') !== undefined && subject !== field(options, 'expectedSubject')) {
    raise('profile.subject_mismatch', 'subject does not match expected subject')
  }

  const subjectTagValue = singletonTagValue(event, field(profile, 'subjectTag'), found, prefix)
  const expectedSubjectTagValue = field(options, 'expectedSubjectTagValue')
    ?? field(profile, 'subjectTagValue')
    ?? subject
  if (expectedSubjectTagValue !== null && subjectTagValue !== expectedSubjectTagValue) {
    raise('profile.subject_hint_mismatch', `${field(profile, 'subjectTag')} tag does not match expected subject hint`)
  }

  // Whether the circle check turns the event away: its ring names no circle
  // the policy accepts, or the policy accepts none. It is decided once, here,
  // and the circle check below reports it. An event whose ring names a circle
  // so turned away has nothing of its proof read, its tags included, so what
  // they hold cannot change what is reported of it
  const circle = namedCircle(given, event)
  const circleRejected = acceptedCircles === undefined || acceptedCircles.size === 0
    ? field(options, 'requireKnownCircle') !== false
    : circle === null || !acceptedCircles.has(circle.id)
  // A fault in the proof settings, which come from the policy, is reported
  // for every event, as the proof verifier reports it before it reads any of
  // the event
  const settings = proofSettings()
  const proof = circleRejected && circle !== null && settings.sound
    ? circleNotAccepted(circle.size)
    : verifyProof(given, {
      aggregateFn: field(options, 'aggregateFn'),
      ...(field(options, 'limits') === undefined ? {} : { limits: field(options, 'limits') }),
      requireProofVersion: field(profile, 'proofVersion'),
      ...(settings.requireAggregate === undefined ? {} : { requireAggregate: settings.requireAggregate }),
      ...(settings.contributionBounds === undefined ? {} : { contributionBounds: settings.contributionBounds }),
      ...(proofCircles === undefined ? {} : { acceptedCircleIds: proofCircles }),
    })
  // A proof turned away for its circle is reported as one that did not
  // verify, as it did not, and is not counted against the threshold: nothing
  // of it was read
  const circleTurnedAway = turnedAwayForCircle(proof)
  if (!proof.valid) {
    proof.errors.forEach((error, position) => {
      raise(proofCode(proofErrorKinds.of(proof.errors, position)), `proof: ${error}`)
    })
  }

  // Undefined when the threshold is malformed, which is reported once for the
  // run. A ring signature hides which member signed, so where the subject is
  // a ring member one signature of a proof that verifies may be the subject's
  // own, and it is set aside. A proof that fails already is counted as before.
  const setAside = proof.valid && proof.subjectInRing
  if (
    field(profile, 'federation') === undefined
    && !circleTurnedAway
    && minDistinctSigners !== undefined
    && (setAside ? proof.independentSigners : proof.distinctSigners) < minDistinctSigners
  ) {
    raise('proof.threshold_not_met', setAside
      ? `has fewer than ${minDistinctSigners} distinct signers once one is set aside, as the subject is a ring member and may have signed`
      : `has fewer than ${minDistinctSigners} distinct signers`)
  }

  // The profile's first-listed metric is held to the same threshold: a
  // signature that leaves it out counts towards distinctSigners and gives it
  // no value. Read only from a proof that verified, from what its members
  // signed, with the same signature set aside, and only where the signers
  // meet the threshold, as a proof below it has been reported above. A
  // federation is counted across its circles below.
  const signed = proof.valid ? signedContributions(event, limits) : []
  const primary = firstListedMetric(profile)
  if (
    field(profile, 'federation') === undefined
    && proof.valid
    && minDistinctSigners !== undefined
    && primary !== undefined
    && (setAside ? proof.independentSigners : proof.distinctSigners) >= minDistinctSigners
  ) {
    const giving = signed.filter(item => Object.hasOwn(item.metrics, primary)).length
    if ((setAside ? Math.max(0, giving - 1) : giving) < minDistinctSigners) {
      raise('proof.threshold_not_met', setAside
        ? `has fewer than ${minDistinctSigners} distinct signers giving "${primary}" once one is set aside, as the subject is a ring member and may have signed`
        : `has fewer than ${minDistinctSigners} distinct signers giving "${primary}"`)
    }
  }

  // In a federation whose profile sets a number for each circle, each event
  // whose proof verified is held to it on its own: its distinct signers, with
  // one set aside where the subject is a member of this event's ring, and,
  // where any of them gives the first-listed metric, those who give it, so
  // that no circle's value for it rests on fewer members. An event that gives
  // it from no one publishes no value for it, and the federation's count of
  // those who give it, below, still holds. Counted within the event, so a
  // member of two circles counts in each.
  if (field(profile, 'federation') !== undefined && minSignersPerCircle !== undefined && proof.valid) {
    const signers = setAside ? proof.independentSigners : proof.distinctSigners
    if (signers < minSignersPerCircle) {
      raise('proof.threshold_not_met', setAside
        ? `has fewer than ${minSignersPerCircle} distinct signers once one is set aside, as the subject is a ring member and may have signed, the least each circle must have`
        : `has fewer than ${minSignersPerCircle} distinct signers, the least each circle must have`)
    } else if (primary !== undefined) {
      const giving = signed.filter(item => Object.hasOwn(item.metrics, primary)).length
      if (giving > 0 && (setAside ? Math.max(0, giving - 1) : giving) < minSignersPerCircle) {
        raise('proof.threshold_not_met', setAside
          ? `has fewer than ${minSignersPerCircle} distinct signers giving "${primary}" once one is set aside, as the subject is a ring member and may have signed, the least each circle must have`
          : `has fewer than ${minSignersPerCircle} distinct signers giving "${primary}", the least each circle must have`)
      }
    }
  }

  // A metric a member signed must be one the profile lists, or one the
  // caller names, as the deployment policy names those in its metricPolicies.
  // Read from what the members of a proof that verified signed, each name
  // once. The proof verified, so each is published as a tag of its name.
  for (const name of new Set(signed.flatMap(item => Object.keys(item.metrics)))) {
    if (!knownMetrics.has(name)) {
      found.add(
        'metric.unknown',
        `${prefix} metric "${name}" is not allowed: a member signed it, the profile does not list it, and the policy's metricPolicies (knownMetrics for a bare call) does not name it`,
        `${prefix}.tags.${name}`,
      )
    }
  }

  // The window and the allowance are undefined when malformed, and now is
  // undefined when it cannot be compared. Each is reported once for the run,
  // and nothing is compared against any of them.
  if (maxAgeSeconds !== undefined && maxAgeSeconds > 0) {
    const createdAt: unknown = field(event, 'created_at')
    if (createdAt === undefined) {
      raise('assertion.created_at_missing', 'missing created_at for freshness check')
    } else if (typeof createdAt !== 'number' || !Number.isSafeInteger(createdAt)) {
      // Compared as it stands, a word or NaN is neither older than the window
      // nor ahead of it, so the assertion would pass both ends and never go
      // stale, and an object or a deeply nested list would be converted first,
      // which can throw. An event that arrives as JSON can carry anything here.
      raise('assertion.created_at_invalid', 'assertion created_at is not a Unix timestamp')
    } else if (now !== undefined && createdAt < now - maxAgeSeconds) {
      raise('assertion.stale', 'assertion is outside the accepted freshness window')
    } else if (now !== undefined && maxFutureSeconds !== undefined && createdAt - maxFutureSeconds > now) {
      // Only the signer sets created_at, and an event dated ahead stays inside
      // the window until that date plus the window. Without this bound the
      // publisher chooses how long an assertion counts as fresh.
      raise('assertion.created_at_future', 'assertion created_at is in the future')
    }
  }

  // NIP-40: the publisher declared the assertion dead from this time. Many
  // relays and caches still serve expired events, so check it here too.
  const expiration = event.tags.find(tag => tag[0] === 'expiration')?.[1]
  if (now !== undefined && expiration !== undefined && isUnixSecondsTagValue(expiration)
    && Number(expiration) <= now) {
    raise('assertion.expired', `assertion has expired (NIP-40 expiration ${expiration})`)
  }

  // No ring, no proof
  if (!event.tags.some(tag => tag[0] === 'veil-ring')) raise('proof.invalid', 'missing veil-ring tag')
  if (circleRejected) {
    // An event with no ring names no circle, so it is from none the policy
    // accepts. Left unchecked, the circle control would read it as passed.
    if (acceptedCircles === undefined || acceptedCircles.size === 0) {
      raise('circle.accepted_missing', 'no accepted circle IDs were supplied')
    } else {
      raise('circle.unaccepted', 'circle is not accepted by deployment policy')
    }
  }

  return {
    verified: {
      circleId: circle?.id ?? null,
      event: given,
      proof,
      subject,
      syntax,
    },
    signed,
  }
}

/**
 * An event no check read. Its proof verifier stops at the same limit, before
 * it reads a tag, and its syntax was not checked.
 */
function unreadEvent(given: EventTemplate, options: VerifyUseCaseProfileOptions, reason: string): VerifiedProfileEvent {
  return {
    circleId: null,
    event: given,
    proof: verifyProof(given, field(options, 'limits') === undefined ? undefined : { limits: field(options, 'limits') }),
    subject: null,
    syntax: { valid: false, errors: [reason] },
  }
}

function normaliseEvents(events: EventTemplate | readonly EventTemplate[]): EventTemplate[] {
  if (Array.isArray(events)) return [...events]
  return [events as EventTemplate]
}

export function verifyUseCaseProfile(
  events: EventTemplate | readonly EventTemplate[],
  profile: UseCaseProfile,
  options: VerifyUseCaseProfileOptions = {},
): UseCaseProfileVerification {
  // A profile can arrive inside a policy read from JSON. One with a field of
  // the wrong type is reported and nothing else is checked: read as it stood,
  // the field would make this throw or switch its check off.
  const fieldProblems = profileFieldProblems(profile)
  if (fieldProblems.length > 0) {
    const stopped = new CodedErrors()
    for (const problem of fieldProblems) stopped.add('profile.field_invalid', problem.message, problem.path)
    if (verificationTime(field(options, 'now')) === undefined) stopped.add('verification.now_invalid', NOW_INVALID)
    return { valid: false, errors: stopped.errors, issues: stopped.issues, events: [], federation: undefined, profile }
  }

  const eventList = normaliseEvents(events)
  const found = new CodedErrors()
  const acceptedCircles = acceptedCircleSet(options)
  const proofCircles = proofCircleSet(acceptedCircles, options)
  // The aggregate and the bounds on a contribution that the profile and the
  // caller set, as the proof checks use them: read once, on the first event
  // checked, so the turn-away and every event's proof check see the same
  // values. A bound's fields are read only until the checks find a fault, and
  // under a malformed aggregate no bound's fields are read. The proof verifier
  // reports any it cannot apply.
  let settings: ProofSettings | undefined
  const proofSettings = (): ProofSettings => {
    if (settings === undefined) {
      const requireAggregate = field(options, 'aggregate') ?? field(profile, 'aggregate')
      const aggregate: unknown = requireAggregate
      const aggregateSound = aggregate === undefined || isAggregateTagValue(aggregate)
      const merged = contributionBoundsFor(profile, options)
      // Under a malformed aggregate the checks stop there: the bounds are
      // merged, but no bound's fields are read
      const contributionBounds = aggregateSound ? boundsAsRead(merged) : merged
      settings = {
        requireAggregate,
        contributionBounds,
        sound: aggregateSound
          && (contributionBounds === undefined || contributionBoundsProblem(contributionBounds) === undefined),
      }
    }
    return settings
  }
  // Each event's tag count, tag names and subject are held to the limits
  // before any check reads its tags. An event over one is turned away whole.
  // A limit that is not one fails the run, and no event is checked at all.
  const limits = resolveLimits(DEFAULT_VERIFY_LIMITS, field(options, 'limits'))
  const limitsError = limitsProblem(limits)
  if (limitsError !== undefined) found.add('verification.limits_invalid', limitsError)
  const excesses = eventList.map(event => (limitsError === undefined ? eventLimitExcess(event, limits) : undefined))
  const unread = (index: number): boolean => limitsError !== undefined || excesses[index] !== undefined

  if (eventList.length === 0) {
    found.add('profile.event_count_invalid', 'profile verification requires at least one event')
  }

  if (field(profile, 'federation') === undefined && eventList.length !== 1) {
    found.add('profile.event_count_invalid', 'profile expects exactly one assertion event')
  }
  if (field(profile, 'federation') !== undefined) {
    if (eventList.length < field(field(profile, 'federation')!, 'minCircles')) {
      found.add('federation.invalid', `profile federation requires at least ${field(field(profile, 'federation')!, 'minCircles')} circles`)
    }
    if (field(field(profile, 'federation')!, 'requireScope')) {
      for (let i = 0; i < eventList.length; i++) {
        if (unread(i)) continue
        if (tagValues(readableEvent(eventList[i]), 'veil-scope').length !== 1) {
          found.add('federation.invalid', `event[${i}] federation profile requires exactly one veil-scope tag`, `event[${i}]`)
        }
      }
    }
  }

  // Undefined when the caller's now cannot be compared. Then no date is
  // compared against it, here or for NIP-40 expiry, and the run fails for that.
  const now = verificationTime(field(options, 'now'))
  if (now === undefined) found.add('verification.now_invalid', NOW_INVALID)
  const minDistinctSigners = minDistinctSignersFrom(profile, options, found)
  const minSignersPerCircle = perCircleSignersFrom(profile, found)
  const maxAgeSeconds = maxAgeSecondsFrom(profile, options, found)
  const maxFutureSeconds = maxFutureSecondsFrom(options, maxAgeSeconds, found)
  const knownMetrics = knownMetricNames(profile, options)
  const checkedEvents = eventList.map((event, index): CheckedEvent => {
    if (limitsError !== undefined) return { verified: unreadEvent(event, options, limitsError), signed: [] }
    const excess = excesses[index]
    if (excess !== undefined) {
      const place = `event[${index}]`
      found.add('event.limit_exceeded', `${place} ${limitExcessText(excess)}`, place)
      return { verified: unreadEvent(event, options, `Event ${limitExcessText(excess)}`), signed: [] }
    }
    return verifyEvent(
      profile,
      event,
      index,
      options,
      acceptedCircles,
      proofCircles,
      proofSettings,
      minDistinctSigners,
      minSignersPerCircle,
      now,
      maxAgeSeconds,
      maxFutureSeconds,
      limits,
      knownMetrics,
      found,
    )
  })
  const verifiedEvents = checkedEvents.map(item => item.verified)

  // The federation check verifies each proof again, under the same limits and
  // from the same circles. Under a limit that is not one there is nothing it
  // may read.
  const federation = field(profile, 'federation') === undefined || limitsError !== undefined
    ? undefined
    : verifyFederation(eventList, {
      aggregateFn: field(options, 'aggregateFn'),
      ...(field(options, 'limits') === undefined ? {} : { limits: field(options, 'limits') }),
      ...(proofCircles === undefined ? {} : { acceptedCircleIds: proofCircles }),
    })
  if (federation !== undefined && field(profile, 'federation') !== undefined) {
    if (!federation.valid) {
      // Whatever the federation check says, and it quotes the events, it is a federation failure
      for (const error of federation.errors) found.add('federation.invalid', `federation: ${error}`)
    }
    // A federation is held to its number of distinct rings, not its number
    // of events. Fewer events than that are reported above.
    if (
      federation.valid
      && eventList.length >= field(field(profile, 'federation')!, 'minCircles')
      && federation.circleCount < field(field(profile, 'federation')!, 'minCircles')
    ) {
      found.add('federation.invalid', `profile federation requires at least ${field(field(profile, 'federation')!, 'minCircles')} circles`)
    }
    // As for one proof: in a federation that verifies, a subject in any ring
    // may hold one of the signatures, and it is set aside. That is a
    // federation every check of which passed: its own, each event's proof as
    // the profile pins it, which the federation check does not, and the count
    // of circles, which is never more than the count of events. One that
    // fails already is counted as before.
    const verified = federation.valid
      && verifiedEvents.every(item => item.proof.valid)
      && federation.circleCount >= field(field(profile, 'federation')!, 'minCircles')
    const setAside = verified && federation.subjectInRing
    // As for one proof, an event turned away for its circle was not read, and
    // the circle check says why. The rest of its federation is not counted
    // against the threshold in its place.
    const circleTurnedAway = verifiedEvents.some(item => turnedAwayForCircle(item.proof))
    if (!circleTurnedAway && minDistinctSigners !== undefined
      && (setAside ? federation.independentSigners : federation.distinctSigners) < minDistinctSigners) {
      found.add('federation.threshold_not_met', setAside
        ? `federation has fewer than ${minDistinctSigners} distinct signers once one is set aside, as the subject is a ring member and may have signed`
        : `federation has fewer than ${minDistinctSigners} distinct signers`)
    }
    // The first-listed metric across the federation, counted by key image as
    // distinctSigners is, so a member of two circles who gives it in either
    // counts once. Only for a federation every check of which passed, and
    // whose signers meet the threshold. One that passed turned no event away
    // for its circle, as every event's proof verified.
    const primary = firstListedMetric(profile)
    if (
      verified
      && minDistinctSigners !== undefined
      && primary !== undefined
      && (setAside ? federation.independentSigners : federation.distinctSigners) >= minDistinctSigners
    ) {
      const giving = new Set(checkedEvents
        .flatMap(item => item.signed)
        .filter(item => Object.hasOwn(item.metrics, primary))
        .map(item => item.keyImage))
      if ((setAside ? Math.max(0, giving.size - 1) : giving.size) < minDistinctSigners) {
        found.add('federation.threshold_not_met', setAside
          ? `federation has fewer than ${minDistinctSigners} distinct signers giving "${primary}" once one is set aside, as the subject is a ring member and may have signed`
          : `federation has fewer than ${minDistinctSigners} distinct signers giving "${primary}"`)
      }
    }
  }

  // Each circle the caller requires must present an event: one whose ring
  // names it. An event that names it and fails is reported for what it fails.
  // Under a limit that is not one no event was read, and nothing is said of
  // the circles.
  if (limitsError === undefined) {
    const required = requiredCircles(options)
    const named = new Set(verifiedEvents.map(item => item.circleId).filter((id): id is string => id !== null))
    const reported = new Set<unknown>()
    required.forEach((id, index) => {
      if (reported.has(id) || (typeof id === 'string' && named.has(id))) return
      reported.add(id)
      found.add('federation.circle_missing', `federation has no event from required circle ${shown(id)}`, `requiredCircleIds[${index}]`)
    })
  }

  return {
    valid: found.length === 0,
    errors: found.errors,
    issues: found.issues,
    events: verifiedEvents,
    federation,
    profile,
  }
}

/**
 * The number each event of a federation must reach on its own, or undefined
 * where the profile sets none. The profile's fields have been checked, and
 * this read is checked again, so that a value read once more cannot pass the
 * check and then be another: one that is not a positive integer is reported
 * as the field check reports it, and no event is held to it.
 */
function perCircleSignersFrom(profile: UseCaseProfile, found: CodedErrors): number | undefined {
  const federation: unknown = field(profile, 'federation')
  if (federation === null || typeof federation !== 'object') return undefined
  const value: unknown = field(federation, 'minSignersPerCircle')
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    found.add('profile.field_invalid', 'profile.federation.minSignersPerCircle must be a positive integer', 'profile.federation.minSignersPerCircle')
    return undefined
  }
  return value
}

/**
 * The circles that must each present an event, read once, as given. Of a list,
 * each of its own entries: a gap names no circle, and is not read through the
 * prototypes. Any other iterable is read through, and a string, or anything
 * else, is one entry. Left out, none.
 */
function requiredCircles(options: VerifyUseCaseProfileOptions): unknown[] {
  const given: unknown = field(options, 'requiredCircleIds')
  if (given === undefined) return []
  if (Array.isArray(given)) {
    return Array.from({ length: given.length }, (_, index) => (Object.hasOwn(given, index) ? given[index] as unknown : undefined))
  }
  if (given !== null && typeof given === 'object' && typeof (given as { [Symbol.iterator]?: unknown })[Symbol.iterator] === 'function') {
    return [...(given as Iterable<unknown>)]
  }
  return [given]
}
