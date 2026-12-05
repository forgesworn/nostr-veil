import { verifySignedEvent } from '../signing.js'
import { field } from '../field.js'
import { isReadableTag, isWellFormedTag } from '../nip85/shape.js'
import { readBounds } from './bounds-read.js'
import { isProblem, plainCopy, plainRules } from './plain-data.js'
import { isCollection } from '../proof/collection.js'
import { CodedErrors, issuesOf } from './coded.js'
import { deploymentFieldIssues } from './fields.js'
import { resolveCircleManifests } from './manifest.js'
import { NOW_INVALID, verificationTime, withoutRepeatedTimeIssue } from './time.js'
import { verifyUseCaseProfile } from './verify.js'
import { PUBLISHER_TAGS } from '../nip85/tags.js'
import { isAggregateTagValue } from '../proof/aggregate.js'
import { contributionBoundsProblem } from '../proof/bounds.js'
import { eventLimitExcess, limitsProblem, resolveLimits } from '../proof/limits.js'
import { DEFAULT_VERIFY_LIMITS } from '../proof/verify.js'
import type { EventTemplate } from '../nip85/types.js'
import type { AggregateFn, AggregateTagValue, ContributionBounds } from '../proof/types.js'
import type { VerifyLimits } from '../proof/verify.js'
import type { SignedEvent } from '../signing.js'
import type { VerificationIssue, VerificationIssueCode } from './issues.js'
import type { CircleManifest } from './manifest.js'
import type { UseCaseProfile, UseCaseProfileVerification } from './types.js'

const META_TAGS = new Set(['d', 'p', 'e', 'a', 'k'])

export type DeploymentDecision = 'accept' | 'reject'

export interface DeploymentMetricPolicy {
  /** Require the metric tag to be present on every checked assertion event. */
  required?: boolean
  /** Inclusive lower bound for the published metric value. */
  min?: number
  /** Inclusive upper bound for the published metric value. */
  max?: number
  /** Require an integer value. Useful for count-like metrics. */
  integer?: boolean
}

export type CompanionEvidenceStatus = 'pass' | 'fail'

export interface CompanionEvidenceRequirement {
  /** Stable evidence check id, for example `npm-provenance` or `nip05-resolution`. */
  id: string
  /** Optional human label for reports and signed deployment bundles. */
  label?: string
  /** Require the evidence subject to match this canonical subject. */
  expectedSubject?: string
  /** Require checkedAt to be inside this freshness window. Zero disables freshness. */
  maxAgeSeconds?: number
  /** Defaults to true. Optional checks are recorded but do not fail when absent. */
  required?: boolean
}

export interface CompanionEvidence {
  checkedAt?: number
  id: string
  status: CompanionEvidenceStatus
  subject?: string
  summary?: string
}

export interface CompanionEvidenceVerification {
  evidence: readonly CompanionEvidence[]
  errors: string[]
  missingIds: readonly string[]
  requirements: readonly CompanionEvidenceRequirement[]
  valid: boolean
}

export interface CreateDeploymentPolicyOptions {
  acceptedCircleIds?: readonly string[]
  /**
   * Accept assertion events only from these publisher keys: the pubkeys that
   * sign the outer Nostr event, as 64-character lowercase hex. Naming them
   * turns `requireNostrSignature` on, because an unsigned event has no
   * publisher.
   *
   * A proof's ring signatures are public and carry no time. Without this list
   * anyone can republish a favourable subset of them, or an old proof under a
   * new `created_at`, with their own key. The list stops a third party doing
   * that. It does not stop a named publisher leaving signatures out, or a
   * relay serving that publisher's earlier event.
   *
   * Not the same as `trustedPublishers`, which names who may sign a
   * deployment bundle.
   */
  acceptedPublishers?: readonly string[]
  /**
   * Require this aggregate function in place of the one the profile pins. Use
   * it when the deployment publishes with `mean`, say, under a built-in profile
   * that pins `median`. Set `contributionBounds` as well for anything but
   * `median`.
   */
  aggregate?: AggregateTagValue
  allowSupersededCircleIds?: boolean
  circleManifests?: readonly CircleManifest[]
  companionEvidence?: readonly CompanionEvidenceRequirement[]
  /**
   * Bounds on each contribution, by metric name. An entry replaces the
   * profile's bound for that metric. `metricPolicies` bound the published
   * aggregate; these bound what one member may sign.
   */
  contributionBounds?: ContributionBounds
  expectedSubject: string
  expectedSubjectTagValue?: string
  id?: string
  maxAgeSeconds?: number
  /**
   * How far ahead of the verifier's clock an assertion's `created_at` may be,
   * in seconds, before it is rejected. Only the signer sets `created_at`, and
   * an event dated ahead stays inside the freshness window until that date
   * plus the window. Zero allows no skew. It is the upper end of the freshness
   * window, so setting it while `maxAgeSeconds` is 0 throws. Default:
   * `DEFAULT_MAX_FUTURE_SECONDS`.
   */
  maxFutureSeconds?: number
  /**
   * Bounds on the published aggregate, by metric name. A metric named here
   * may be signed even where the profile does not list it: the profile
   * verifier refuses an assertion holding any other signed metric the profile
   * does not list. A name outside NIP-85's list for the kind still fails the
   * syntax check. Naming a metric in `contributionBounds` bounds it without
   * admitting it.
   */
  metricPolicies?: Readonly<Record<string, DeploymentMetricPolicy>>
  minDistinctSigners?: number
  /**
   * Reference timestamp for manifest freshness checks. Defaults to the
   * current time (fail closed); pass an explicit value for tests or
   * historical verification.
   */
  now?: number
  /**
   * Refuse every published metric that `metricPolicies` does not name, the
   * profile's own included, so name each metric the deployment accepts there.
   * Default `false`. A signed metric the profile does not list is refused
   * whether or not this is set, unless `metricPolicies` names it.
   */
  rejectUnknownMetrics?: boolean
  /**
   * Circles that must each present an assertion, for a profile with a
   * federation: a list of circle ids, each one the policy accepts. An
   * assertion set that holds none from a circle named here is rejected as
   * `federation.circle_missing`. Left out, the federation is checked over the
   * assertions it is given, held to the profile's `minCircles`.
   *
   * Naming it requires `acceptedPublishers`, so that only the named
   * publishers' assertions count. Taken as plain data, as `metricPolicies`
   * is: a proxy over a plain list is read through its descriptors, and a
   * `Map`, a `Set`, a class instance, a list from another realm, a list with
   * a gap or an entry given through a getter is refused. A bundle signed from
   * a policy that names it is written as version 2, which verifiers before
   * this field refuse.
   */
  requiredCircleIds?: readonly string[]
  requireNostrSignature?: boolean
}

