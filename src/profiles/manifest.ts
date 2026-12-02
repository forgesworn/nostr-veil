import { computeCircleId } from '../proof/circle.js'
import { field } from '../field.js'
import { CodedErrors, issuesOf } from './coded.js'
import { manifestFieldProblems } from './fields.js'
import { hexListKey, readHexList, type HexList } from './hexlist.js'
import { NOW_INVALID, verificationTime } from './time.js'
import type { VerificationIssueCode } from './issues.js'

export type CircleManifestStatus = 'active' | 'revoked' | 'superseded'

export interface CircleManifest {
  version: 1
  circleId: string
  contact?: string
  evidenceProcess?: string
  expiresAt?: number
  issuedAt: number
  members: readonly string[]
  name: string
  policyUri?: string
  profileIds: readonly string[]
  purpose: string
  revokedCircleIds?: readonly string[]
  status: CircleManifestStatus
  supersedes?: readonly string[]
}

export interface CreateCircleManifestOptions {
  contact?: string
  evidenceProcess?: string
  expiresAt?: number
  issuedAt: number
  members: readonly string[]
  name: string
  policyUri?: string
  profileIds: readonly string[]
  purpose: string
  revokedCircleIds?: readonly string[]
  status?: CircleManifestStatus
  supersedes?: readonly string[]
}

export interface VerifyCircleManifestOptions {
  allowSuperseded?: boolean
  /** Reference timestamp for freshness checks. Defaults to the current time (fail closed). */
  now?: number
  profileId?: string
  revokedCircleIds?: Iterable<string>
}

export interface CircleManifestVerification {
  circleId: string | null
  errors: string[]
  manifest: CircleManifest
  valid: boolean
}

export interface ResolveCircleManifestsOptions {
  allowSuperseded?: boolean
  /** Reference timestamp for freshness checks. Defaults to the current time (fail closed). */
  now?: number
  profileId?: string
}

export interface CircleManifestResolution {
  acceptedCircleIds: string[]
  errors: string[]
  revokedCircleIds: string[]
  supersededCircleIds: string[]
  valid: boolean
}

const HEX64_RE = /^[0-9a-f]{64}$/

function assertHex64(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || !HEX64_RE.test(value)) {
    throw new Error(`${label} must be a 64-character lowercase hex string`)
  }
}

// A string, as the verifier turns away a manifest whose name or purpose is not one
function assertNonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new Error(`${label} must be a string`)
  if (value.trim() === '') throw new Error(`${label} must be non-empty`)
  return value
}

function assertSafeUnix(value: number | undefined, label: string): void {
  if (value !== undefined && (!Number.isSafeInteger(value) || value < 0)) {
    throw new Error(`${label} must be a non-negative Unix timestamp`)
  }
}

/** A list spread as 0.44.2 spread it, so that the engine words any error as it did, naming `values` */
function spread(values: Iterable<unknown>): unknown[] {
  return [...values]
}

/**
 * A manifest's list as 0.44.2 copied it: iterated once, with the iterator
 * method read from it once, as the spread reads it. One with no iterator
 * method to call, which 0.44.2 refused as "values is not iterable", is read as
 * 0.44.1 read it: as empty where its length, read once after the iterator
 * method, is 0, and otherwise refused with that same error, a length that
 * cannot be read included. `undefined` stands for empty.
 */
function listed(values: unknown): unknown[] | undefined {
  const method: unknown = values === undefined || values === null
    ? undefined
    : (values as { [Symbol.iterator]?: unknown })[Symbol.iterator]
  if (typeof method === 'function') {
    return spread({ [Symbol.iterator]: () => Reflect.apply(method, values, []) as Iterator<unknown> })
  }
  if (values !== undefined && values !== null) {
    let length: unknown
    try {
      length = field(values, 'length')
    } catch {
      // 0.44.2 never read it, and refused the list as it is refused below
    }
    if (length === 0) return undefined
  }
  return spread(Object.create(null) as Iterable<unknown>)
}

function sortedUniqueHex(values: Iterable<string>, label: string): readonly string[] {
  // Copied once and checked as copied, so an empty Set or generator is refused
  // as an empty list is
  const copy = listed(values)
  if (copy === undefined || copy.length === 0) throw new Error(`${label} must contain at least one value`)
  const sorted = (copy as string[]).sort()
  for (let i = 0; i < sorted.length; i++) {
    assertHex64(sorted[i], `${label}[${i}]`)
    if (i > 0 && sorted[i] === sorted[i - 1]) {
      throw new Error(`${label}[${i}] is duplicated`)
    }
  }
  return Object.freeze(sorted)
}

