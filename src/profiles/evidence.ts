import { verifySignedEvent } from '../signing.js'
import {
  canonicalAddressSubject,
  canonicalDomainSubject,
  canonicalNip05Subject,
  canonicalNpmPackageSubject,
  canonicalPackageDigestSubject,
} from './canonical.js'
import { withoutTrailingSlashes } from './trim.js'
import { hostReadsBack, readBackError, withQueryParameter } from './url.js'
import { fetchFollowingRedirects } from './redirects.js'
import type { PlatformFetch } from './redirects.js'
import { hostsMayNotReadBack } from './readback.js'
import { field, optionalField } from '../field.js'
import type { EventTemplate } from '../nip85/types.js'
import type { SignedEvent } from '../signing.js'
import type { CompanionEvidence, CompanionEvidenceRequirement } from './policy.js'

const HEX64_RE = /^[0-9a-f]{64}$/

export const PACKAGE_RELEASE_COMPANION_EVIDENCE_IDS = [
  'npm-provenance',
  'sbom',
  'vulnerability-feed',
] as const

export const NIP05_DOMAIN_COMPANION_EVIDENCE_IDS = [
  'nip05-resolution',
  'https-probe',
  'dns-owner-check',
] as const

export const LIST_LABELER_COMPANION_EVIDENCE_IDS = [
  'list-revision-fetch',
  'sample-review',
  'correction-channel',
] as const

export type PackageReleaseCompanionEvidenceId = typeof PACKAGE_RELEASE_COMPANION_EVIDENCE_IDS[number]
export type Nip05DomainCompanionEvidenceId = typeof NIP05_DOMAIN_COMPANION_EVIDENCE_IDS[number]
export type ListLabelerCompanionEvidenceId = typeof LIST_LABELER_COMPANION_EVIDENCE_IDS[number]

export interface CompanionEvidenceRequirementOptions {
  maxAgeSeconds?: number
  required?: boolean
}

export interface EvidenceFetchInit {
  body?: string
  headers?: Readonly<Record<string, string>>
  method?: string
  signal?: unknown
}

export interface EvidenceFetchResponse {
  ok: boolean
  status: number
  arrayBuffer(): Promise<ArrayBuffer>
  json(): Promise<unknown>
  text(): Promise<string>
}

/**
 * A fetch the caller gives the evidence helpers, which decides what it does
 * with a redirect. Where none is given, the helpers use the global fetch as
 * the library's own. On a platform whose URL parser may write a host in a
 * form it cannot read back, it is called with `redirect: 'manual'` and the
 * library follows each redirect itself, as the Fetch standard and the
 * platform's fetch follow one: twenty at most, with the method and body the
 * standard keeps, the body of each redirect it follows let go of. A redirect
 * whose Location is not a valid header value or does not parse, or that names
 * a scheme other than http or https, a URL with a user name or password, or a
 * host the URL parser does not give back as written fails the fetch, as a
 * twenty-first redirect does. A global fetch there that keeps a redirect from
 * its caller, as a browser's does, follows none: the redirect is read as a
 * failed answer, with status 0. A browser page given a Node `process`, as an
 * Electron or NW.js renderer can be, may be such a platform: give the page's
 * fetch as the fetch there to have it used as given, following redirects
 * itself. Elsewhere the global fetch is called as before and follows a
 * redirect itself. The NIP-05 document fetch asks for `redirect: 'manual'` on
 * every platform and follows no redirect it is handed: it reads one as a
 * failed answer, with the status the platform hands back, which is 0 in a
 * browser.
 */
export type EvidenceFetch = (input: string | URL, init?: EvidenceFetchInit) => Promise<EvidenceFetchResponse>

export interface NpmPackageVersionEvidence {
  dist?: {
    attestations?: {
      provenance?: {
        predicateType?: string
      }
      url?: string
    }
    integrity?: string
    shasum?: string
    tarball?: string
  }
  name: string
  provenance?: boolean | {
    verified?: boolean
  }
  version: string
}

export interface PackageArtefactDigestEvidence {
  algorithm: 'sha256' | 'sha512' | string
  digest: string
}

export interface SbomEvidence {
  format?: string
  packageName?: string
  subject?: string
  version?: string
}

export interface VulnerabilityFeedEvidence {
  critical?: number
  high?: number
  ok?: boolean
  subject?: string
  vulnerabilities?: readonly unknown[]
}

export interface FetchNpmPackageVersionEvidenceOptions {
  fetch?: EvidenceFetch
  registryUrl?: string
  /**
   * How long the fetch and the read of its body may take, in milliseconds,
   * before it fails: 30,000 unless set, `null` included. `Infinity` lifts the
   * deadline, a longer one than a timer can hold is held at the longest, and
   * any other value that is not a non-negative number, such as a number
   * written as a string, fails the fetch unmade. Where no `fetch` is given,
   * the request is made with the global fetch and aborted once the fetch
   * settles, which lets go of a body it did not read. A `fetch` given, the
   * global one included, is handed the signal, aborted only at the deadline,
   * and what it returns is left to it. A signal the platform's Request turns
   * away, as one from a global AbortController that is not its own, is not
   * handed on.
   */
  timeoutMs?: number
}

export interface FetchJsonSbomEvidenceOptions {
  fetch?: EvidenceFetch
  subject?: string
  /** As for {@link FetchNpmPackageVersionEvidenceOptions.timeoutMs} */
  timeoutMs?: number
}

export interface FetchOsvVulnerabilityReportOptions {
  fetch?: EvidenceFetch
  url?: string
  /** As for {@link FetchNpmPackageVersionEvidenceOptions.timeoutMs} */
  timeoutMs?: number
}

export interface VerifyPackageProvenanceContext {
  packageVersion: NpmPackageVersionEvidence
  subject: string
}

export interface CollectPackageReleaseCompanionEvidenceOptions {
  artefactDigest?: PackageArtefactDigestEvidence
  checkedAt?: number
  fetch?: EvidenceFetch
  fetchArtefactDigest?: boolean
  osv?: boolean | FetchOsvVulnerabilityReportOptions
  registryUrl?: string
  sbom?: SbomEvidence
  sbomUrl?: string
  subject: string
  /**
   * How long each fetch, check and given promise the collector waits on may
   * take, in milliseconds: 30,000 unless set, `null` included. One that takes
   * longer fails the evidence it was for. `Infinity` lifts the deadline, and
   * any other value that is not a non-negative number fails all the
   * evidence. An `osv` object's own `timeoutMs` is used for the OSV fetch,
   * and one that is not a deadline fails the vulnerability evidence alone.
   * The collector's waits run one after another.
   */
  timeoutMs?: number
  verifyProvenance?: (
    packageVersion: NpmPackageVersionEvidence,
    context: VerifyPackageProvenanceContext,
  ) => boolean | NpmPackageVersionEvidence['provenance'] | Promise<boolean | NpmPackageVersionEvidence['provenance']>
  vulnerabilityReport?: VulnerabilityFeedEvidence
}

export interface ResolvePackageReleaseCompanionEvidenceOptions {
  artefactDigest?: PackageArtefactDigestEvidence
  checkedAt?: number
  packageVersion: NpmPackageVersionEvidence
  sbom?: SbomEvidence
  subject: string
  vulnerabilityReport?: VulnerabilityFeedEvidence
}

export interface Nip05DocumentEvidence {
  names: Readonly<Record<string, string>>
}

export interface HttpsProbeEvidence {
  ok: boolean
  status?: number
  url?: string
}

export interface DnsOwnerCheckEvidence {
  domain: string
  matched: boolean
}

export interface ResolveNip05DomainCompanionEvidenceOptions {
  checkedAt?: number
  dnsOwnerCheck?: DnsOwnerCheckEvidence
  expectedPubkey?: string
  httpsProbe?: HttpsProbeEvidence
  nip05Document?: Nip05DocumentEvidence
  subject: string
}

export interface FetchNip05DocumentEvidenceOptions {
  fetch?: EvidenceFetch
  /** As for {@link FetchNpmPackageVersionEvidenceOptions.timeoutMs} */
  timeoutMs?: number
}

export interface ProbeHttpsServiceOptions {
  fetch?: EvidenceFetch
  method?: string
  /** As for {@link FetchNpmPackageVersionEvidenceOptions.timeoutMs}: a probe that fails reads as not ok */
  timeoutMs?: number
}

export interface CollectNip05DomainCompanionEvidenceOptions {
  checkedAt?: number
  checkDnsOwner?: (domain: string) => boolean | DnsOwnerCheckEvidence | Promise<boolean | DnsOwnerCheckEvidence>
  dnsOwnerCheck?: DnsOwnerCheckEvidence
  expectedPubkey?: string
  fetch?: EvidenceFetch
  httpsProbe?: HttpsProbeEvidence
  nip05Document?: Nip05DocumentEvidence
  subject: string
  /** As for {@link CollectPackageReleaseCompanionEvidenceOptions.timeoutMs} */
  timeoutMs?: number
}