export interface UseCaseDeploymentPolicy {
  acceptedCircleIds: readonly string[]
  /** Present only when the deployment names the keys that may publish its assertions. */
  acceptedPublishers?: readonly string[]
  /** Present only when the deployment overrides the aggregate the profile pins. */
  aggregate?: AggregateTagValue
  allowSupersededCircleIds: boolean
  circleManifests: readonly CircleManifest[]
  companionEvidence?: readonly CompanionEvidenceRequirement[]
  /** Present only when the deployment sets its own per-contribution bounds. */
  contributionBounds?: ContributionBounds
  expectedSubject: string
  expectedSubjectTagValue?: string
  id: string
  maxAgeSeconds: number
  /** Present only when the deployment sets its own allowance for a `created_at` ahead of the verifier's clock. */
  maxFutureSeconds?: number
  metricPolicies: Readonly<Record<string, DeploymentMetricPolicy>>
  minDistinctSigners: number
  profile: UseCaseProfile
  rejectUnknownMetrics: boolean
  /** Present only when the deployment names circles that must each present an assertion. */
  requiredCircleIds?: readonly string[]
  requireNostrSignature: boolean
}

export interface VerifyDeploymentPolicyOptions {
  aggregateFn?: AggregateFn
  companionEvidence?: readonly CompanionEvidence[]
  /**
   * Limits on what the verifier reads, as the profile verifier takes them. An
   * event over one is turned away whole, and none of its metrics is read.
   */
  limits?: Partial<VerifyLimits>
  now?: number
}

export interface DeploymentPolicyVerification {
  companionEvidence: CompanionEvidenceVerification
  decision: DeploymentDecision
  errors: string[]
  issues?: VerificationIssue[]
  /**
   * The values of the metrics the policy bounds: for each, its value in each
   * event that gives it once as a finite number, in the order of the events.
   * An event that gives a metric more than once, or with no number, adds no
   * value. A metric no event gives a value for has no entry. Nor has one
   * whose bound is malformed: it is not checked.
   */
  metrics: Record<string, number[]>
  nostrSignatures: {
    checked: boolean
    valid: boolean
  }
  policy: UseCaseDeploymentPolicy
  /**
   * `checked` is true when the policy names its accepted publishers. `valid`
   * is then true only if every event carries a sound Nostr signature from one
   * of them.
   */
  publishers: {
    checked: boolean
    valid: boolean
  }
  profileVerification: UseCaseProfileVerification
  revokedCircleIds: string[]
  supersededCircleIds: string[]
  valid: boolean
}

function normaliseEvents(events: EventTemplate | readonly EventTemplate[]): EventTemplate[] {
  return Array.isArray(events) ? [...events] : [events as EventTemplate]
}

/**
 * Problems with the bounds of one metric policy. Used when a policy is created
 * and again when one is verified, because a policy inside a signed bundle
 * arrives as JSON and nothing has checked its shape. `value < min` is false
 * for a word, an object or null, so a malformed bound compared as it stands
 * would let any value through the gate it was written for.
 */
function metricPolicyProblems(name: string, policy: DeploymentMetricPolicy): string[] {
  const problems: string[] = []
  const min: unknown = field(policy, 'min')
  const max: unknown = field(policy, 'max')
  const minFinite = typeof min === 'number' && Number.isFinite(min)
  const maxFinite = typeof max === 'number' && Number.isFinite(max)
  if (min !== undefined && !minFinite) problems.push(`metricPolicies.${name}.min must be a finite number`)
  if (max !== undefined && !maxFinite) problems.push(`metricPolicies.${name}.max must be a finite number`)
  if (minFinite && maxFinite && (min as number) > (max as number)) {
    problems.push(`metricPolicies.${name}.min must be <= max`)
  }
  return problems
}

function assertMetricPolicy(name: string, policy: DeploymentMetricPolicy): void {
  const problems = metricPolicyProblems(name, policy)
  if (problems.length > 0) throw new Error(problems[0])
}

/**
 * A map of bounds as the builder takes one: an object keyed by metric name,
 * and plain data, as the bundle signer takes a policy. Every field of it and
 * of its entries is read once, into the copy returned, which is all that is
 * read after. Numbers are taken as given, and an entry that is undefined is
 * kept, for the checks of each bound to name.
 */
function plainMap(value: unknown, label: string): { copy: Record<string, unknown>, order: string[] } {
  if (typeof value !== 'object' || value === null || Array.isArray(value) || isCollection(value)) {
    throw new Error(`${label} must be an object keyed by metric name`)
  }
  // The names in the order given, which the copy, an ordinary object, cannot
  // keep for names that look like indices
  const order: string[] = []
  const read = plainCopy(value, label, new Set(), 0, plainRules({ root: label, anyNumber: true, keepUndefinedFields: true, nullPrototype: true, order }))
  if (isProblem(read)) throw new Error(`${label} must be plain data: ${read.problem}`)
  return { copy: read.copy as Record<string, unknown>, order }
}

