import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { matches } from '../nip85/shape.js'
import { isAuthenticBundle } from './authentic.js'
import { CodedErrors, issuesOf } from './coded.js'
import { verifyDeploymentPolicy } from './policy.js'
import { NOW_INVALID, verificationTime, withoutRepeatedTimeIssue } from './time.js'
import type { EventTemplate } from '../nip85/types.js'
import type { VerificationIssue } from './issues.js'
import type { DeploymentPolicyVerification, UseCaseDeploymentPolicy, VerifyDeploymentPolicyOptions } from './policy.js'
import type { UseCaseProfile } from './types.js'

export const DEPLOYMENT_BUNDLE_TYPE = 'nostr-veil-deployment-bundle'

export interface DeploymentBundlePayload {
  version: 1
  type: typeof DEPLOYMENT_BUNDLE_TYPE
  expiresAt?: number
  id: string
  issuedAt: number
  policy: UseCaseDeploymentPolicy
  signer: string
}

export interface SignedDeploymentBundle extends DeploymentBundlePayload {
  signature: string
}

export interface CreateSignedDeploymentBundleOptions {
  expiresAt?: number
  id: string
  issuedAt: number
  privateKey: string
}

export interface VerifySignedDeploymentBundleOptions {
  /** Reference timestamp for freshness checks. Defaults to the current time (fail closed). */
  now?: number
  trustedPublishers?: Iterable<string>
}

export interface SignedDeploymentBundleVerification {
  bundle: SignedDeploymentBundle
  errors: string[]
  issues?: VerificationIssue[]
  publisherTrusted: boolean
  signatureValid: boolean
  valid: boolean
}

export interface VerifyDeploymentBundleOptions extends VerifyDeploymentPolicyOptions {
  trustedPublishers?: Iterable<string>
}

export interface DeploymentBundleVerification {
  bundle: SignedDeploymentBundleVerification
  deployment: DeploymentPolicyVerification
  errors: string[]
  issues?: VerificationIssue[]
  valid: boolean
}

const HEX64_RE = /^[0-9a-f]{64}$/
const HEX128_RE = /^[0-9a-f]{128}$/

function assertHex64(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || !HEX64_RE.test(value)) {
    throw new Error(`${label} must be a 64-character lowercase hex string`)
  }
}