export interface ListRevisionEvent extends EventTemplate {
  id?: string
  pubkey: string
  sig?: string
}

export interface SampleReviewEvidence {
  requiredItems?: number
  reviewedItems: number
}

export interface CorrectionChannelEvidence {
  reachable: boolean
  url: string
}

export interface ResolveListLabelerCompanionEvidenceOptions {
  checkedAt?: number
  correctionChannel?: CorrectionChannelEvidence
  listEvent?: ListRevisionEvent
  requireSignature?: boolean
  sampleReview?: SampleReviewEvidence
  subject: string
}

export type NostrRelayWebSocketListener = (event: { data?: unknown }) => void

export interface NostrRelayWebSocket {
  addEventListener(type: string, listener: NostrRelayWebSocketListener): void
  close(code?: number, reason?: string): void
  send(data: string): void
}

export interface NostrRelayWebSocketConstructor {
  new(url: string): NostrRelayWebSocket
}

export interface FetchAddressableEventFromRelayOptions {
  relayUrl: string
  subject: string
  /**
   * How long to wait on the relay, in milliseconds, before settling with what
   * it has sent: 10,000 unless set, `null` included. `Infinity` lifts the
   * deadline, and any other value that is not a non-negative number fails the
   * fetch unmade.
   */
  timeoutMs?: number
  WebSocket?: NostrRelayWebSocketConstructor
}

export interface ProbeCorrectionChannelOptions {
  fetch?: EvidenceFetch
  /** As for {@link FetchNpmPackageVersionEvidenceOptions.timeoutMs}: a probe that fails reads as unreachable */
  timeoutMs?: number
}

export interface CollectListLabelerCompanionEvidenceOptions {
  checkedAt?: number
  correctionChannel?: CorrectionChannelEvidence | string
  fetch?: EvidenceFetch
  listEvent?: ListRevisionEvent
  relayUrl?: string
  requireSignature?: boolean
  sampleReview?: SampleReviewEvidence
  subject: string
  /**
   * As for {@link CollectPackageReleaseCompanionEvidenceOptions.timeoutMs}, the
   * relay fetch included, which keeps the 10,000 it has always had unless set
   */
  timeoutMs?: number
  WebSocket?: NostrRelayWebSocketConstructor
}

interface NpmSubjectParts {
  digest?: PackageArtefactDigestEvidence
  packageSubject: string
  name: string
  version: string
}

interface Nip05SubjectParts {
  domain: string
  name?: string
}

interface AddressSubjectParts {
  dTag: string
  kind: number
  pubkey: string
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000)
}

function checkedAt(value: number | undefined): number {
  return value ?? nowSeconds()
}

function evidence(id: string, status: CompanionEvidence['status'], subject: string, checkedAtValue: number, summary: string): CompanionEvidence {
  return Object.freeze({
    checkedAt: checkedAtValue,
    id,
    status,
    subject,
    summary,
  })
}

function failedEvidence(ids: readonly string[], subject: string, checkedAtValue: number, summary: string): CompanionEvidence[] {
  return ids.map(id => evidence(id, 'fail', subject, checkedAtValue, summary))
}

function requirement(id: string, label: string, subject: string, options: CompanionEvidenceRequirementOptions = {}): CompanionEvidenceRequirement {
  return Object.freeze({
    id,
    label,
    expectedSubject: subject,
    maxAgeSeconds: field(options, 'maxAgeSeconds') as number | undefined ?? 300,
    required: field(options, 'required') as boolean | undefined ?? true,
  })
}

/** The fetch functions the library makes of the global one, for where no fetch is given */
const ownFetches = new WeakSet<object>()

/**
 * The library's own fetch: the global fetch, called as it is given the
 * request. On a platform whose URL parser may write a host it cannot read
 * back, it is not left to follow a redirect, which the library follows
 * itself, as the platform's fetch does. Where `follow` is false it is asked
 * not to follow one, on every platform, and a redirect it hands back is the
 * answer.
 */
function defaultFetch(follow = true): EvidenceFetch {
  const candidate = field(globalThis, 'fetch') as EvidenceFetch | undefined
  if (typeof candidate !== 'function') {
    throw new Error('fetch is not available; pass an EvidenceFetch implementation')
  }
  const platform: PlatformFetch = (input, init) => Reflect.apply(candidate, globalThis, [input, init]) as Promise<unknown>
  // A function the library makes itself, so no function of the caller's can
  // be the one marked as its own
  const own: EvidenceFetch = !follow || hostsMayNotReadBack()
    ? (input, init) => fetchFollowingRedirects(platform, input, init, follow) as ReturnType<EvidenceFetch>
    : (input, init) => Reflect.apply(candidate, globalThis, [input, init]) as ReturnType<EvidenceFetch>
  ownFetches.add(own)
  return own
}

/**
 * Whether a request made with this fetch is the library's own to close: one
 * made with the global fetch where no fetch is given. Any fetch given is the
 * caller's, the global one included, as it may keep, copy or pass on what it
 * returns: its requests are left to it, and told to stop only at the deadline.
 */
function ownRequest(fetch: EvidenceFetch): boolean {
  return ownFetches.has(fetch)
}

/** How long anything a resolver or collector waits on may take, unless the caller says otherwise */
const DEFAULT_TIMEOUT_MS = 30_000
/** The relay fetch's own default, which it has always had */
const RELAY_TIMEOUT_MS = 10_000
/** The longest a timer can be set for */
const LONGEST_TIMER_MS = 2_147_483_647
const TIMEOUT_INVALID = 'timeoutMs must be a non-negative number'

/**
 * The deadline in milliseconds, or none. Left out, or null, it is the default,
 * as the relay fetch has always read it. Infinity lifts it, and a longer one
 * than a timer can be set for is held at the longest. Any other value that is
 * not a non-negative number is an error: a timer set with a word, NaN or a
 * negative number fires at once.
 */
function deadlineFrom(value: unknown, fallback = DEFAULT_TIMEOUT_MS): { ms?: number, problem?: string } {
  if (value === undefined || value === null) return { ms: fallback }
  if (typeof value !== 'number' || Number.isNaN(value) || value < 0) return { problem: TIMEOUT_INVALID }
  if (value === Infinity) return {}
  return { ms: Math.min(value, LONGEST_TIMER_MS) }
}

/**
 * Waits on work done outside the library: a fetch and the read of its body, a
 * check the caller supplied, or a value the caller gave as a promise. It
 * settles by the deadline whatever the work does. Work that takes longer is
 * abandoned, told so through the signal where it takes one, and fails with an
 * error that names it. What the work does after that is ignored, a late
 * failure included. A request that is the library's own is aborted through
 * the same signal once the work settles, which lets go of a body not read.
 */
function withinDeadline<T>(
  what: string,
  timeoutMs: unknown,
  work: (signal: unknown) => T | PromiseLike<T>,
  closeOnSettle = false,
): Promise<T> {
  const deadline = deadlineFrom(timeoutMs)
  if (field(deadline, 'problem') !== undefined) return Promise.reject(new Error(field(deadline, 'problem') as string))
  const Controller = field(globalThis, 'AbortController') as (new () => { abort(): void, signal: unknown }) | undefined
  const controller = typeof Controller === 'function' ? new Controller() : undefined
  // A listener the caller's fetch puts on the signal runs when it is aborted,
  // and one that throws is raised by the platform, not here: the signal a
  // caller's fetch is handed is aborted only at the deadline
  const abandon = () => {
    try {
      controller?.abort()
    } catch {
      // Telling the work to stop is best-effort
    }
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false
    const timer = field(deadline, 'ms') === undefined
      ? undefined
      : setTimeout(() => {
          if (settled) return
          settled = true
          abandon()
          reject(new Error(`${what} did not answer within ${field(deadline, 'ms') as number} ms`))
        }, field(deadline, 'ms') as number)
    const finish = (settle: () => void) => {
      if (settled) return
      settled = true
      if (timer !== undefined) clearTimeout(timer)
      if (closeOnSettle) abandon()
      settle()
    }
    // Started inside a promise, so work that throws at once settles this at
    // once, its timer cleared, as work that fails does
    new Promise<T>(started => started(work(signalForFetch(optionalField(controller, 'signal'))))).then(
      value => finish(() => resolve(value)),
      (error: unknown) => finish(() => reject(error)),
    )
  })
}

/**
 * The signal as a fetch can take it, or none. A global AbortController that is
 * not the platform's own, as some test environments install, makes a signal
 * the platform's fetch turns away, so one the platform's Request does not take
 * is not handed on: a fetch that would have refused it then runs without one.
 */