function cloneMetricPolicies(
  policies: Readonly<Record<string, DeploymentMetricPolicy>> | undefined,
): Readonly<Record<string, DeploymentMetricPolicy>> {
  // Left out, or null, as no metric policies, as before
  const given: unknown = policies
  const map = given === undefined || given === null ? undefined : plainMap(given, 'metricPolicies')
  const entries = map === undefined ? [] : map.order.map(name => [name, map.copy[name]] as const)
  const cloned: Array<[string, DeploymentMetricPolicy]> = []

  for (const [name, policy] of entries) {
    if (name.trim() === '') throw new Error('metric policy name must be non-empty')
    // A null entry or flag is read as unset and not stored: the verifier
    // rejects a null in a policy read from JSON
    if (policy === null) continue
    if (typeof policy !== 'object' || Array.isArray(policy)) {
      throw new Error(`metricPolicies.${name} must be an object with min, max, integer or required`)
    }
    cloned.push([name, metricPolicyAsRead(name, policy as DeploymentMetricPolicy)])
  }

  // Built from entries, not by assignment, so a metric policy named __proto__
  // is kept as a key
  return Object.freeze(Object.fromEntries(cloned))
}

/**
 * A metric policy as the checks read it from the builder's plain copy, each
 * field once, so that the policy keeps the one that was checked. Its bounds
 * are checked first, and its flags are taken once they pass. Only its four
 * fields are kept, and none that is null or unset.
 */
function metricPolicyAsRead(name: string, policy: DeploymentMetricPolicy): DeploymentMetricPolicy {
  const bounds: DeploymentMetricPolicy = { min: field(policy, 'min'), max: field(policy, 'max') }
  assertMetricPolicy(name, bounds)
  const read = { required: field(policy, 'required'), min: bounds.min, max: bounds.max, integer: field(policy, 'integer') }
  return Object.freeze(Object.fromEntries(Object.entries(read).filter(([, value]) => value !== undefined && value !== null)))
}

function checkedAggregate(aggregate: AggregateTagValue | undefined): AggregateTagValue | undefined {
  if (aggregate !== undefined && !isAggregateTagValue(aggregate)) {
    throw new Error('aggregate must be one of median, mean, sum, min, max or custom')
  }
  return aggregate
}

function cloneContributionBounds(bounds: ContributionBounds | undefined): ContributionBounds | undefined {
  if (bounds === undefined) return undefined
  // Each bound is read once, from the plain copy, as the profile verifier
  // reads it, so the policy keeps the bound that was checked
  const map = plainMap(bounds, 'contributionBounds')
  const { bounds: read, stop } = readBounds(map.copy as ContributionBounds, map.order)
  // A fault is named from the bound where the checks stopped, in the order the
  // bounds were given, so that no bound after it is checked
  const problem = contributionBoundsProblem(stop === undefined ? read : { [stop]: (read as Record<string, unknown>)[stop] })
  if (problem !== undefined) throw new Error(problem)

  // Handed back as ordinary objects. Built from entries, not by assignment, so
  // a bound named __proto__ is kept as a key
  return Object.freeze(Object.fromEntries(
    Object.entries(read as ContributionBounds).map(([name, bound]) => [name, Object.freeze({ ...bound })]),
  ))
}

function assertEvidenceRequirement(requirement: CompanionEvidenceRequirement, index: number): CompanionEvidenceRequirement {
  const given: unknown = field(requirement, 'id')
  const id = typeof given === 'string' ? given.trim() : ''
  if (id === '') throw new Error(`companionEvidence[${index}].id must be non-empty`)
  // Read once, so the window stored is the one checked
  const window: unknown = field(requirement, 'maxAgeSeconds')
  assertNonNegativeInteger((window ?? 0) as number, `companionEvidence[${index}].maxAgeSeconds`)
  // A null label or subject is read as unset, as a null window is below
  const label = field(requirement, 'label') ?? undefined
  const expectedSubject = field(requirement, 'expectedSubject') ?? undefined
  if (expectedSubject !== undefined && expectedSubject.trim() === '') {
    throw new Error(`companionEvidence[${index}].expectedSubject must be non-empty`)
  }
  if (label !== undefined && label.trim() === '') {
    throw new Error(`companionEvidence[${index}].label must be non-empty`)
  }

  // The check above reads a null window as none, and so does this: a null is
  // not stored, because the verifier rejects one in a policy read from JSON.
  return Object.freeze({
    id,
    ...(label === undefined ? {} : { label }),
    ...(expectedSubject === undefined ? {} : { expectedSubject }),
    ...(window === undefined || window === null ? {} : { maxAgeSeconds: window as number }),
    required: field(requirement, 'required') ?? true,
  })
}

function cloneCompanionEvidenceRequirements(
  requirements: readonly CompanionEvidenceRequirement[] | undefined,
): readonly CompanionEvidenceRequirement[] {
  const cloned: CompanionEvidenceRequirement[] = []
  const seen = new Set<string>()

  for (const [index, requirement] of (requirements ?? []).entries()) {
    // A null entry is read as unset, as a null option is
    if (requirement === null || requirement === undefined) continue
    const checked = assertEvidenceRequirement(requirement, index)
    if (seen.has(checked.id)) throw new Error(`companionEvidence[${index}].id is duplicated`)
    seen.add(checked.id)
    cloned.push(checked)
  }

  return Object.freeze(cloned)
}

const HEX64_PATTERN = /^[0-9a-f]{64}$/u