function optionalSortedUniqueHex(values: Iterable<string> | undefined, label: string): readonly string[] | undefined {
  if (values === undefined) return undefined
  // Left out when empty as copied, as an empty list is
  const copy = listed(values)
  if (copy === undefined || copy.length === 0) return undefined
  return sortedUniqueHex(copy as string[], label)
}

function profileIds(values: readonly string[]): readonly string[] {
  const given: unknown = values
  if (!Array.isArray(given)) throw new Error('profileIds must be a list')
  const length = given.length
  if (length === 0) throw new Error('profileIds must contain at least one value')
  const seen = new Set<string>()
  // Each entry read once, by index, so a hole is read as the undefined it holds
  return Object.freeze(Array.from({ length }, (_, index) => {
    const id: unknown = given[index]
    if (typeof id !== 'string') throw new Error(`profileIds[${index}] must be a string`)
    if (id.trim() === '') throw new Error(`profileIds[${index}] must be non-empty`)
    if (seen.has(id)) throw new Error(`profileIds[${index}] is duplicated`)
    seen.add(id)
    return id
  }))
}

function tagString(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  if (value.trim() === '') throw new Error('optional manifest strings must be non-empty when supplied')
  return value
}

function manifestStatus(value: CircleManifestStatus | undefined): CircleManifestStatus {
  if (value === undefined) return 'active'
  if (value !== 'active' && value !== 'revoked' && value !== 'superseded') {
    throw new Error('status must be active, revoked, or superseded')
  }
  return value
}

export function createCircleManifest(options: CreateCircleManifestOptions): CircleManifest {
  // Each date is read once, so what is stored is what was checked, and the
  // expiry is not read once the issue time is found at fault
  const issuedAt = field(options, 'issuedAt')
  // Required, as the verifier turns away a manifest with no issue time
  if (issuedAt === undefined) throw new Error('issuedAt must be a non-negative Unix timestamp')
  assertSafeUnix(issuedAt, 'issuedAt')
  const expiresAt = field(options, 'expiresAt')
  assertSafeUnix(expiresAt, 'expiresAt')
  if (expiresAt !== undefined && expiresAt <= issuedAt) {
    throw new Error('expiresAt must be greater than issuedAt')
  }

  const members = sortedUniqueHex(field(options, 'members'), 'members')
  const contact = tagString(field(options, 'contact'))
  const evidenceProcess = tagString(field(options, 'evidenceProcess'))
  const policyUri = tagString(field(options, 'policyUri'))
  const revokedCircleIds = optionalSortedUniqueHex(field(options, 'revokedCircleIds'), 'revokedCircleIds')
  const supersedes = optionalSortedUniqueHex(field(options, 'supersedes'), 'supersedes')
  const manifest: CircleManifest = {
    version: 1,
    circleId: computeCircleId([...members]),
    ...(contact === undefined ? {} : { contact }),
    ...(evidenceProcess === undefined ? {} : { evidenceProcess }),
    ...(expiresAt === undefined ? {} : { expiresAt }),
    issuedAt,
    members,
    name: assertNonEmpty(field(options, 'name'), 'name'),
    ...(policyUri === undefined ? {} : { policyUri }),
    profileIds: profileIds(field(options, 'profileIds')),
    purpose: assertNonEmpty(field(options, 'purpose'), 'purpose'),
    ...(revokedCircleIds === undefined ? {} : { revokedCircleIds }),
    status: manifestStatus(field(options, 'status')),
    ...(supersedes === undefined ? {} : { supersedes }),
  }

  return Object.freeze(manifest)
}

function validateSortedHexList(
  values: readonly string[],
  label: string,
  code: VerificationIssueCode,
  found: CodedErrors,
): void {
  if (values.length === 0) {
    found.add(code, `${label} must contain at least one value`)
    return
  }
  for (let i = 0; i < values.length; i++) {
    if (!HEX64_RE.test(values[i])) {
      found.add(code, `${label}[${i}] must be a 64-character lowercase hex string`)
    }
    if (i > 0) {
      if (values[i] < values[i - 1]) found.add(code, `${label} must be sorted lexicographically`)
      if (values[i] === values[i - 1]) found.add(code, `${label}[${i}] is duplicated`)
    }
  }
}

function validateOptionalHexList(
  values: readonly string[] | undefined,
  label: string,
  code: VerificationIssueCode,
  found: CodedErrors,
): void {
  if (values === undefined) return
  validateSortedHexList(values, label, code, found)
}