function signalForFetch(signal: unknown): unknown {
  const RequestClass = field(globalThis, 'Request') as (new (input: string, init: { signal: unknown }) => unknown) | undefined
  if (signal === undefined || typeof RequestClass !== 'function') return signal
  try {
    new RequestClass('http://localhost/', { signal })
    return signal
  } catch {
    return undefined
  }
}

/** The request as given, with the signal that tells it to stop where there is one */
function withSignal(init: EvidenceFetchInit, signal: unknown): EvidenceFetchInit {
  return signal === undefined ? init : { ...init, signal }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

function provenanceValue(value: unknown): NpmPackageVersionEvidence['provenance'] | undefined {
  if (typeof value === 'boolean') return value
  const provenance = record(value)
  if (provenance === undefined) return undefined
  const verified = field(provenance, 'verified')
  return typeof verified === 'boolean' ? { verified } : undefined
}

function npmAttestationProvenanceValue(value: unknown): NpmPackageVersionEvidence['provenance'] | undefined {
  const attestations = record(value)
  const provenance = record(optionalField(attestations, 'provenance'))
  const predicateType = stringValue(optionalField(provenance, 'predicateType'))
  const url = stringValue(optionalField(attestations, 'url'))
  if (predicateType === undefined || url === undefined) return undefined
  return {
    verified: predicateType.startsWith('https://slsa.dev/provenance/'),
  }
}

function parseNpmPackageSubject(subject: string): NpmSubjectParts {
  let packageSubject = subject
  let digest: PackageArtefactDigestEvidence | undefined

  if (subject.startsWith('package-digest:')) {
    const rest = subject.slice('package-digest:'.length)
    const digestSeparator = rest.lastIndexOf(':')
    const algorithmSeparator = rest.lastIndexOf(':', digestSeparator - 1)
    if (digestSeparator <= 0 || algorithmSeparator <= 0) {
      throw new Error('package digest subject must include package, algorithm, and digest')
    }
    packageSubject = rest.slice(0, algorithmSeparator)
    digest = {
      algorithm: rest.slice(algorithmSeparator + 1, digestSeparator),
      digest: rest.slice(digestSeparator + 1),
    }
  }

  if (!packageSubject.startsWith('npm:')) {
    throw new Error('package subject must be npm:package@version or package-digest:npm:package@version:algorithm:digest')
  }
  const spec = packageSubject.slice('npm:'.length)
  const versionSeparator = spec.lastIndexOf('@')
  if (versionSeparator <= 0 || versionSeparator === spec.length - 1) {
    throw new Error('package subject must include name and version')
  }
  const name = spec.slice(0, versionSeparator)
  const version = spec.slice(versionSeparator + 1)
  const canonicalPackageSubject = canonicalNpmPackageSubject(name, version)
  if (canonicalPackageSubject !== packageSubject) {
    throw new Error('package subject is not canonical')
  }
  if (digest !== undefined && canonicalPackageDigestSubject('npm', name, version, digest.algorithm, digest.digest) !== subject) {
    throw new Error('package digest subject is not canonical')
  }

  return {
    ...(digest === undefined ? {} : { digest }),
    packageSubject,
    name,
    version,
  }
}

function packageVersionEvidenceFromJson(value: unknown, expectedName: string, expectedVersion: string): NpmPackageVersionEvidence {
  const metadata = record(value)
  if (metadata === undefined) throw new Error('npm registry response must be an object')
  const versions = record(field(metadata, 'versions'))
  const candidate = versions === undefined ? metadata : record(field(versions, expectedVersion))
  if (candidate === undefined) {
    throw new Error(`npm registry response does not include ${expectedName}@${expectedVersion}`)
  }

  const name = stringValue(field(candidate, 'name'))
  const version = stringValue(field(candidate, 'version'))
  if (name === undefined || version === undefined) {
    throw new Error('npm package version metadata must include name and version')
  }

  const dist = record(field(candidate, 'dist'))
  const attestations = record(optionalField(dist, 'attestations'))
  const attestationProvenance = record(optionalField(attestations, 'provenance'))
  const attestationPredicateType = stringValue(optionalField(attestationProvenance, 'predicateType'))
  const attestationUrl = stringValue(optionalField(attestations, 'url'))
  const provenance = provenanceValue(field(candidate, 'provenance')) ?? npmAttestationProvenanceValue(attestations)
  return {
    ...(dist === undefined
      ? {}
      : {
          dist: {
            ...(attestations === undefined
              ? {}
              : {
                  attestations: {
                    ...(attestationProvenance === undefined
                      ? {}
                      : {
                          provenance: {
                            ...(attestationPredicateType === undefined ? {} : { predicateType: attestationPredicateType }),
                          },
                        }),
                    ...(attestationUrl === undefined ? {} : { url: attestationUrl }),
                  },
                }),
            ...(stringValue(field(dist, 'integrity')) === undefined ? {} : { integrity: stringValue(field(dist, 'integrity')) }),
            ...(stringValue(field(dist, 'shasum')) === undefined ? {} : { shasum: stringValue(field(dist, 'shasum')) }),
            ...(stringValue(field(dist, 'tarball')) === undefined ? {} : { tarball: stringValue(field(dist, 'tarball')) }),
          },
        }),
    name,
    ...(provenance === undefined ? {} : { provenance }),
    version,
  }
}

function npmRegistryPackageUrl(registryUrl: string, name: string): string {
  const base = withoutTrailingSlashes(registryUrl)
  return `${base}/${encodeURIComponent(name)}`
}

export async function fetchNpmPackageVersionEvidence(
  name: string,
  version: string,
  options: FetchNpmPackageVersionEvidenceOptions = {},
): Promise<NpmPackageVersionEvidence> {
  const packageSubject = canonicalNpmPackageSubject(name, version)
  const subject = parseNpmPackageSubject(packageSubject)
  const fetch = field(options, 'fetch') as EvidenceFetch | undefined ?? defaultFetch()
  const url = npmRegistryPackageUrl(field(options, 'registryUrl') as string | undefined ?? 'https://registry.npmjs.org', subject.name)
  const body = await withinDeadline('npm registry', field(options, 'timeoutMs'), async (signal) => {
    const response = await fetch(url, withSignal({ method: 'GET' }, signal))
    if (!field(response, 'ok')) {
      throw new Error(`npm registry returned HTTP ${field(response, 'status') as number} for ${subject.name}`)
    }
    return response.json()
  }, ownRequest(fetch))
  return packageVersionEvidenceFromJson(body, subject.name, subject.version)
}

function normaliseSbomFromSpdx(value: Record<string, unknown>, subject?: string): SbomEvidence | undefined {
  const packages = Array.isArray(field(value, 'packages')) ? field(value, 'packages') as unknown[] : []
  const firstPackage = record(packages.find(item => record(item) !== undefined))
  const packageName = stringValue(optionalField(firstPackage, 'name')) ?? stringValue(field(value, 'name'))
  const declaredSubject = subject ?? stringValue(field(value, 'subject'))
  const version = stringValue(optionalField(firstPackage, 'versionInfo')) ?? stringValue(field(value, 'versionInfo'))

  if (packageName === undefined && version === undefined && declaredSubject === undefined) return undefined
  return {
    format: 'spdx',
    ...(packageName === undefined ? {} : { packageName }),
    ...(declaredSubject === undefined ? {} : { subject: declaredSubject }),
    ...(version === undefined ? {} : { version }),
  }
}

function normaliseSbomFromCycloneDx(value: Record<string, unknown>, subject?: string): SbomEvidence | undefined {
  const metadata = record(field(value, 'metadata'))
  const component = record(optionalField(metadata, 'component'))
  const packageName = stringValue(optionalField(component, 'name'))
  const declaredSubject = subject ?? stringValue(field(value, 'subject'))
  const version = stringValue(optionalField(component, 'version'))

  if (packageName === undefined && version === undefined && declaredSubject === undefined) return undefined
  return {
    format: 'cyclonedx',
    ...(packageName === undefined ? {} : { packageName }),
    ...(declaredSubject === undefined ? {} : { subject: declaredSubject }),
    ...(version === undefined ? {} : { version }),
  }
}

export function normaliseSbomEvidence(value: unknown, subject?: string): SbomEvidence {
  const sbom = record(value)
  if (sbom === undefined) throw new Error('SBOM must be a JSON object')

  const bomFormat = stringValue(field(sbom, 'bomFormat'))?.toLowerCase()
  const spdxVersion = stringValue(field(sbom, 'spdxVersion'))
  const evidence = bomFormat === 'cyclonedx'
    ? normaliseSbomFromCycloneDx(sbom, subject)
    : spdxVersion !== undefined || Array.isArray(field(sbom, 'packages'))
      ? normaliseSbomFromSpdx(sbom, subject)
      : undefined

  if (evidence === undefined) {
    throw new Error('SBOM format is not recognised as SPDX or CycloneDX')
  }
  return evidence
}

export async function fetchJsonSbomEvidence(
  url: string,
  options: FetchJsonSbomEvidenceOptions = {},
): Promise<SbomEvidence> {
  const fetch = field(options, 'fetch') as EvidenceFetch | undefined ?? defaultFetch()
  const body = await withinDeadline('SBOM fetch', field(options, 'timeoutMs'), async (signal) => {
    const response = await fetch(url, withSignal({ method: 'GET' }, signal))
    if (!field(response, 'ok')) {
      throw new Error(`SBOM fetch returned HTTP ${field(response, 'status') as number}`)
    }
    return response.json()
  }, ownRequest(fetch))
  return normaliseSbomEvidence(body, field(options, 'subject') as string | undefined)
}

function osvSeverity(value: unknown): 'critical' | 'high' | undefined {
  const text = typeof value === 'string' ? value.toLowerCase() : ''
  if (text.includes('critical')) return 'critical'
  if (text.includes('high')) return 'high'
  return undefined
}

function osvVulnerabilitySeverity(value: unknown): 'critical' | 'high' | undefined {
  const vuln = record(value)
  if (vuln === undefined) return undefined
  const databaseSpecific = record(field(vuln, 'database_specific'))
  const direct = osvSeverity(optionalField(databaseSpecific, 'severity'))
  if (direct !== undefined) return direct
  const severity = Array.isArray(field(vuln, 'severity')) ? field(vuln, 'severity') as unknown[] : []
  for (const item of severity) {
    const severityItem = record(item)
    const parsed = osvSeverity(optionalField(severityItem, 'score')) ?? osvSeverity(optionalField(severityItem, 'type'))
    if (parsed !== undefined) return parsed
  }
  return undefined
}

export async function fetchOsvVulnerabilityReport(
  subject: string,
  options: FetchOsvVulnerabilityReportOptions = {},
): Promise<VulnerabilityFeedEvidence> {
  const npmSubject = parseNpmPackageSubject(subject)
  const fetch = field(options, 'fetch') as EvidenceFetch | undefined ?? defaultFetch()
  const answer = await withinDeadline('OSV', field(options, 'timeoutMs'), async (signal) => {
    const response = await fetch(field(options, 'url') as string | undefined ?? 'https://api.osv.dev/v1/query', withSignal({
      body: JSON.stringify({
        package: {
          ecosystem: 'npm',
          name: npmSubject.name,
        },
        version: npmSubject.version,
      }),
      headers: { 'content-type': 'application/json' },
      method: 'POST',
    }, signal))
    if (!field(response, 'ok')) {
      throw new Error(`OSV returned HTTP ${field(response, 'status') as number}`)
    }
    return response.json()
  }, ownRequest(fetch))

  // OSV answers {} for a clean package and { vulns: [...] } otherwise. A body
  // that is neither is not an answer, so it is not read as a clean one
  const body = record(answer)
  if (body === undefined) throw new Error('OSV returned a body that is not a JSON object')
  if (field(body, 'vulns') !== undefined && !Array.isArray(field(body, 'vulns'))) throw new Error('OSV returned vulns that are not a list')
  const vulnerabilities: unknown[] = Array.isArray(field(body, 'vulns')) ? field(body, 'vulns') as unknown[] : []
  const high = vulnerabilities.filter(item => osvVulnerabilitySeverity(item) === 'high').length
  const critical = vulnerabilities.filter(item => osvVulnerabilitySeverity(item) === 'critical').length
  return {
    critical,
    high,
    ok: vulnerabilities.length === 0,
    subject,
    vulnerabilities,
  }
}

function digestAlgorithmName(algorithm: string): string {
  switch (algorithm.toLowerCase()) {
    case 'sha256':
      return 'SHA-256'
    case 'sha512':
      return 'SHA-512'
    default:
      throw new Error('package artefact digest supports sha256 and sha512')
  }
}

function bytesToLowerHex(bytes: Uint8Array): string {
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

type SubtleDigest = { digest(name: string, data: ArrayBuffer): Promise<ArrayBuffer> }

async function digestHex(algorithm: string, buffer: ArrayBuffer): Promise<string> {
  const cryptoApi = field(globalThis, 'crypto') as { subtle?: SubtleDigest } | undefined
  if (optionalField(cryptoApi, 'subtle') === undefined) {
    throw new Error('WebCrypto subtle.digest is not available')
  }
  const digest = await (field(cryptoApi, 'subtle') as SubtleDigest).digest(digestAlgorithmName(algorithm), buffer)
  return bytesToLowerHex(new Uint8Array(digest))
}

async function fetchPackageArtefactDigest(
  tarballUrl: string | undefined,
  algorithm: string,
  fetch: EvidenceFetch,
  timeoutMs: unknown,
): Promise<PackageArtefactDigestEvidence | undefined> {
  if (tarballUrl === undefined) return undefined
  const bytes = await withinDeadline('package artefact fetch', timeoutMs, async (signal) => {
    const response = await fetch(tarballUrl, withSignal({ method: 'GET' }, signal))
    if (!field(response, 'ok')) {
      throw new Error(`package artefact fetch returned HTTP ${field(response, 'status') as number}`)
    }
    return response.arrayBuffer()
  }, ownRequest(fetch))
  return {
    algorithm,
    digest: await digestHex(algorithm, bytes),
  }
}

export async function collectPackageReleaseCompanionEvidence(
  options: CollectPackageReleaseCompanionEvidenceOptions,
): Promise<CompanionEvidence[]> {
  const givenSbom = given(field(options, 'sbom') as SbomEvidence | undefined)
  const givenReport = given(field(options, 'vulnerabilityReport') as VulnerabilityFeedEvidence | undefined)
  const givenDigest = given(field(options, 'artefactDigest') as PackageArtefactDigestEvidence | undefined)
  const at = checkedAt(field(options, 'checkedAt') as number | undefined)
  let subject: NpmSubjectParts
  try {
    subject = parseNpmPackageSubject(field(options, 'subject') as string)
  } catch (error) {
    const summary = error instanceof Error ? error.message : 'package subject is invalid'
    return failedEvidence(PACKAGE_RELEASE_COMPANION_EVIDENCE_IDS, field(options, 'subject') as string, at, summary)
  }
  // Each fetch, check and given promise below is waited on until the deadline
  const timeoutMs = field(options, 'timeoutMs') as number | undefined
  const deadline = deadlineFrom(timeoutMs)
  if (field(deadline, 'problem') !== undefined) {
    return failedEvidence(PACKAGE_RELEASE_COMPANION_EVIDENCE_IDS, field(options, 'subject') as string, at, field(deadline, 'problem') as string)
  }

  const fetch = field(options, 'fetch') as EvidenceFetch | undefined ?? defaultFetch()
  let packageVersion: NpmPackageVersionEvidence
  try {
    packageVersion = await fetchNpmPackageVersionEvidence(subject.name, subject.version, {
      fetch,
      registryUrl: field(options, 'registryUrl') as string | undefined,
      timeoutMs,
    })
  } catch (error) {
    const summary = error instanceof Error ? error.message : 'npm registry metadata fetch failed'
    return failedEvidence(PACKAGE_RELEASE_COMPANION_EVIDENCE_IDS, field(options, 'subject') as string, at, summary)
  }

  if (field(options, 'verifyProvenance') !== undefined) {
    // The caller's check can throw or reject, as a real one does on a failed
    // attestation, or not settle: each fails the provenance evidence, and only that
    let provenance: NpmPackageVersionEvidence['provenance']
    const checked = packageVersion
    try {
      provenance = await withinDeadline('provenance check', timeoutMs, () => options.verifyProvenance!(checked, {
        packageVersion: checked,
        subject: field(options, 'subject') as string,
      }))
    } catch {
      provenance = undefined
    }
    packageVersion = {
      ...packageVersion,
      provenance,
    }
  }

  let sbom = field(options, 'sbom') === undefined ? undefined : (await givenWithin(givenSbom, timeoutMs)).value
  // Each fallback is for an observation not given. One given that rejects or
  // comes to nothing fails the evidence it was for, and is never fetched over
  if (field(options, 'sbom') === undefined && field(options, 'sbomUrl') !== undefined) {
    try {
      sbom = await fetchJsonSbomEvidence(field(options, 'sbomUrl') as string, {
        fetch,
        timeoutMs,
      })
    } catch {
      sbom = undefined
    }
  }

  let vulnerabilityReport = field(options, 'vulnerabilityReport') === undefined
    ? undefined
    : (await givenWithin(givenReport, timeoutMs)).value
  if (field(options, 'vulnerabilityReport') === undefined && field(options, 'osv') !== undefined && field(options, 'osv') !== false) {
    try {
      // Read as a copy, as before, and its own deadline used where it sets one
      const osv: FetchOsvVulnerabilityReportOptions = { ...(typeof field(options, 'osv') === 'object' ? field(options, 'osv') as FetchOsvVulnerabilityReportOptions : {}) }
      vulnerabilityReport = await fetchOsvVulnerabilityReport(field(options, 'subject') as string, {
        ...osv,
        fetch,
        timeoutMs: field(osv, 'timeoutMs') as number | undefined ?? timeoutMs,
      })
    } catch {
      vulnerabilityReport = undefined
    }
  }

  let artefactDigest = field(options, 'artefactDigest') === undefined ? undefined : (await givenWithin(givenDigest, timeoutMs)).value
  if (field(options, 'artefactDigest') === undefined && field(options, 'fetchArtefactDigest') === true && field(subject, 'digest') !== undefined) {
    try {
      artefactDigest = await fetchPackageArtefactDigest(optionalField(field(packageVersion, 'dist'), 'tarball') as string | undefined, (field(subject, 'digest') as PackageArtefactDigestEvidence).algorithm, fetch, timeoutMs)
    } catch {
      artefactDigest = undefined
    }
  }

  return resolvePackageReleaseCompanionEvidence({
    artefactDigest,
    checkedAt: at,
    packageVersion,
    sbom,
    subject: field(options, 'subject') as string,
    vulnerabilityReport,
  })
}

/**
 * Whether a check of fetched observations passes. They come from a registry,
 * a web server or a relay, so one that is malformed fails the check that
 * reads it, and that check only, rather than throw.
 */
function passes(check: () => boolean): boolean {
  try {
    return check() === true
  } catch {
    return false
  }
}

/**
 * An observation a caller gave a collector, as given. A real promise, which a
 * caller can pass by leaving out an await, is awaited as before, from any
 * realm and as a subclass too, and one that rejects reads as no observation.
 * It is read through the built-in then, which throws at once for anything
 * that is not a real promise and never calls a then method of the value's
 * own. Anything else is used as it is. The value comes back in a box, as a
 * promise that resolved to it directly would read its then method. Called
 * before a collector can return early, so a promise that rejects is always
 * handled.
 */
function given<T>(value: T): Promise<{ value: T | undefined }> {
  return new Promise((resolve) => {
    try {
      Promise.prototype.then.call(
        value,
        (settled: unknown) => resolve({ value: settled as T }),
        () => resolve({ value: undefined }),
      )
    } catch {
      resolve({ value })
    }
  })
}

/** What {@link given} read, waited on until the deadline. One still unsettled then is none. */
function givenWithin<T>(read: Promise<{ value: T | undefined }>, timeoutMs: unknown): Promise<{ value: T | undefined }> {
  return withinDeadline('a given observation', timeoutMs, () => read).catch(() => ({ value: undefined }))
}

/** A count of findings that is absent or zero; anything else is not none */
function noneFound(count: unknown): boolean {
  return count === undefined || count === 0
}

function provenanceVerified(value: NpmPackageVersionEvidence['provenance']): boolean {
  return value === true || (typeof value === 'object' && value !== null && field(value, 'verified') === true)
}

function packageVersionMatches(subject: NpmSubjectParts, version: NpmPackageVersionEvidence): boolean {
  try {
    return canonicalNpmPackageSubject(field(version, 'name') as string, field(version, 'version') as string) === subject.packageSubject
  } catch {
    return false
  }
}

function packageDigestMatches(subject: NpmSubjectParts, digest: PackageArtefactDigestEvidence | undefined): boolean {
  if (field(subject, 'digest') === undefined) return true
  if (digest === undefined) return false
  try {
    return canonicalPackageDigestSubject('npm', subject.name, subject.version, field(digest, 'algorithm') as string, field(digest, 'digest') as string)
      === `package-digest:${subject.packageSubject}:${(field(subject, 'digest') as PackageArtefactDigestEvidence).algorithm}:${(field(subject, 'digest') as PackageArtefactDigestEvidence).digest}`
  } catch {
    return false
  }
}

function packageDigestSubject(subject: NpmSubjectParts): string | undefined {
  if (field(subject, 'digest') === undefined) return undefined
  return `package-digest:${subject.packageSubject}:${(field(subject, 'digest') as PackageArtefactDigestEvidence).algorithm}:${(field(subject, 'digest') as PackageArtefactDigestEvidence).digest}`
}

function sbomMatches(subject: NpmSubjectParts, sbom: SbomEvidence | undefined): boolean {
  if (sbom === undefined) return false
  const digestSubject = packageDigestSubject(subject)
  if (field(sbom, 'subject') !== undefined) {
    return digestSubject === undefined
      ? field(sbom, 'subject') === subject.packageSubject
      : field(sbom, 'subject') === digestSubject
  }
  if (digestSubject !== undefined) return false
  if (field(sbom, 'packageName') === undefined || field(sbom, 'version') === undefined) return false
  try {
    return canonicalNpmPackageSubject(field(sbom, 'packageName') as string, field(sbom, 'version') as string) === subject.packageSubject
  } catch {
    return false
  }
}

function vulnerabilityReportMatches(subject: NpmSubjectParts, report: VulnerabilityFeedEvidence | undefined): boolean {
  if (report === undefined) return false
  const digestSubject = packageDigestSubject(subject)
  if (field(report, 'subject') === undefined) return false
  if (field(report, 'subject') !== subject.packageSubject && field(report, 'subject') !== digestSubject) {
    return false
  }
  // A report is clean only as written: no ok that is not true, no count but
  // zero, and no findings listed. Anything malformed is not a clean report.
  if (field(report, 'ok') !== undefined && field(report, 'ok') !== true) return false
  if (!noneFound(field(report, 'critical')) || !noneFound(field(report, 'high'))) return false
  if (field(report, 'vulnerabilities') !== undefined
    && !(Array.isArray(field(report, 'vulnerabilities')) && (field(report, 'vulnerabilities') as unknown[]).length === 0)) return false
  return true
}

export function packageReleaseCompanionEvidenceRequirements(
  subject: string,
  options: CompanionEvidenceRequirementOptions = {},
): CompanionEvidenceRequirement[] {
  return [
    requirement('npm-provenance', 'npm provenance statement', subject, options),
    requirement('sbom', 'software bill of materials', subject, options),
    requirement('vulnerability-feed', 'vulnerability feed check', subject, options),
  ]
}

export function resolvePackageReleaseCompanionEvidence(
  options: ResolvePackageReleaseCompanionEvidenceOptions,
): CompanionEvidence[] {
  const at = checkedAt(field(options, 'checkedAt') as number | undefined)
  let subject: NpmSubjectParts
  try {
    subject = parseNpmPackageSubject(field(options, 'subject') as string)
  } catch (error) {
    const summary = error instanceof Error ? error.message : 'package subject is invalid'
    return PACKAGE_RELEASE_COMPANION_EVIDENCE_IDS.map(id => evidence(id, 'fail', field(options, 'subject') as string, at, summary))
  }

  const versionMatches = passes(() => packageVersionMatches(subject, field(options, 'packageVersion') as NpmPackageVersionEvidence))
  const digestMatches = passes(() => packageDigestMatches(subject, field(options, 'artefactDigest') as PackageArtefactDigestEvidence | undefined))
  const provenancePasses = versionMatches
    && digestMatches
    // A digest the registry states is a string that is not empty once
    // trimmed; anything else states none
    && passes(() => provenanceVerified(field(field(options, 'packageVersion'), 'provenance') as NpmPackageVersionEvidence['provenance'])
      && (statesDigest(optionalField(field(field(options, 'packageVersion'), 'dist'), 'integrity'))
        || statesDigest(optionalField(field(field(options, 'packageVersion'), 'dist'), 'shasum'))))
  const sbomPasses = versionMatches && passes(() => sbomMatches(subject, field(options, 'sbom') as SbomEvidence | undefined))
  const vulnerabilityPasses = versionMatches && passes(() => vulnerabilityReportMatches(subject, field(options, 'vulnerabilityReport') as VulnerabilityFeedEvidence | undefined))

  return [
    evidence(
      'npm-provenance',
      provenancePasses ? 'pass' : 'fail',
      field(options, 'subject') as string,
      at,
      provenancePasses
        ? 'npm package metadata, artefact digest, and provenance statement match the reviewed subject'
        : 'npm provenance evidence is missing, failed, or for a different subject',
    ),
    evidence(
      'sbom',
      sbomPasses ? 'pass' : 'fail',
      field(options, 'subject') as string,
      at,
      sbomPasses
        ? 'SBOM metadata matches the reviewed package subject'
        : 'SBOM evidence is missing or for a different subject',
    ),
    evidence(
      'vulnerability-feed',
      vulnerabilityPasses ? 'pass' : 'fail',
      field(options, 'subject') as string,
      at,
      vulnerabilityPasses
        ? 'vulnerability feed reports no high or critical findings for the reviewed subject'
        : 'vulnerability feed evidence is missing, unsafe, or for a different subject',
    ),
  ]
}

function parseNip05Subject(subject: string): Nip05SubjectParts {
  if (subject.startsWith('nip05:')) {
    const canonical = canonicalNip05Subject(subject)
    const [name, domain] = canonical.slice('nip05:'.length).split('@')
    return { name, domain }
  }
  if (subject.startsWith('domain:')) {
    return { domain: canonicalDomainSubject(subject).slice('domain:'.length) }
  }
  throw new Error('subject must be nip05:name@domain or domain:host')
}

function nip05DocumentUrl(subject: Nip05SubjectParts): string {
  if (field(subject, 'name') === undefined) throw new Error('NIP-05 document fetch requires a nip05:name@domain subject')
  const url = new URL(`https://${subject.domain}/.well-known/nostr.json`)
  // Written from the parsed URL's parts, which are only read
  if (!hostReadsBack(url.protocol, url.hostname)) throw new Error('nip05 subject must have a valid hostname')
  return withQueryParameter(url, 'name', field(subject, 'name') as string)
}

function httpsProbeUrl(subject: Nip05SubjectParts): string {
  return field(subject, 'name') === undefined ? `https://${subject.domain}/` : nip05DocumentUrl(subject)
}

function nip05DocumentFromJson(value: unknown): Nip05DocumentEvidence {
  const document = record(value)
  const names = record(optionalField(document, 'names'))
  if (names === undefined) throw new Error('NIP-05 document must include a names object')
  const resolved: Record<string, string> = {}
  for (const [name, pubkey] of Object.entries(names)) {
    if (typeof pubkey === 'string') resolved[name] = pubkey
  }
  return { names: resolved }
}

export async function fetchNip05DocumentEvidence(
  subject: string,
  options: FetchNip05DocumentEvidenceOptions = {},
): Promise<Nip05DocumentEvidence> {
  const parsed = parseNip05Subject(subject)
  // The library's own fetch asks the platform not to follow a redirect from
  // the document's endpoint, and follows none it is handed
  const fetch = field(options, 'fetch') as EvidenceFetch | undefined ?? defaultFetch(false)
  const url = nip05DocumentUrl(parsed)
  const body = await withinDeadline('NIP-05 document', field(options, 'timeoutMs'), async (signal) => {
    const response = await fetch(url, withSignal({ method: 'GET' }, signal))
    if (!field(response, 'ok')) {
      throw new Error(`NIP-05 document returned HTTP ${field(response, 'status') as number}`)
    }
    return response.json()
  }, ownRequest(fetch))
  return nip05DocumentFromJson(body)
}

export async function probeHttpsService(
  subject: string,
  options: ProbeHttpsServiceOptions = {},
): Promise<HttpsProbeEvidence> {
  let url: string
  try {
    url = httpsProbeUrl(parseNip05Subject(subject))
  } catch {
    // Never fetch the raw subject: it may be attacker-controlled (SSRF)
    return { ok: false }
  }
  try {
    const fetch = field(options, 'fetch') as EvidenceFetch | undefined ?? defaultFetch()
    const response = await withinDeadline('HTTPS probe', field(options, 'timeoutMs'), async (signal) => {
      const answer = await fetch(url, withSignal({ method: field(options, 'method') as string | undefined ?? 'GET' }, signal))
      return answer
    }, ownRequest(fetch))
    return {
      ok: field(response, 'ok') as boolean,
      status: field(response, 'status') as number | undefined,
      url,
    }
  } catch {
    return { ok: false, url }
  }
}

/** Whether the value states a digest: a string that is not empty once trimmed */
function statesDigest(value: unknown): boolean {
  return typeof value === 'string' && value.trim() !== ''
}

/**
 * The host of an https URL, read once, in lower case and without one trailing
 * dot; none for a URL of another scheme. The URL parser reads anything as a
 * string first, so a list of one URL would read as that URL: only a string is
 * read.
 */
function httpsHostFromUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' ? parsed.hostname.toLowerCase().replace(/\.$/, '') : undefined
  } catch {
    return undefined
  }
}