function assertHex64(value: string, label: string): void {
  if (!/^[0-9a-f]{64}$/.test(value)) {
    throw new Error(`${label} must be a 64-character lowercase hex string`)
  }
}

/**
 * Problems with a list of accepted publisher keys. Used when a policy is
 * created and again when one is verified, because a policy inside a signed
 * bundle arrives as JSON and nothing has checked its shape.
 */
function acceptedPublisherProblems(publishers: unknown): Array<{ message: string; path?: string }> {
  if (!Array.isArray(publishers) || publishers.length === 0) {
    return [{ message: 'acceptedPublishers must be a list of at least one publisher key' }]
  }

  const problems: Array<{ message: string; path?: string }> = []
  // By index: forEach would skip the holes of a sparse list
  for (let index = 0; index < publishers.length; index++) {
    const publisher: unknown = publishers[index]
    if (typeof publisher !== 'string' || !/^[0-9a-f]{64}$/.test(publisher)) {
      const path = `acceptedPublishers[${index}]`
      problems.push({ message: `${path} must be a 64-character lowercase hex string`, path })
    }
  }
  return problems
}

function checkedAcceptedPublishers(publishers: readonly string[] | undefined): readonly string[] | undefined {
  if (publishers === undefined) return undefined
  // Read once, by index as the check reads it, so the list stored is the list
  // checked. A list's holes are read as undefined, as the check reads them.
  const given: unknown = publishers
  const read: unknown = Array.isArray(given) ? Array.from({ length: given.length }, (_, index) => given[index] as unknown) : given
  const problems = acceptedPublisherProblems(read)
  if (problems.length > 0) throw new Error(problems.map(problem => problem.message).join('; '))

  const checked = read as readonly string[]
  const seen = new Set<string>()
  for (const [index, publisher] of checked.entries()) {
    if (seen.has(publisher)) throw new Error(`acceptedPublishers[${index}] is duplicated`)
    seen.add(publisher)
  }
  return Object.freeze(checked)
}

function acceptedCircleIds(ids: readonly string[]): readonly string[] {
  if (ids.length === 0) {
    throw new Error('acceptedCircleIds must contain at least one circle id')
  }

  const seen = new Set<string>()
  const cloned = ids.map((id, index) => {
    assertHex64(id, `acceptedCircleIds[${index}]`)
    if (seen.has(id)) throw new Error(`acceptedCircleIds[${index}] is duplicated`)
    seen.add(id)
    return id
  })

  return Object.freeze(cloned)
}

/**
 * The circles that must each present an assertion, read once as plain data,
 * as the builder reads its maps, so the list stored is the list checked. Left
 * out, or null, none is required. The profile must have a federation, as a
 * profile without one takes a single assertion; the policy must name its
 * accepted publishers; and each entry must be a circle the policy accepts as
 * it is made, named once.
 */
function checkedRequiredCircleIds(
  ids: unknown,
  profile: UseCaseProfile,
  accepted: readonly string[],
  publishers: readonly string[] | undefined,
): readonly string[] | undefined {
  if (ids === undefined || ids === null) return undefined
  const read = plainCopy(ids, 'requiredCircleIds', new Set(), 0, plainRules({ root: 'requiredCircleIds', anyNumber: true }))
  if (isProblem(read)) throw new Error(`requiredCircleIds must be plain data: ${read.problem}`)
  const list = read.copy
  if (!Array.isArray(list) || list.length === 0) {
    throw new Error('requiredCircleIds must be a list of at least one circle id')
  }
  if (field(profile, 'federation') === undefined) {
    throw new Error('requiredCircleIds needs a profile with a federation: a profile without one takes a single assertion')
  }
  if (publishers === undefined) {
    throw new Error('requiredCircleIds needs acceptedPublishers, so that only the named publishers\' assertions count')
  }
  const acceptedSet = new Set(accepted)
  const seen = new Set<string>()
  list.forEach((id, index) => {
    // A pattern is tested only against a string: a list holding one id would
    // otherwise be read as that id
    if (typeof id !== 'string' || !HEX64_PATTERN.test(id)) {
      throw new Error(`requiredCircleIds[${index}] must be a 64-character lowercase hex string`)
    }
    if (seen.has(id)) throw new Error(`requiredCircleIds[${index}] is duplicated`)
    if (!acceptedSet.has(id)) throw new Error(`requiredCircleIds[${index}] is not a circle the policy accepts`)
    seen.add(id)
  })
  return Object.freeze(list as string[])
}

function optionalAcceptedCircleIds(ids: readonly string[] | undefined): readonly string[] {
  if (ids === undefined || ids.length === 0) return Object.freeze([])
  return acceptedCircleIds(ids)
}

function assertPositiveInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive integer`)
  }
}

function assertNonNegativeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer`)
  }
}

function resolvedAcceptedCircleIds(
  profile: UseCaseProfile,
  rawCircleIds: readonly string[],
  manifests: readonly CircleManifest[],
  allowSupersededCircleIds: boolean,
  now?: number,
): {
  acceptedCircleIds: string[]
  errors: string[]
  issues: readonly VerificationIssue[]
  revokedCircleIds: string[]
  supersededCircleIds: string[]
} {
  const accepted = new Set(rawCircleIds)
  const manifestResolution = resolveCircleManifests(manifests, {
    allowSuperseded: allowSupersededCircleIds,
    now,
    profileId: field(profile, 'id'),
  })

  for (const circleId of manifestResolution.acceptedCircleIds) {
    accepted.add(circleId)
  }
  for (const circleId of manifestResolution.revokedCircleIds) {
    accepted.delete(circleId)
  }
  if (!allowSupersededCircleIds) {
    for (const circleId of manifestResolution.supersededCircleIds) {
      accepted.delete(circleId)
    }
  }

  return {
    acceptedCircleIds: [...accepted].sort(),
    errors: manifestResolution.errors,
    issues: issuesOf(manifestResolution),
    revokedCircleIds: manifestResolution.revokedCircleIds,
    supersededCircleIds: manifestResolution.supersededCircleIds,
  }
}