function validateProfileIds(manifest: CircleManifest, profileId: string | undefined, found: CodedErrors): void {
  if (field(manifest, 'profileIds').length === 0) {
    found.add('circle.manifest_invalid', 'profileIds must contain at least one value')
  }
  const seen = new Set<string>()
  for (const [index, id] of field(manifest, 'profileIds').entries()) {
    if (id.trim() === '') found.add('circle.manifest_invalid', `profileIds[${index}] must be non-empty`)
    if (seen.has(id)) found.add('circle.manifest_invalid', `profileIds[${index}] is duplicated`)
    seen.add(id)
  }
  if (profileId !== undefined && !seen.has(profileId)) {
    found.add('circle.profile_not_allowed', `manifest does not allow profile ${profileId}`)
  }
}

export function verifyCircleManifest(
  manifest: CircleManifest,
  options: VerifyCircleManifestOptions = {},
): CircleManifestVerification {
  // A manifest can arrive inside a policy read from JSON. One with a field of
  // the wrong type is reported and nothing else is checked: read as it stood,
  // the field would make this throw.
  const problems = manifestFieldProblems(manifest, 'manifest')
  if (problems.length > 0) {
    const found = new CodedErrors()
    for (const problem of problems) found.add('circle.manifest_field_invalid', problem.message, problem.path)
    if (verificationTime(field(options, 'now')) === undefined) found.add('verification.now_invalid', NOW_INVALID)
    // The circle id it states is still given back where it is well formed
    const stated: unknown = manifest !== null && typeof manifest === 'object'
      ? field(manifest, 'circleId')
      : undefined
    return { circleId: typeof stated === 'string' && HEX64_RE.test(stated) ? stated : null, errors: found.errors, manifest, valid: false }
  }
  const now = verificationTime(field(options, 'now'))
  // The caller's list of revoked circles, each id read in any case
  const revoked = readHexList(field(options, 'revokedCircleIds'), 'revokedCircleIds', 'circle ids', 'circle id')
  return verifyManifestAt(manifest, options, now, now === undefined, revoked, true)
}

/**
 * Verify one manifest against a time already resolved. `now` is undefined when
 * the caller's value cannot be compared; then no expiry is compared against
 * it. `reportTime` is false when the caller has reported that for the whole
 * set, so that each manifest does not repeat it.
 */
function verifyManifestAt(
  manifest: CircleManifest,
  options: VerifyCircleManifestOptions,
  now: number | undefined,
  reportTime: boolean,
  revoked: HexList,
  // Whether the manifest's own id is also looked up trimmed and in lower
  // case, as a list read by readHexList holds its ids
  readInAnyCase: boolean,
): CircleManifestVerification {
  const found = new CodedErrors()
  if (reportTime) found.add('verification.now_invalid', NOW_INVALID)
  // A list of revoked circles the caller gave that cannot be read fails the
  // manifest rather than let a revoked circle through
  if (revoked.problem !== undefined) found.add('circle.accepted_invalid', revoked.problem)

  if (field(manifest, 'version') !== 1) found.add('circle.manifest_invalid', 'manifest version must be 1')
  if (field(manifest, 'name').trim() === '') found.add('circle.manifest_invalid', 'manifest name must be non-empty')
  if (field(manifest, 'purpose').trim() === '') found.add('circle.manifest_invalid', 'manifest purpose must be non-empty')
  validateSortedHexList(field(manifest, 'members'), 'members', 'circle.manifest_invalid', found)
  validateProfileIds(manifest, field(options, 'profileId'), found)
  validateOptionalHexList(field(manifest, 'revokedCircleIds'), 'revokedCircleIds', 'circle.manifest_invalid', found)
  validateOptionalHexList(field(manifest, 'supersedes'), 'supersedes', 'circle.manifest_invalid', found)

  const computedCircleId = computeCircleId([...field(manifest, 'members')])
  if (!HEX64_RE.test(field(manifest, 'circleId'))) {
    found.add('circle.manifest_invalid', 'circleId must be a 64-character lowercase hex string')
  } else if (field(manifest, 'circleId') !== computedCircleId) {
    found.add('circle.manifest_invalid', 'circleId does not match manifest members')
  }

  if (!Number.isSafeInteger(field(manifest, 'issuedAt')) || field(manifest, 'issuedAt') < 0) {
    found.add('circle.manifest_invalid', 'issuedAt must be a non-negative Unix timestamp')
  }
  if (field(manifest, 'expiresAt') !== undefined) {
    if (!Number.isSafeInteger(field(manifest, 'expiresAt')) || field(manifest, 'expiresAt')! < 0) {
      found.add('circle.manifest_invalid', 'expiresAt must be a non-negative Unix timestamp')
    } else if (field(manifest, 'expiresAt')! <= field(manifest, 'issuedAt')) {
      found.add('circle.manifest_invalid', 'expiresAt must be greater than issuedAt')
    } else if (now !== undefined && now > field(manifest, 'expiresAt')!) {
      found.add('circle.manifest_expired', 'manifest is expired')
    }
  }
  if (now !== undefined && field(manifest, 'issuedAt') > now) {
    found.add('circle.manifest_issued_at_future', 'manifest issuedAt is in the future')
  }

  if (field(manifest, 'status') !== 'active' && field(manifest, 'status') !== 'revoked' && field(manifest, 'status') !== 'superseded') {
    found.add('circle.manifest_invalid', 'manifest status must be active, revoked, or superseded')
  }
  if (field(manifest, 'status') === 'revoked') found.add('circle.revoked', 'manifest is revoked')
  if (field(manifest, 'status') === 'superseded' && field(options, 'allowSuperseded') !== true) {
    found.add('circle.superseded', 'manifest is superseded')
  }
  const ownId = readInAnyCase ? hexListKey(field(manifest, 'circleId')) : undefined
  if (revoked.values.has(field(manifest, 'circleId')) || (ownId !== undefined && revoked.values.has(ownId))) {
    found.add('circle.revoked', 'manifest circle is revoked by deployment policy')
  }

  return {
    circleId: HEX64_RE.test(field(manifest, 'circleId')) ? field(manifest, 'circleId') : null,
    errors: found.errors,
    manifest,
    valid: found.length === 0,
  }
}