export function nip05DomainCompanionEvidenceRequirements(
  subject: string,
  options: CompanionEvidenceRequirementOptions = {},
): CompanionEvidenceRequirement[] {
  return [
    requirement('nip05-resolution', 'NIP-05 resolution', subject, options),
    requirement('https-probe', 'HTTPS service probe', subject, options),
    requirement('dns-owner-check', 'DNS owner check', subject, options),
  ]
}

export async function collectNip05DomainCompanionEvidence(
  options: CollectNip05DomainCompanionEvidenceOptions,
): Promise<CompanionEvidence[]> {
  const givenDocumentPromise = given(field(options, 'nip05Document') as Nip05DocumentEvidence | undefined)
  const givenProbePromise = given(field(options, 'httpsProbe') as HttpsProbeEvidence | undefined)
  const givenDnsPromise = given(field(options, 'dnsOwnerCheck') as DnsOwnerCheckEvidence | undefined)
  const at = checkedAt(field(options, 'checkedAt') as number | undefined)
  let subject: Nip05SubjectParts
  try {
    subject = parseNip05Subject(field(options, 'subject') as string)
  } catch (error) {
    const summary = error instanceof Error ? error.message : 'NIP-05/domain subject is invalid'
    return failedEvidence(NIP05_DOMAIN_COMPANION_EVIDENCE_IDS, field(options, 'subject') as string, at, summary)
  }
  // Each fetch, check and given promise below is waited on until the deadline
  const timeoutMs = field(options, 'timeoutMs') as number | undefined
  const deadline = deadlineFrom(timeoutMs)
  if (field(deadline, 'problem') !== undefined) {
    return failedEvidence(NIP05_DOMAIN_COMPANION_EVIDENCE_IDS, field(options, 'subject') as string, at, field(deadline, 'problem') as string)
  }

  // Only what is not given is fetched, and what is given is read by given()
  const documentPromise = field(options, 'nip05Document') !== undefined || field(subject, 'name') === undefined
    ? Promise.resolve(undefined)
    : fetchNip05DocumentEvidence(field(options, 'subject') as string, { fetch: field(options, 'fetch') as EvidenceFetch | undefined, timeoutMs }).catch(() => undefined)
  const probePromise = field(options, 'httpsProbe') !== undefined
    ? Promise.resolve(undefined)
    : probeHttpsService(field(options, 'subject') as string, { fetch: field(options, 'fetch') as EvidenceFetch | undefined, timeoutMs })
  const dnsPromise = field(options, 'dnsOwnerCheck') !== undefined || field(options, 'checkDnsOwner') === undefined
    ? Promise.resolve(undefined)
    // Called on the options it came with, and inside the promise, so a check
    // that throws at once is caught too
    : withinDeadline('DNS owner check', timeoutMs, () => options.checkDnsOwner!(subject.domain)).then((result: unknown) => {
        if (typeof result === 'boolean') return { domain: subject.domain, matched: result }
        return result as DnsOwnerCheckEvidence | undefined
      }).catch(() => undefined)

  const [fetchedDocument, probedHttps, checkedDns, givenDocument, givenProbe, givenDns] = await Promise.all([
    documentPromise,
    probePromise,
    dnsPromise,
    givenWithin(givenDocumentPromise, timeoutMs),
    givenWithin(givenProbePromise, timeoutMs),
    givenWithin(givenDnsPromise, timeoutMs),
  ])

  return resolveNip05DomainCompanionEvidence({
    checkedAt: at,
    dnsOwnerCheck: field(options, 'dnsOwnerCheck') !== undefined ? givenDns.value : checkedDns,
    expectedPubkey: field(options, 'expectedPubkey') as string | undefined,
    httpsProbe: field(options, 'httpsProbe') !== undefined ? givenProbe.value : probedHttps,
    nip05Document: field(options, 'nip05Document') !== undefined ? givenDocument.value : fetchedDocument,
    subject: field(options, 'subject') as string,
  })
}