export function createDeploymentPolicy(
  profile: UseCaseProfile,
  options: CreateDeploymentPolicyOptions,
): UseCaseDeploymentPolicy {
  // A null is read as unset, and the subject is not optional
  const expectedSubject: unknown = field(options, 'expectedSubject')
  if (typeof expectedSubject !== 'string' || expectedSubject.trim() === '') {
    throw new Error('expectedSubject must be non-empty')
  }

  const maxAgeSeconds = field(options, 'maxAgeSeconds') ?? field(profile, 'maxAgeSeconds')
  const minDistinctSigners = field(options, 'minDistinctSigners') ?? field(profile, 'minDistinctSigners')
  assertNonNegativeInteger(maxAgeSeconds, 'maxAgeSeconds')
  // Each option is read once, so what is stored is what was checked
  const maxFutureSeconds = field(options, 'maxFutureSeconds')
  if (maxFutureSeconds !== undefined) {
    assertNonNegativeInteger(maxFutureSeconds, 'maxFutureSeconds')
    // The allowance is the upper end of the freshness window. With the window
    // off no date is checked, so the value would be stored and never used.
    if (maxAgeSeconds === 0) {
      throw new Error('maxFutureSeconds is set while maxAgeSeconds turns the freshness window off')
    }
  }
  assertPositiveInteger(minDistinctSigners, 'minDistinctSigners')
  const rawCircleIds = optionalAcceptedCircleIds(field(options, 'acceptedCircleIds') ?? undefined)
  const circleManifests = Object.freeze([...(field(options, 'circleManifests') ?? [])])
  const allowSupersededCircleIds = field(options, 'allowSupersededCircleIds') ?? false
  const circleResolution = resolvedAcceptedCircleIds(
    profile,
    rawCircleIds,
    circleManifests,
    allowSupersededCircleIds,
    field(options, 'now'),
  )
  if (circleResolution.errors.length > 0) {
    throw new Error(circleResolution.errors.join('; '))
  }
  if (circleResolution.acceptedCircleIds.length === 0) {
    throw new Error('acceptedCircleIds or circleManifests must supply at least one active circle')
  }
  const companionEvidence = cloneCompanionEvidenceRequirements(field(options, 'companionEvidence'))
  const aggregate = checkedAggregate(field(options, 'aggregate'))
  const contributionBounds = cloneContributionBounds(field(options, 'contributionBounds'))
  const acceptedPublishers = checkedAcceptedPublishers(field(options, 'acceptedPublishers'))
  if (acceptedPublishers !== undefined && field(options, 'requireNostrSignature') === false) {
    throw new Error('requireNostrSignature cannot be false when acceptedPublishers is set: an unsigned event has no publisher')
  }
  const requiredCircleIds = checkedRequiredCircleIds(
    field(options, 'requiredCircleIds'),
    profile,
    circleResolution.acceptedCircleIds,
    acceptedPublishers,
  )
  const expectedSubjectTagValue = field(options, 'expectedSubjectTagValue')

  const policy: UseCaseDeploymentPolicy = Object.freeze({
    acceptedCircleIds: rawCircleIds,
    ...(acceptedPublishers === undefined ? {} : { acceptedPublishers }),
    ...(aggregate === undefined ? {} : { aggregate }),
    allowSupersededCircleIds,
    circleManifests,
    ...(companionEvidence.length === 0 ? {} : { companionEvidence }),
    ...(contributionBounds === undefined ? {} : { contributionBounds }),
    expectedSubject,
    ...(expectedSubjectTagValue == null ? {} : { expectedSubjectTagValue }),
    id: field(options, 'id') ?? field(profile, 'id'),
    maxAgeSeconds,
    ...(maxFutureSeconds === undefined ? {} : { maxFutureSeconds }),
    metricPolicies: cloneMetricPolicies(field(options, 'metricPolicies')),
    minDistinctSigners,
    profile,
    rejectUnknownMetrics: field(options, 'rejectUnknownMetrics') ?? false,
    ...(requiredCircleIds === undefined ? {} : { requiredCircleIds }),
    requireNostrSignature: acceptedPublishers !== undefined || (field(options, 'requireNostrSignature') ?? false),
  })
  // The verifier checks the shape of every policy it reads. A policy it would
  // refuse, for a profile or a manifest of the wrong shape, is not made.
  const problems = deploymentFieldIssues(policy)
  if (problems.length > 0) throw new Error(problems.map(issue => issue.message).join('; '))
  return policy
}

/**
 * The result for a policy with a field of the wrong type. Nothing else in it
 * is read: read as it stood, the field would make the verifier throw or switch
 * its check off. So the run is a rejection with those issues alone, and no
 * event is checked against the policy.
 */