function assertSafeUnix(value: unknown, label: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative Unix timestamp`)
  }
}

// A string, as the verifier turns away a bundle whose id is not one
function assertNonEmpty(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`${label} must be non-empty`)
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

/** What JSON carries as given */
type PlainData = null | string | number | boolean | readonly PlainData[] | { readonly [name: string]: PlainData }

/** How deeply a signed policy may nest its objects and lists */
const MAX_POLICY_DEPTH = 100

/**
 * A plain copy of a value, its fields listed once and each read once from its
 * own property, or a problem where the value is not plain data: strings,
 * finite numbers, booleans and null, in lists and in objects whose prototype
 * is this realm's plain one or none, every field of them an enumerable value
 * under a name, nested no more than MAX_POLICY_DEPTH deep. A field that is
 * undefined is left out, as JSON leaves it out, but an entry of a list that is
 * undefined is a problem, as JSON would write null. A number that is not
 * finite throws its own error: JSON would write it as null, so `1e999` and
 * `null` would be signed as the same value.
 */
function plainCopy(value: unknown, path: string, holding: Set<object>, depth: number): { copy: PlainData } | { problem: string } {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return { copy: value }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('a signed value cannot hold a number that is not finite')
    return { copy: value }
  }
  if (value === undefined) return { problem: `${path} is undefined` }
  if (typeof value !== 'object') return { problem: `${path} is a ${typeof value}` }
  if (holding.has(value)) return { problem: `${path} holds itself` }
  if (depth >= MAX_POLICY_DEPTH) return { problem: `policy is nested more than ${MAX_POLICY_DEPTH} levels deep` }
  const list = Array.isArray(value)
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== null && prototype !== (list ? Array.prototype : Object.prototype)) {
    return { problem: `${path} is not a plain object or list` }
  }
  holding.add(value)
  try {
    let length = 0
    if (list) {
      const given: unknown = Object.getOwnPropertyDescriptor(value, 'length')?.value
      if (typeof given !== 'number') return { problem: `${path} has a length that is not a number` }
      length = given
    }
    const entries: PlainData[] = []
    const fields: Record<string, PlainData> = {}
    // Listed once, so a proxy cannot list one set of fields for their names
    // and another for their symbols
    for (const name of Reflect.ownKeys(value)) {
      if (typeof name === 'symbol') return { problem: `${path} has a field under a symbol` }
      if (list && name === 'length') continue
      const place = list ? `${path}[${name}]` : `${path}.${name}`
      const field = Object.getOwnPropertyDescriptor(value, name)
      // A name listed with no field, as a proxy can list one, is skipped, as JSON skips it
      if (field === undefined) continue
      if (!('value' in field)) return { problem: `${place} is read through an accessor` }
      if (!field.enumerable) return { problem: `${place} is not enumerable` }
      // A name past the list's length is a field, however it looks
      if (list && !(/^(0|[1-9]\d*)$/u.test(name) && Number(name) < length)) {
        return { problem: `${place} is not an entry of its list` }
      }
      // Left out, as JSON leaves it out, so in a map such as metricPolicies the
      // entry is gone from the copy as it is from the JSON
      if (!list && field.value === undefined) continue
      const inner = plainCopy(field.value, place, holding, depth + 1)
      if ('problem' in inner) return inner
      if (list) entries[Number(name)] = inner.copy
      // Defined, not assigned, so a field named __proto__ is kept as a field
      else Object.defineProperty(fields, name, { value: inner.copy, enumerable: true, writable: true, configurable: true })
    }
    // A gap in a list is written as null
    if (list && Object.keys(entries).length < length) return { problem: `${path} has a gap` }
    return { copy: list ? entries : fields }
  } finally {
    holding.delete(value)
  }
}

/** The first place two plain values differ as JSON writes them, where 0 and -0 are one number */
function firstDifference(read: PlainData, written: PlainData, path: string): string | undefined {
  if (read === null || written === null || typeof read !== 'object' || typeof written !== 'object') {
    return read === written ? undefined : path
  }
  if (Array.isArray(read) !== Array.isArray(written)) return path
  if (Array.isArray(read)) {
    const entries = written as readonly PlainData[]
    if (read.length !== entries.length) return path
    for (const [index, entry] of read.entries()) {
      const difference = firstDifference(entry, entries[index], `${path}[${index}]`)
      if (difference !== undefined) return difference
    }
    return undefined
  }
  const fields = read as { readonly [name: string]: PlainData }
  const writtenFields = written as { readonly [name: string]: PlainData }
  for (const name of Object.keys(fields)) {
    if (!Object.hasOwn(writtenFields, name)) return `${path}.${name}`
    const difference = firstDifference(fields[name], writtenFields[name], `${path}.${name}`)
    if (difference !== undefined) return difference
  }
  const extra = Object.keys(writtenFields).find(name => !Object.hasOwn(fields, name))
  return extra === undefined ? undefined : `${path}.${extra}`
}

/**
 * The policy as it is signed: JSON's own copy of it, frozen, so the bundle
 * holds what was signed. The policy is refused where it is not plain data,
 * where JSON's copy differs from its own fields as the walk read them, where
 * JSON writes nothing, and where the copy writes back as other text than JSON
 * wrote.
 */
function signedPolicy(policy: unknown): UseCaseDeploymentPolicy {
  const read = plainCopy(policy, 'policy', new Set(), 0)
  if ('problem' in read) throw new Error(`a signed policy must be plain data: ${read.problem}`)
  const text: unknown = JSON.stringify(policy)
  if (typeof text !== 'string') throw new Error('a signed policy must be plain data: policy is written otherwise as JSON')
  const written = JSON.parse(text, (_name, value: unknown) =>
    value !== null && typeof value === 'object' ? Object.freeze(value) : value) as PlainData
  const difference = firstDifference(read.copy, written, 'policy')
  if (difference !== undefined) {
    throw new Error(`a signed policy must be plain data: ${difference} is written otherwise as JSON`)
  }
  if (JSON.stringify(written) !== text) {
    throw new Error('a signed policy must be plain data: policy is written otherwise as JSON')
  }
  return written as unknown as UseCaseDeploymentPolicy
}

function deploymentBundleDigest(payload: DeploymentBundlePayload): Uint8Array {
  const encoded = new TextEncoder().encode(`${DEPLOYMENT_BUNDLE_TYPE}:v1\n${stableStringify(payload)}`)
  return sha256(encoded)
}

function payloadFromBundle(bundle: SignedDeploymentBundle): DeploymentBundlePayload {
  return {
    version: bundle.version,
    type: bundle.type,
    ...(bundle.expiresAt === undefined ? {} : { expiresAt: bundle.expiresAt }),
    id: bundle.id,
    issuedAt: bundle.issuedAt,
    policy: bundle.policy,
    signer: bundle.signer,
  }
}

function trustedPublisherSet(publishers: Iterable<string> | undefined, found: CodedErrors): Set<string> {
  if (publishers === undefined) {
    found.add('bundle.trusted_publishers_missing', 'no trusted bundle publishers configured')
    return new Set()
  }

  const trusted = new Set<string>()
  let count = 0
  for (const publisher of publishers) {
    count += 1
    if (!HEX64_RE.test(publisher)) {
      const place = `trustedPublishers[${count - 1}]`
      found.add('bundle.trusted_publisher_invalid', `${place} must be a 64-character lowercase hex string`, place)
      continue
    }
    trusted.add(publisher)
  }
  if (count === 0) found.add('bundle.trusted_publishers_missing', 'no trusted bundle publishers configured')
  return trusted
}

export function createSignedDeploymentBundle(
  policy: UseCaseDeploymentPolicy,
  options: CreateSignedDeploymentBundleOptions,
): SignedDeploymentBundle {
  // Each option is read once, in this order, so what is checked is what is
  // signed and held, and none is read once an earlier one is found at fault
  const id: unknown = options.id
  assertNonEmpty(id, 'id')
  const issuedAt: unknown = options.issuedAt
  assertSafeUnix(issuedAt, 'issuedAt')
  const expiresAt: unknown = options.expiresAt
  if (expiresAt !== undefined) {
    assertSafeUnix(expiresAt, 'expiresAt')
    if (expiresAt <= issuedAt) throw new Error('expiresAt must be greater than issuedAt')
  }
  const privateKey: unknown = options.privateKey
  assertHex64(privateKey, 'privateKey')
  const key = hexToBytes(privateKey)
  // Derived before the policy is read, so a key that is hex but no secret key,
  // such as zero, is found before the policy is
  const signer = bytesToHex(schnorr.getPublicKey(key))
  // Signed and handed back as JSON writes it, frozen, so the bundle holds what was signed
  const signed = signedPolicy(policy)

  const payload: DeploymentBundlePayload = {
    version: 1,
    type: DEPLOYMENT_BUNDLE_TYPE,
    ...(expiresAt === undefined ? {} : { expiresAt }),
    id,
    issuedAt,
    policy: signed,
    signer,
  }
  const signature = bytesToHex(schnorr.sign(deploymentBundleDigest(payload), key))

  return Object.freeze({
    ...payload,
    signature,
  })
}

export function verifySignedDeploymentBundle(
  given: SignedDeploymentBundle,
  options: VerifySignedDeploymentBundleOptions = {},
): SignedDeploymentBundleVerification {
  const found = new CodedErrors()
  // Undefined when the caller's now cannot be compared. Then nothing below is
  // compared against it, and the bundle fails for that instead.
  const now = verificationTime(options.now)
  if (now === undefined) found.add('verification.now_invalid', NOW_INVALID)
  const trustedPublishers = trustedPublisherSet(options.trustedPublishers, found)
  // A bundle is fetched, and what arrives can be anything. One that is not an
  // object reads as one with nothing in it, and so fails every check below.
  const bundle = (given !== null && typeof given === 'object' ? given : {}) as SignedDeploymentBundle

  if (bundle.version !== 1) found.add('bundle.version_invalid', 'bundle version must be 1')
  if (bundle.type !== DEPLOYMENT_BUNDLE_TYPE) found.add('bundle.type_invalid', `bundle type must be ${DEPLOYMENT_BUNDLE_TYPE}`)
  if (typeof bundle.id !== 'string' || bundle.id.trim() === '') found.add('bundle.id_invalid', 'bundle id must be non-empty')
  // Nothing below compares a date that is not a number, or tests a pattern
  // against a value that is not a string: either would first convert it, and
  // converting some objects throws
  const issuedAtValid = Number.isSafeInteger(bundle.issuedAt) && bundle.issuedAt >= 0
  if (!issuedAtValid) {
    found.add('bundle.issued_at_invalid', 'bundle issuedAt must be a non-negative Unix timestamp')
  }
  if (bundle.expiresAt !== undefined) {
    if (!Number.isSafeInteger(bundle.expiresAt) || bundle.expiresAt < 0) {
      found.add('bundle.expires_at_invalid', 'bundle expiresAt must be a non-negative Unix timestamp')
    } else if (issuedAtValid && bundle.expiresAt <= bundle.issuedAt) {
      found.add('bundle.expires_at_invalid', 'bundle expiresAt must be greater than issuedAt')
    } else if (now !== undefined && now > bundle.expiresAt) {
      found.add('bundle.expired', 'bundle is expired')
    }
  }
  if (now !== undefined && issuedAtValid && bundle.issuedAt > now) {
    found.add('bundle.issued_at_future', 'bundle issuedAt is in the future')
  }

  const signerShapeValid = matches(HEX64_RE, bundle.signer)
  const signatureShapeValid = matches(HEX128_RE, bundle.signature)
  if (!signerShapeValid) found.add('bundle.signer_invalid', 'bundle signer must be a 64-character lowercase hex string')
  if (!signatureShapeValid) found.add('bundle.signature_malformed', 'bundle signature must be a 128-character lowercase hex string')

  let signatureValid = false
  if (signerShapeValid && signatureShapeValid) {
    try {
      signatureValid = schnorr.verify(
        hexToBytes(bundle.signature),
        deploymentBundleDigest(payloadFromBundle(bundle)),
        hexToBytes(bundle.signer),
      )
    } catch {
      signatureValid = false
    }
    if (!signatureValid) found.add('bundle.signature_invalid', 'bundle signature is invalid')
  }

  const publisherTrusted = trustedPublishers.has(bundle.signer)
  if (!publisherTrusted && trustedPublishers.size > 0) {
    found.add('bundle.signer_untrusted', 'bundle signer is not trusted')
  }

  return {
    bundle: given,
    errors: found.errors,
    issues: found.issues,
    publisherTrusted,
    signatureValid,
    valid: found.length === 0,
  }
}

/**
 * The result for a policy that was not applied. Nothing in the policy is
 * checked: it is handed back as it was given, with the profile it names, and
 * no event is verified against it.
 */
function policyNotApplied(bundle: unknown): DeploymentPolicyVerification {
  const policy: unknown = bundle !== null && typeof bundle === 'object' ? (bundle as { policy?: unknown }).policy : undefined
  const profile: unknown = policy !== null && typeof policy === 'object' ? (policy as { profile?: unknown }).profile : undefined

  return {
    companionEvidence: Object.freeze({
      evidence: Object.freeze([]),
      errors: [],
      missingIds: Object.freeze([]),
      requirements: Object.freeze([]),
      valid: false,
    }),
    decision: 'reject',
    errors: [],
    issues: [],
    metrics: {},
    nostrSignatures: { checked: false, valid: false },
    policy: policy as UseCaseDeploymentPolicy,
    profileVerification: {
      valid: false,
      errors: [],
      issues: [],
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

export function verifyDeploymentBundle(
  events: EventTemplate | readonly EventTemplate[],
  bundle: SignedDeploymentBundle,
  options: VerifyDeploymentBundleOptions = {},
): DeploymentBundleVerification {
  const bundleVerification = verifySignedDeploymentBundle(bundle, options)
  // A policy is applied only from an authentic bundle. Anything else was
  // written by nobody the verifier knows: applying it would let that party
  // choose what is checked, and reading it would trust its shape. The result
  // is a rejection either way, for the reasons the bundle check has given.
  const deployment = isAuthenticBundle(bundleVerification)
    ? verifyDeploymentPolicy(events, bundle.policy, options)
    : policyNotApplied(bundle)
  // Both parts read the same now, and each reports one it cannot compare. The
  // errors are the issues' own messages, so the two lists cannot fall out of step.
  const issues = withoutRepeatedTimeIssue([
    ...issuesOf(bundleVerification),
    ...issuesOf(deployment),
  ])
  const errors = issues.map(issue => issue.message)

  return {
    bundle: bundleVerification,
    deployment,
    errors,
    issues,
    valid: bundleVerification.valid && deployment.valid,
  }
}