export function resolveNip05DomainCompanionEvidence(
  options: ResolveNip05DomainCompanionEvidenceOptions,
): CompanionEvidence[] {
  const at = checkedAt(field(options, 'checkedAt') as number | undefined)
  let subject: Nip05SubjectParts
  try {
    subject = parseNip05Subject(field(options, 'subject') as string)
  } catch (error) {
    const summary = error instanceof Error ? error.message : 'NIP-05/domain subject is invalid'
    return NIP05_DOMAIN_COMPANION_EVIDENCE_IDS.map(id => evidence(id, 'fail', field(options, 'subject') as string, at, summary))
  }

  const nip05Passes = passes(() => {
    if (field(subject, 'name') === undefined) return false
    // The document is read once, and nothing past it is read where it is left out
    const document = field(options, 'nip05Document')
    const resolvedPubkey: unknown = document === null || document === undefined
      ? undefined
      : field(field(document, 'names'), field(subject, 'name') as string)
    return typeof resolvedPubkey === 'string'
      && HEX64_RE.test(resolvedPubkey)
      && (field(options, 'expectedPubkey') === undefined || field(options, 'expectedPubkey') === resolvedPubkey)
  })
  const httpsPasses = passes(() => {
    const probe = field(options, 'httpsProbe')
    const status: unknown = optionalField(probe, 'status')
    const url: unknown = optionalField(probe, 'url')
    // An HTTP status is a whole number, and an HTTPS probe is of an https URL
    // on the subject's domain
    return optionalField(probe, 'ok') === true
      && (status === undefined || (Number.isSafeInteger(status) && (status as number) >= 200 && (status as number) < 400))
      && (url === undefined || httpsHostFromUrl(url) === subject.domain)
  })
  let dnsDomain: string | undefined
  try {
    dnsDomain = field(options, 'dnsOwnerCheck') === undefined
      ? undefined
      : canonicalDomainSubject(field(field(options, 'dnsOwnerCheck'), 'domain') as string).slice('domain:'.length)
  } catch {
    dnsDomain = undefined
  }
  const dnsPasses = passes(() => optionalField(field(options, 'dnsOwnerCheck'), 'matched') === true && dnsDomain === subject.domain)

  return [
    evidence(
      'nip05-resolution',
      nip05Passes ? 'pass' : 'fail',
      field(options, 'subject') as string,
      at,
      nip05Passes
        ? 'NIP-05 document resolves the reviewed name to the expected pubkey'
        : 'NIP-05 resolution is missing, failed, or for a different subject',
    ),
    evidence(
      'https-probe',
      httpsPasses ? 'pass' : 'fail',
      field(options, 'subject') as string,
      at,
      httpsPasses
        ? 'HTTPS probe succeeded for the reviewed provider subject'
        : 'HTTPS probe is missing, failed, or for a different subject',
    ),
    evidence(
      'dns-owner-check',
      dnsPasses ? 'pass' : 'fail',
      field(options, 'subject') as string,
      at,
      dnsPasses
        ? 'DNS owner check matches the reviewed provider subject'
        : 'DNS owner evidence is missing, failed, or for a different subject',
    ),
  ]
}