function stoppedOnFields(
  policy: unknown,
  fieldIssues: readonly VerificationIssue[],
  now: unknown,
): DeploymentPolicyVerification {
  // A time that cannot be compared is still reported, as every verifier that
  // takes one reports it
  const issues = verificationTime(now) === undefined
    ? [...fieldIssues, Object.freeze({ code: 'verification.now_invalid' as const, message: NOW_INVALID })]
    : [...fieldIssues]
  const profileIssues = issues.filter(issue => issue.code === 'profile.field_invalid')
  // Handed back as the policy gave it, as for a policy that was not applied
  const profile: unknown = policy !== null && typeof policy === 'object' ? field(policy, 'profile') : undefined
  return {
    companionEvidence: Object.freeze({
      evidence: Object.freeze([]),
      errors: [],
      missingIds: Object.freeze([]),
      requirements: Object.freeze([]),
      valid: false,
    }),
    decision: 'reject',
    errors: issues.map(issue => issue.message),
    issues: [...issues],
    metrics: {},
    nostrSignatures: { checked: false, valid: false },
    policy: policy as UseCaseDeploymentPolicy,
    profileVerification: {
      valid: false,
      errors: profileIssues.map(issue => issue.message),
      issues: profileIssues,
      events: [],
      federation: undefined,
      profile: profile as UseCaseProfile,
    },
    publishers: { checked: false, valid: false },
    revokedCircleIds: [],
    supersededCircleIds: [],
    valid: false,
  }
}

function cloneCompanionEvidence(evidence: CompanionEvidence): CompanionEvidence {
  return Object.freeze({
    id: field(evidence, 'id'),
    status: field(evidence, 'status'),
    ...(field(evidence, 'checkedAt') === undefined ? {} : { checkedAt: field(evidence, 'checkedAt') }),
    ...(field(evidence, 'subject') === undefined ? {} : { subject: field(evidence, 'subject') }),
    ...(field(evidence, 'summary') === undefined ? {} : { summary: field(evidence, 'summary') }),
  })
}

function companionEvidenceById(
  evidence: readonly CompanionEvidence[] | undefined,
  found: CodedErrors,
): Map<string, CompanionEvidence> {
  const byId = new Map<string, CompanionEvidence>()

  for (const [index, item] of (evidence ?? []).entries()) {
    const id = field(item, 'id').trim()
    if (id === '') {
      found.add('companion.invalid', `companion evidence[${index}] id must be non-empty`)
      continue
    }
    if (byId.has(id)) {
      found.add('companion.invalid', `companion evidence "${id}" is duplicated`)
      continue
    }
    if (field(item, 'status') !== 'pass' && field(item, 'status') !== 'fail') {
      found.add('companion.invalid', `companion evidence "${id}" status is invalid`)
      continue
    }
    byId.set(id, cloneCompanionEvidence({ ...item, id }))
  }

  return byId
}

function verifyCompanionEvidence(
  policy: UseCaseDeploymentPolicy,
  options: VerifyDeploymentPolicyOptions,
): CompanionEvidenceVerification {
  const requirements = Object.freeze([...(field(policy, 'companionEvidence') ?? [])])
  const found = new CodedErrors()
  const byId = companionEvidenceById(field(options, 'companionEvidence'), found)
  const missingIds: string[] = []
  // Undefined when the caller's now cannot be compared. Then no evidence is
  // compared against it, and the evidence fails for that instead.
  const now = verificationTime(field(options, 'now'))
  if (now === undefined) found.add('verification.now_invalid', NOW_INVALID)

  for (const requirement of requirements) {
    // The requirement arrives as JSON inside a bundle. `> 0` is false for a
    // word or a negative number, which would switch this window off unnoticed.
    // It is checked before the evidence is looked up, so that a malformed
    // window is reported whether or not the evidence was supplied.
    const window: unknown = field(requirement, 'maxAgeSeconds')
    const windowMalformed = window !== undefined
      && (typeof window !== 'number' || !Number.isSafeInteger(window) || window < 0)
    if (windowMalformed) {
      found.add('companion.invalid', `companion evidence "${field(requirement, 'id')}" maxAgeSeconds must be a non-negative integer`)
    }

    const evidence = byId.get(field(requirement, 'id'))
    if (evidence === undefined) {
      if (field(requirement, 'required') !== false) {
        missingIds.push(field(requirement, 'id'))
        found.add('companion.missing', `companion evidence "${field(requirement, 'id')}" is missing`)
      }
      continue
    }

    if (field(evidence, 'status') !== 'pass') {
      found.add('companion.failed', `companion evidence "${field(requirement, 'id')}" did not pass`)
    }
    if (field(requirement, 'expectedSubject') !== undefined && field(evidence, 'subject') !== field(requirement, 'expectedSubject')) {
      found.add('companion.subject_mismatch', `companion evidence "${field(requirement, 'id')}" subject does not match expected subject`)
    }
    // Nothing is compared against a malformed window
    if (windowMalformed) continue
    if ((field(requirement, 'maxAgeSeconds') ?? 0) > 0) {
      if (field(evidence, 'checkedAt') === undefined) {
        found.add('companion.checked_at_missing', `companion evidence "${field(requirement, 'id')}" missing checkedAt for freshness check`)
      } else if (!Number.isSafeInteger(field(evidence, 'checkedAt')) || field(evidence, 'checkedAt')! < 0) {
        found.add('companion.invalid', `companion evidence "${field(requirement, 'id')}" checkedAt is invalid`)
      } else if (now !== undefined && field(evidence, 'checkedAt')! > now) {
        found.add('companion.checked_at_future', `companion evidence "${field(requirement, 'id')}" checkedAt is in the future`)
      } else if (now !== undefined && field(evidence, 'checkedAt')! < now - (field(requirement, 'maxAgeSeconds') ?? 0)) {
        found.add('companion.stale', `companion evidence "${field(requirement, 'id')}" is outside the accepted freshness window`)
      }
    }
  }

  return Object.freeze({
    evidence: Object.freeze([...byId.values()]),
    errors: found.errors,
    missingIds: Object.freeze(missingIds),
    requirements,
    valid: found.length === 0,
  })
}

interface MetricTags {
  /** Every tag of the name, including one that cannot be read. */
  count: number
  /** The value of each tag of the name that can be read: `undefined` where it has none. */
  values: Array<string | undefined>
}