function addAll(target: Set<string>, values: readonly string[] | undefined): void {
  for (const value of values ?? []) target.add(value)
}

export function resolveCircleManifests(
  manifests: readonly CircleManifest[],
  options: ResolveCircleManifestsOptions = {},
): CircleManifestResolution {
  const found = new CodedErrors()
  const list: unknown = manifests
  if (!Array.isArray(list)) {
    found.add('circle.manifest_field_invalid', 'manifests must be a list', 'manifests')
    if (verificationTime(field(options, 'now')) === undefined) found.add('verification.now_invalid', NOW_INVALID)
    return { acceptedCircleIds: [], errors: found.errors, revokedCircleIds: [], supersededCircleIds: [], valid: false }
  }
  // Each manifest's lists are read below before any manifest is verified, so a
  // manifest with a field of the wrong type is reported first, and none of its
  // fields is read
  const malformed = new Set<number>()
  for (let index = 0; index < list.length; index++) {
    for (const problem of manifestFieldProblems(list[index], `manifest[${index}]`)) {
      found.add('circle.manifest_field_invalid', problem.message, problem.path)
      malformed.add(index)
    }
  }

  const accepted = new Set<string>()
  const revoked = new Set<string>()
  const superseded = new Set<string>()
  // Reported once here for the whole set, not by each manifest
  const now = verificationTime(field(options, 'now'))
  if (now === undefined) found.add('verification.now_invalid', NOW_INVALID)

  for (const [index, manifest] of manifests.entries()) {
    if (malformed.has(index)) continue
    addAll(revoked, field(manifest, 'revokedCircleIds'))
    addAll(superseded, field(manifest, 'supersedes'))
    if (field(manifest, 'status') === 'revoked') revoked.add(field(manifest, 'circleId'))
    if (field(manifest, 'status') === 'superseded') superseded.add(field(manifest, 'circleId'))
  }
  // No circle is accepted from a set that could not be read in full. What the
  // well-formed manifests in it revoke or supersede still stands.
  if (malformed.size > 0) {
    return {
      acceptedCircleIds: [],
      errors: found.errors,
      revokedCircleIds: [...revoked].sort(),
      supersededCircleIds: [...superseded].sort(),
      valid: false,
    }
  }

  for (const [index, manifest] of manifests.entries()) {
    const verification = verifyManifestAt(manifest, {
      allowSuperseded: field(options, 'allowSuperseded'),
      profileId: field(options, 'profileId'),
    }, now, false, { values: revoked, problem: undefined }, false)

    if (!verification.valid) {
      // Each keeps the code it was raised with, and gains the manifest's place
      const place = `manifest[${index}]`
      for (const issue of issuesOf(verification)) found.add(issue.code, `${place}: ${issue.message}`, place)
      continue
    }
    if (field(manifest, 'status') === 'active') {
      accepted.add(field(manifest, 'circleId'))
    } else if (field(manifest, 'status') === 'superseded' && field(options, 'allowSuperseded') === true) {
      accepted.add(field(manifest, 'circleId'))
    }
  }

  for (const circleId of revoked) accepted.delete(circleId)
  if (field(options, 'allowSuperseded') !== true) {
    for (const circleId of superseded) accepted.delete(circleId)
  }

  return {
    acceptedCircleIds: [...accepted].sort(),
    errors: found.errors,
    revokedCircleIds: [...revoked].sort(),
    supersededCircleIds: [...superseded].sort(),
    valid: found.length === 0,
  }
}