function isSignedEvent(event: ListRevisionEvent): event is SignedEvent {
  return typeof field(event, 'id') === 'string'
    && typeof field(event, 'pubkey') === 'string'
    && typeof field(event, 'sig') === 'string'
    && typeof field(event, 'created_at') === 'number'
}

function tagValue(event: EventTemplate, name: string): string | undefined {
  // By index through field() as well: a tag with no value of its own has none
  return optionalField((field(event, 'tags') as string[][]).find(tag => field(tag, '0') === name), '1') as string | undefined
}

function parseAddressSubject(subject: string): AddressSubjectParts {
  const [kindText, pubkey, ...dParts] = subject.split(':')
  const dTag = dParts.join(':')
  const kind = Number(kindText)
  if (!Number.isSafeInteger(kind) || kind < 0 || pubkey === undefined || dTag === '') {
    throw new Error('address subject must be kind:pubkey:d-tag')
  }
  const canonical = canonicalAddressSubject(kind, pubkey, dTag)
  if (canonical !== subject) throw new Error('address subject is not canonical')
  return { dTag, kind, pubkey }
}

/**
 * The address an event names, exactly as it names it. Its kind is a number,
 * and its kind, pubkey and d tag are already in the address's canonical form:
 * one written any other way names another event, or none.
 */