/**
 * Every metric the event names, with each tag of that name, wherever it is
 * placed. A tag that is not a list, or whose name is not a string, names no
 * metric, and the profile verifier has reported it. A tag that cannot be read,
 * such as one with a value that is not a string, still counts, so its metric
 * has no single value, but its value is not read.
 */
function metricTags(event: EventTemplate): Map<string, MetricTags> {
  const metrics = new Map<string, MetricTags>()
  const given: unknown = event !== null && typeof event === 'object' ? (event as { tags?: unknown }).tags : undefined
  for (const tag of Array.isArray(given) ? given : []) {
    if (!isWellFormedTag(tag)) continue
    const name = tag[0]
    if (META_TAGS.has(name) || PUBLISHER_TAGS.has(name) || name.startsWith('veil-')) continue
    const entry = metrics.get(name) ?? { count: 0, values: [] }
    entry.count += 1
    if (isReadableTag(tag)) entry.values.push(tag[1])
    metrics.set(name, entry)
  }
  return metrics
}

/**
 * The number a metric's value stands for, or `NaN`. A blank value is no
 * number, as the strict syntax check reads it, where `Number()` reads it as 0.
 */
function metricNumber(value: string | undefined): number {
  return value === undefined || value.trim() === '' ? Number.NaN : Number(value)
}

function collectMetric(
  metrics: Record<string, number[]>,
  name: string,
  value: number,
): void {
  // A metric can be named after a member every object has, such as
  // constructor: only the object's own entry is the metric's, and a new one
  // is defined rather than assigned, so a name never reaches the prototype
  if (!Object.hasOwn(metrics, name)) {
    Object.defineProperty(metrics, name, { configurable: true, enumerable: true, value: [], writable: true })
  }
  metrics[name].push(value)
}

function verifyMetricPolicies(
  events: EventTemplate[],
  policy: UseCaseDeploymentPolicy,
  read: readonly boolean[],
): { issues: VerificationIssue[]; metrics: Record<string, number[]> } {
  const found = new CodedErrors()
  const metrics: Record<string, number[]> = {}
  const allowedMetricNames = new Set(Object.keys(field(policy, 'metricPolicies')))

  // A malformed bound is reported once, here, and its metric is then left
  // alone: nothing is compared against a bound that is not a number.
  const malformed = new Set<string>()
  for (const [name, metricPolicy] of Object.entries(field(policy, 'metricPolicies'))) {
    const problems = metricPolicyProblems(name, metricPolicy)
    if (problems.length > 0) {
      for (const problem of problems) found.add('policy.metric_policy_invalid', problem)
      malformed.add(name)
    }
  }

  for (const [index, event] of events.entries()) {
    // The profile verifier turned the event away before reading its tags
    if (!read[index]) continue
    const published = metricTags(event)
    const place = `event[${index}]`
    // A fault in a metric is filed under the event and that tag. A tag with
    // no name has no place of its own to point at.
    const raise = (code: VerificationIssueCode, name: string, text: string): void => {
      found.add(code, `${place} metric "${name}" ${text}`, name === '' ? place : `${place}.tags.${name}`)
    }

    if (field(policy, 'rejectUnknownMetrics')) {
      for (const name of published.keys()) {
        if (!allowedMetricNames.has(name)) {
          raise('metric.unknown', name, 'is not allowed by deployment policy')
        }
      }
    }

    for (const [name, metricPolicy] of Object.entries(field(policy, 'metricPolicies'))) {
      if (malformed.has(name)) continue
      const tags = published.get(name)
      const values = tags?.values ?? []
      // A tag with no value gives none, and one that cannot be read is not read
      if (!values.some(value => value !== undefined) && field(metricPolicy, 'required') === true) {
        found.add('metric.required_missing', `${place} missing required metric "${name}"`, place)
      }
      if (tags === undefined) continue

      // Every value is held to the policy, wherever its tag is placed, and
      // each fault is named once for the metric
      const numbers = values.map(metricNumber)
      const finite = numbers.filter(value => Number.isFinite(value))
      const min = field(metricPolicy, 'min')
      const max = field(metricPolicy, 'max')
      if (finite.length < numbers.length) {
        raise('metric.invalid_value', name, 'is not a finite number')
      }
      if (field(metricPolicy, 'integer') === true && finite.some(value => !Number.isInteger(value))) {
        raise('metric.integer_required', name, 'must be an integer')
      }
      if (min !== undefined && finite.some(value => value < min)) {
        raise('metric.below_min', name, `is below deployment minimum ${min}`)
      }
      if (max !== undefined && finite.some(value => value > max)) {
        raise('metric.above_max', name, `is above deployment maximum ${max}`)
      }
      // The metric has a value only where the event gives it once: of two
      // tags of the name, neither value is the metric's
      if (tags.count === 1 && finite.length === 1) collectMetric(metrics, name, finite[0])
    }
  }

  return { issues: found.issues, metrics }
}

function isSignedEvent(event: EventTemplate): event is SignedEvent {
  const candidate = event as Partial<SignedEvent> | null
  // What a relay returns need not be an object at all
  return candidate !== null
    && typeof candidate === 'object'
    && typeof field(candidate, 'id') === 'string'
    && typeof field(candidate, 'pubkey') === 'string'
    && typeof field(candidate, 'sig') === 'string'
    && typeof field(candidate, 'created_at') === 'number'
}

/**
 * Check each event's Nostr signature and, where the policy names its
 * publishers, that one of them signed it.
 *
 * Naming publishers forces the signature check whatever
 * `requireNostrSignature` says: the `pubkey` field of an unsigned event is a
 * claim anyone can make. `verifySignedEvent` recomputes the event id from the
 * event body, so a named publisher's id and signature cannot be moved onto
 * other tags.
 */