function eventAddress(event: ListRevisionEvent): string | undefined {
  const d: unknown = tagValue(event, 'd')
  const kind: unknown = field(event, 'kind')
  const pubkey: unknown = field(event, 'pubkey')
  if (typeof d !== 'string' || typeof kind !== 'number' || !Number.isSafeInteger(kind) || typeof pubkey !== 'string') {
    return undefined
  }
  const named = `${kind}:${pubkey}:${d}`
  try {
    return canonicalAddressSubject(kind, pubkey, d) === named ? named : undefined
  } catch {
    return undefined
  }
}

function validHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

export function listLabelerCompanionEvidenceRequirements(
  subject: string,
  options: CompanionEvidenceRequirementOptions = {},
): CompanionEvidenceRequirement[] {
  return [
    requirement('list-revision-fetch', 'reviewed list revision fetched', subject, options),
    requirement('sample-review', 'sampled list entries reviewed', subject, options),
    requirement('correction-channel', 'correction channel reachable', subject, options),
  ]
}

function defaultWebSocket(): NostrRelayWebSocketConstructor {
  const candidate = field(globalThis, 'WebSocket') as NostrRelayWebSocketConstructor | undefined
  if (typeof candidate !== 'function') {
    throw new Error('WebSocket is not available; pass a NostrRelayWebSocketConstructor')
  }
  return candidate
}

/**
 * The socket is the caller's or the platform's, so closing it is best-effort:
 * one whose close throws must not keep the fetch from settling.
 */
function closeQuietly(ws: NostrRelayWebSocket): void {
  try {
    ws.close()
  } catch {
    // Nothing more can be done with a socket that cannot be closed
  }
}

function relaySubscriptionId(): string {
  return `nostr-veil-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function relayMessage(raw: unknown): unknown[] | undefined {
  try {
    const parsed = JSON.parse(String(raw))
    return Array.isArray(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function signedEventFromRelay(value: unknown): SignedEvent | undefined {
  const event = record(value)
  if (event === undefined) return undefined
  if (
    typeof field(event, 'id') !== 'string'
    || typeof field(event, 'pubkey') !== 'string'
    || typeof field(event, 'sig') !== 'string'
    || typeof field(event, 'content') !== 'string'
    || typeof field(event, 'created_at') !== 'number'
    || typeof field(event, 'kind') !== 'number'
    || !Array.isArray(field(event, 'tags'))
  ) {
    return undefined
  }
  const tags: string[][] = []
  for (const tag of field(event, 'tags') as unknown[]) {
    if (!Array.isArray(tag) || !tag.every(item => typeof item === 'string')) return undefined
    tags.push([...tag])
  }
  return {
    content: field(event, 'content') as string,
    created_at: field(event, 'created_at') as number,
    id: field(event, 'id') as string,
    kind: field(event, 'kind') as number,
    pubkey: field(event, 'pubkey') as string,
    sig: field(event, 'sig') as string,
    tags,
  }
}

/**
 * The relay URL as the platform's socket reads one: a string, read once, or
 * the value as given where it cannot be read as one, which the socket then
 * turns away as before.
 */
function relayUrlText(value: unknown): unknown {
  if (typeof value === 'string') return value
  try {
    return `${value as string}`
  } catch {
    return value
  }
}

/**
 * The origin the platform's socket resolves a relative relay URL against,
 * where one is set for the platform's fetch and socket, or none
 */
function socketOrigin(): unknown {
  try {
    return (globalThis as Record<symbol, unknown>)[Symbol.for('undici.globalOrigin.1')]
  } catch {
    return undefined
  }
}

/**
 * The error for a relay URL whose host the platform's socket would go on to
 * use where the URL parser does not give that host back as written: the
 * parser's own where it cannot read the URL back, and a TypeError where it
 * reads back another host. None for any other relay URL. The URL is read as
 * the socket reads it, against the origin it resolves a relative URL against.
 * The socket reads an http or https URL as ws or wss, and turns away any other
 * scheme, a ws or wss URL with a fragment, and a URL that does not parse,
 * before it uses the host: those are left to it, as before.
 */
function unreadRelayUrl(value: unknown): unknown {
  if (typeof value !== 'string') return undefined
  let parsed: URL
  try {
    parsed = new URL(value, socketOrigin() as string | URL | undefined)
  } catch {
    return undefined
  }
  const scheme = parsed.protocol
  const fragment = parsed.hash !== '' || parsed.href.endsWith('#')
  const usesHost = scheme === 'http:' || scheme === 'https:' || ((scheme === 'ws:' || scheme === 'wss:') && !fragment)
  return usesHost ? readBackError(parsed) : undefined
}

export async function fetchAddressableEventFromRelay(
  options: FetchAddressableEventFromRelayOptions,
): Promise<SignedEvent | undefined> {
  const subject = parseAddressSubject(field(options, 'subject') as string)
  const givenSocket = field(options, 'WebSocket') as NostrRelayWebSocketConstructor | undefined ?? undefined
  const WebSocketImpl = givenSocket ?? defaultWebSocket()
  const deadline = deadlineFrom(field(options, 'timeoutMs'), RELAY_TIMEOUT_MS)
  if (field(deadline, 'problem') !== undefined) throw new Error(field(deadline, 'problem') as string)
  const subscriptionId = relaySubscriptionId()
  // Where the platform's URL parser may write a host it cannot read back, its
  // own socket is handed the relay URL read once as a string, so the URL
  // checked is the one the socket reads, and one whose host the parser does
  // not give back as written is turned away before any socket is made: with
  // the parser's own error where it cannot read the URL back, and a TypeError
  // where it reads back another host. Elsewhere, and for a socket the caller gives, the
  // relay URL is handed over as given, read where it always was
  const checked = givenSocket === undefined && hostsMayNotReadBack()
  const checkedUrl = checked ? relayUrlText(field(options, 'relayUrl')) : undefined
  const unread = checked ? unreadRelayUrl(checkedUrl) : undefined
  if (unread !== undefined) throw unread
  const relayUrl = (): unknown => (checked ? checkedUrl : field(options, 'relayUrl'))

  return new Promise((resolve, reject) => {
    let settled = false
    let latest: SignedEvent | undefined
    const ws = new WebSocketImpl(relayUrl() as string)
    let timeout: ReturnType<typeof setTimeout> | undefined
    const finish = (value: SignedEvent | undefined) => {
      if (settled) return
      settled = true
      if (timeout !== undefined) clearTimeout(timeout)
      try {
        ws.send(JSON.stringify(['CLOSE', subscriptionId]))
      } catch {
        // Closing is best-effort after the evidence result is known.
      }
      closeQuietly(ws)
      resolve(value)
    }
    // The socket is the caller's or the platform's. One that cannot be
    // listened to cannot answer: it fails the fetch at once, and no timer is
    // left running for it
    try {
      listen()
    } catch (error) {
      settled = true
      closeQuietly(ws)
      reject(error)
      return
    }
    if (!settled && field(deadline, 'ms') !== undefined) timeout = setTimeout(() => finish(latest), field(deadline, 'ms') as number)

    function listen(): void {
      ws.addEventListener('open', () => {
        ws.send(JSON.stringify([
          'REQ',
          subscriptionId,
          {
            '#d': [subject.dTag],
            authors: [subject.pubkey],
            kinds: [subject.kind],
            limit: 5,
          },
        ]))
      })

      ws.addEventListener('message', (message) => {
        const data = relayMessage(field(message, 'data'))
        if (data === undefined || data[1] !== subscriptionId) return

        if (data[0] === 'EVENT') {
          const event = signedEventFromRelay(data[2])
          if (event === undefined || eventAddress(event) !== field(options, 'subject')) return
          if (latest === undefined || event.created_at > latest.created_at) latest = event
          return
        }

        if (data[0] === 'EOSE' || data[0] === 'CLOSED') {
          finish(latest)
        }
      })

      ws.addEventListener('error', () => {
        if (settled) return
        settled = true
        if (timeout !== undefined) clearTimeout(timeout)
        closeQuietly(ws)
        reject(new Error(`WebSocket error while fetching ${field(options, 'subject') as string} from ${relayUrl() as string}`))
      })

      ws.addEventListener('close', () => finish(latest))
    }
  })
}

export async function probeCorrectionChannel(
  url: string,
  options: ProbeCorrectionChannelOptions = {},
): Promise<CorrectionChannelEvidence> {
  try {
    const fetch = field(options, 'fetch') as EvidenceFetch | undefined ?? defaultFetch()
    const response = await withinDeadline('correction channel', field(options, 'timeoutMs'), async (signal) => {
      const answer = await fetch(url, withSignal({ method: 'GET' }, signal))
      return answer
    }, ownRequest(fetch))
    return {
      reachable: field(response, 'ok') as boolean,
      url,
    }
  } catch {
    return {
      reachable: false,
      url,
    }
  }
}

export async function collectListLabelerCompanionEvidence(
  options: CollectListLabelerCompanionEvidenceOptions,
): Promise<CompanionEvidence[]> {
  const givenListEventPromise = given(field(options, 'listEvent') as ListRevisionEvent | undefined)
  const givenSampleReviewPromise = given(field(options, 'sampleReview') as SampleReviewEvidence | undefined)
  const givenCorrectionPromise = typeof field(options, 'correctionChannel') === 'string'
    ? Promise.resolve({ value: undefined })
    : given(field(options, 'correctionChannel') as CorrectionChannelEvidence | undefined)
  const at = checkedAt(field(options, 'checkedAt') as number | undefined)
  try {
    parseAddressSubject(field(options, 'subject') as string)
  } catch (error) {
    const summary = error instanceof Error ? error.message : 'list subject is invalid'
    return failedEvidence(LIST_LABELER_COMPANION_EVIDENCE_IDS, field(options, 'subject') as string, at, summary)
  }
  // Each fetch and given promise below is waited on until the deadline
  const timeoutMs = field(options, 'timeoutMs') as number | undefined
  const deadline = deadlineFrom(timeoutMs)
  if (field(deadline, 'problem') !== undefined) {
    return failedEvidence(LIST_LABELER_COMPANION_EVIDENCE_IDS, field(options, 'subject') as string, at, field(deadline, 'problem') as string)
  }

  // Only what is not given is fetched, and what is given is read by given()
  const listEventPromise = field(options, 'listEvent') !== undefined || field(options, 'relayUrl') === undefined
    ? Promise.resolve(undefined)
    : fetchAddressableEventFromRelay({
        WebSocket: field(options, 'WebSocket') as NostrRelayWebSocketConstructor | undefined,
        relayUrl: field(options, 'relayUrl') as string,
        subject: field(options, 'subject') as string,
        timeoutMs,
      }).catch(() => undefined)

  const correctionPromise = typeof field(options, 'correctionChannel') === 'string'
    ? probeCorrectionChannel(field(options, 'correctionChannel') as string, { fetch: field(options, 'fetch') as EvidenceFetch | undefined, timeoutMs })
    : Promise.resolve(undefined)

  const [fetchedListEvent, probedCorrection, givenListEvent, givenCorrection, givenSampleReview] = await Promise.all([
    listEventPromise,
    correctionPromise,
    givenWithin(givenListEventPromise, timeoutMs),
    givenWithin(givenCorrectionPromise, timeoutMs),
    givenWithin(givenSampleReviewPromise, timeoutMs),
  ])

  return resolveListLabelerCompanionEvidence({
    checkedAt: at,
    correctionChannel: typeof field(options, 'correctionChannel') === 'string' ? probedCorrection : givenCorrection.value,
    listEvent: field(options, 'listEvent') !== undefined ? givenListEvent.value : fetchedListEvent,
    requireSignature: field(options, 'requireSignature') as boolean | undefined,
    sampleReview: field(options, 'sampleReview') === undefined ? undefined : givenSampleReview.value,
    subject: field(options, 'subject') as string,
  })
}

export function resolveListLabelerCompanionEvidence(
  options: ResolveListLabelerCompanionEvidenceOptions,
): CompanionEvidence[] {
  const at = checkedAt(field(options, 'checkedAt') as number | undefined)
  const requireSignature = field(options, 'requireSignature') as boolean | undefined ?? true
  let listRevisionPasses = false
  let addressMatches = false
  if (field(options, 'listEvent') !== undefined) {
    const listEvent = field(options, 'listEvent') as ListRevisionEvent
    addressMatches = passes(() => eventAddress(listEvent) === field(options, 'subject'))
    const signaturePasses = !requireSignature || passes(() => isSignedEvent(listEvent) && verifySignedEvent(listEvent))
    listRevisionPasses = addressMatches && signaturePasses
  }
  const samplePasses = passes(() => {
    const review = field(options, 'sampleReview')
    if (review === undefined) return false
    // Counts are whole numbers of items, none of them below zero, and a
    // review of no items is no review, whatever it was asked for
    const reviewed: unknown = field(review, 'reviewedItems')
    const required: unknown = field(review, 'requiredItems')
    return Number.isSafeInteger(reviewed)
      && (required === undefined || (Number.isSafeInteger(required) && (required as number) >= 0))
      && (reviewed as number) >= Math.max(1, required === undefined ? 1 : required as number)
  })
  const correctionPasses = passes(() => {
    const channel = field(options, 'correctionChannel')
    const url: unknown = optionalField(channel, 'url')
    return channel !== undefined && field(channel, 'reachable') === true && typeof url === 'string' && validHttpUrl(url)
  })

  return [
    evidence(
      'list-revision-fetch',
      listRevisionPasses ? 'pass' : 'fail',
      field(options, 'subject') as string,
      at,
      listRevisionPasses
        ? 'fetched list revision matches the reviewed addressable subject and signature policy'
        : addressMatches
          ? 'fetched list revision matches the subject but failed signature policy'
          : 'list revision is missing or for a different subject',
    ),
    evidence(
      'sample-review',
      samplePasses ? 'pass' : 'fail',
      field(options, 'subject') as string,
      at,
      samplePasses
        ? 'list sampling policy reviewed enough entries'
        : 'sample review is missing or below the required item count',
    ),
    evidence(
      'correction-channel',
      correctionPasses ? 'pass' : 'fail',
      field(options, 'subject') as string,
      at,
      correctionPasses
        ? 'correction channel is reachable for disputes or superseding assertions'
        : 'correction channel is missing, unreachable, or malformed',
    ),
  ]
}