function verifyPublishers(events: EventTemplate[], policy: UseCaseDeploymentPolicy): {
  issues: VerificationIssue[]
  nostrSignatures: { checked: boolean; valid: boolean }
  publishers: { checked: boolean; valid: boolean }
} {
  const listed: unknown = field(policy, 'acceptedPublishers')
  const named = listed !== undefined
  if (!named && !field(policy, 'requireNostrSignature')) {
    return {
      issues: [],
      nostrSignatures: { checked: false, valid: true },
      publishers: { checked: false, valid: true },
    }
  }

  // A malformed list accepts nobody. It never falls back to accepting anyone.
  const listProblems = named ? acceptedPublisherProblems(listed) : []
  const accepted = named && listProblems.length === 0 ? new Set(listed as string[]) : undefined
  const found = new CodedErrors()
  for (const problem of listProblems) found.add('policy.accepted_publishers_invalid', problem.message, field(problem, 'path'))
  let signaturesValid = true
  let publishersAccepted = listProblems.length === 0

  for (const [index, event] of events.entries()) {
    const place = `event[${index}]`
    if (!isSignedEvent(event)) {
      found.add('event.signature_missing', `${place} is not a fully signed Nostr event`, place)
      signaturesValid = false
      continue
    }
    if (!verifySignedEvent(event)) {
      found.add('event.signature_invalid', `${place} Nostr event signature is invalid`, place)
      signaturesValid = false
      continue
    }
    if (accepted !== undefined && !accepted.has(event.pubkey)) {
      found.add('event.publisher_unaccepted', `${place} publisher is not accepted by deployment policy`, place)
      publishersAccepted = false
    }
  }

  return {
    issues: found.issues,
    nostrSignatures: { checked: true, valid: signaturesValid },
    publishers: { checked: named, valid: !named || (signaturesValid && publishersAccepted) },
  }
}

export function verifyDeploymentPolicy(
  events: EventTemplate | readonly EventTemplate[],
  policy: UseCaseDeploymentPolicy,
  options: VerifyDeploymentPolicyOptions = {},
): DeploymentPolicyVerification {
  // A policy read from JSON is checked for shape before anything in it is read
  const fieldIssues = deploymentFieldIssues(policy)
  if (fieldIssues.length > 0) return stoppedOnFields(policy, fieldIssues, field(options, 'now'))

  const eventList = normaliseEvents(events)
  const circleResolution = resolvedAcceptedCircleIds(
    field(policy, 'profile'),
    field(policy, 'acceptedCircleIds'),
    field(policy, 'circleManifests') ?? [],
    field(policy, 'allowSupersededCircleIds') ?? false,
    field(options, 'now'),
  )
  const profileVerification = verifyUseCaseProfile(eventList, field(policy, 'profile'), {
    acceptedCircleIds: circleResolution.acceptedCircleIds,
    ...(field(policy, 'aggregate') === undefined ? {} : { aggregate: field(policy, 'aggregate') }),
    aggregateFn: field(options, 'aggregateFn'),
    ...(field(policy, 'contributionBounds') === undefined ? {} : { contributionBounds: field(policy, 'contributionBounds') }),
    expectedSubject: field(policy, 'expectedSubject'),
    expectedSubjectTagValue: field(policy, 'expectedSubjectTagValue'),
    // A metric the policy names may be signed where the profile does not list it
    knownMetrics: Object.keys(field(policy, 'metricPolicies')),
    maxAgeSeconds: field(policy, 'maxAgeSeconds'),
    // Passed as it stands: a policy inside a bundle arrives as JSON, and the
    // profile verifier rejects a value that is not a non-negative integer
    ...(field(policy, 'maxFutureSeconds') === undefined ? {} : { maxFutureSeconds: field(policy, 'maxFutureSeconds') }),
    minDistinctSigners: field(policy, 'minDistinctSigners'),
    now: field(options, 'now'),
    ...(field(options, 'limits') === undefined ? {} : { limits: field(options, 'limits') }),
    // Checked for shape above: a list of strings, where it is given
    ...(field(policy, 'requiredCircleIds') === undefined ? {} : { requiredCircleIds: field(policy, 'requiredCircleIds') }),
  })
  // An event over a limit, or every event under a limit that is not one, was
  // turned away by the profile verifier before its tags were read, and none of
  // its metrics is read either. Its Nostr signature is still checked.
  const limits = resolveLimits(DEFAULT_VERIFY_LIMITS, field(options, 'limits'))
  const limitsValid = limitsProblem(limits) === undefined
  const read = eventList.map(event => limitsValid && eventLimitExcess(event, limits) === undefined)
  const metricVerification = verifyMetricPolicies(eventList, policy, read)
  const companionEvidence = verifyCompanionEvidence(policy, options)
  const publisherVerification = verifyPublishers(eventList, policy)
  // The manifests, the profile and the companion evidence read the same now,
  // and each reports one it cannot compare. Each part hands over its issues
  // under the codes they were raised with, and the errors are those issues'
  // own messages, so the two lists cannot fall out of step.
  const issues = withoutRepeatedTimeIssue([
    ...circleResolution.issues,
    ...issuesOf(profileVerification),
    ...metricVerification.issues,
    ...issuesOf(companionEvidence),
    ...publisherVerification.issues,
  ])
  const errors = issues.map(issue => issue.message)
  const valid = errors.length === 0

  return {
    companionEvidence,
    decision: valid ? 'accept' : 'reject',
    errors,
    issues,
    metrics: metricVerification.metrics,
    nostrSignatures: publisherVerification.nostrSignatures,
    policy,
    profileVerification,
    publishers: publisherVerification.publishers,
    revokedCircleIds: circleResolution.revokedCircleIds,
    supersededCircleIds: circleResolution.supersededCircleIds,
    valid,
  }
}
