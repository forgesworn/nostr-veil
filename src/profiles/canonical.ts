import { withoutTrailingSlashes } from './trim.js'
import type { SubjectFormat } from './types.js'
import { canonicalBareHost, canonicalHost, urlHostHoldsSharpSAsSs } from './host.js'
import { hostReadsBack, hostnameSetTo, writtenCredentials, writtenPort, writtenQuery } from './url.js'

const HEX64_RE = /^[0-9a-f]{64}$/
const ADDRESS_RE = /^(0|[1-9]\d*):[0-9a-f]{64}:.+$/
const DECIMAL_KIND_RE = /^(0|[1-9]\d*)$/
const PACKAGE_RE = /^npm:(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+@[^@\s]+$/
const SLUG_RE = /^[a-z0-9._-]+$/
const HEX_DIGEST_RE = /^[0-9a-f]+$/
/** The DOI directory indicator 10, then a registrant code: groups of digits separated by full stops (DOI Handbook, "DOI Prefix") */
const DOI_PREFIX_RE = /^10\.\d+(?:\.\d+)*$/
/** Letters, marks, numbers, punctuation, and symbols: the code points a DOI name may hold, less spaces (DOI Handbook, "Syntax of the DOI Name") */
const DOI_SUFFIX_RE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]+$/u
const PERCENT_ENCODED_RE = /%[0-9A-Fa-f]{2}/
/** The geohash alphabet: the digits, and the lower-case letters but a, i, l, and o */
const GEOHASH_RE = /^[0-9b-hjkmnp-z]{1,12}$/
const ASCII_UPPER_RE = /[A-Z]/g

/** Writes the letters A to Z in lower case and leaves every other character as it is. */
function lowerAscii(value: string): string {
  return value.replace(ASCII_UPPER_RE, letter => letter.toLowerCase())
}

function trimRequired(value: string, label: string): string {
  const trimmed = value.trim()
  if (trimmed === '') throw new Error(`${label} must be non-empty`)
  return trimmed
}

function trimNoWhitespace(value: string, label: string): string {
  const trimmed = trimRequired(value, label)
  if (/\s/.test(trimmed)) throw new Error(`${label} must not contain whitespace`)
  return trimmed
}

function assertHex64(value: string, label: string): string {
  const normalised = trimRequired(value, label).toLowerCase()
  if (!HEX64_RE.test(normalised)) {
    throw new Error(`${label} must be a 64-character lowercase hex string`)
  }
  return normalised
}

function stripPrefix(value: string, prefix: string): string {
  return value.toLowerCase().startsWith(prefix) ? value.slice(prefix.length) : value
}

function normaliseHostname(value: string): string {
  const hostname = value.trim().toLowerCase().replace(/\.$/, '')
  if (hostname === '' || hostname.includes('..') || /\s/.test(hostname)) {
    throw new Error('domain must be a non-empty hostname')
  }
  return hostname
}

function normaliseSlug(value: string, label: string): string {
  const slug = trimRequired(value, label).toLowerCase()
  if (!SLUG_RE.test(slug)) {
    throw new Error(`${label} must be a lowercase slug`)
  }
  return slug
}

function normaliseDigestAlgorithm(value: string): 'sha256' | 'sha512' {
  const algorithm = normaliseSlug(value, 'digest algorithm')
  if (algorithm !== 'sha256' && algorithm !== 'sha512') {
    throw new Error('digest algorithm must be sha256 or sha512')
  }
  return algorithm
}

function normaliseDigestHex(value: string, algorithm: 'sha256' | 'sha512'): string {
  const digest = trimNoWhitespace(value, 'digest').toLowerCase()
  const expectedLength = algorithm === 'sha256' ? 64 : 128
  if (digest.length !== expectedLength || !HEX_DIGEST_RE.test(digest)) {
    throw new Error(`digest must be a ${expectedLength}-character lowercase hex ${algorithm} digest`)
  }
  return digest
}

function canonicalUrl(value: string, label: string, allowedProtocols: string[]): string {
  const url = new URL(trimRequired(value, label))
  const protocol = url.protocol.toLowerCase()
  if (!allowedProtocols.includes(protocol)) {
    throw new Error(`${label} must use one of: ${allowedProtocols.join(', ')}`)
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error(`${label} must not contain username or password`)
  }
  // Written from the parsed URL's parts, which are only read: the query and
  // the fragment are left out, and the path's trailing slashes
  const host = ruledHost(url, urlHostname(url, label), label, value)
  return `${protocol}//${host}${writtenPort(url)}${withoutTrailingSlashes(url.pathname)}`
}

/** A parsed URL's hostname without one trailing dot, which the parser must read back as itself */
function urlHostname(url: URL, label: string): string {
  const hostname = hostnameSetTo(url, normaliseHostname(url.hostname))
  if (!hostReadsBack(url.protocol, hostname)) throw new Error(`${label} must have a valid hostname`)
  return hostname
}

/** A URL's hostname read by the host rule, which the parser must read back as itself */
function ruledHost(url: URL, hostname: string, label: string, given: string): string {
  if (urlHostHoldsSharpSAsSs(given)) throw new Error(`${label} must be a hostname`)
  const host = canonicalHost(hostname, label)
  if (!hostReadsBack(url.protocol, host)) throw new Error(`${label} must have a valid hostname`)
  return host
}

function parseNameAtDomain(rawValue: string, label: string): { name: string, domain: string } {
  const raw = trimRequired(rawValue, label)
  const [name, domain, ...extra] = raw.split('@')
  if (name === '' || domain === undefined || domain === '' || extra.length > 0 || /\s/.test(raw)) {
    throw new Error(`${label} must be name@domain`)
  }
  // An empty host, or one with a run of dots or a space, is refused first
  normaliseHostname(domain)
  return { name, domain: canonicalBareHost(domain, label, `${label} must be name@domain`) }
}

function normaliseEndpoint(endpoint: string, label: string): string {
  const raw = trimRequired(endpoint, label)
  if (raw.includes('://')) {
    return canonicalUrl(raw, label, ['http:', 'https:', 'ws:', 'wss:'])
  }
  const value = raw.replace(/\/$/, '')
  if (value.includes('/')) throw new Error(`${label} must be a hostname or URL`)
  // An empty host, or one with a run of dots or a space, is refused first
  normaliseHostname(value)
  // A bare endpoint is a host, with a port where one is given
  const parts = /^(\[[^\]]*\]\.?|[^:]*)(?::([0-9]+))?$/.exec(value.trim())
  if (parts === null) throw new Error(`${label} must be a hostname or URL`)
  const host = canonicalBareHost(parts[1], label, `${label} must be a hostname or URL`)
  if (parts[2] === undefined) return host
  const port = Number(parts[2])
  if (port < 1 || port > 65535) throw new Error(`${label} must be a hostname or URL`)
  return `${host}:${port}`
}

/** Canonical 64-char lowercase hex pubkey subject. */
export function canonicalPubkeySubject(pubkey: string): string {
  return assertHex64(pubkey, 'pubkey')
}

/** Canonical 64-char lowercase hex event id subject. */
export function canonicalEventSubject(eventId: string): string {
  return assertHex64(eventId, 'event id')
}

/** Canonical NIP-33 address subject: `kind:pubkey:d-tag`. */
export function canonicalAddressSubject(kind: number | string, pubkey: string, dTag: string): string {
  const kindText = String(kind)
  if (!DECIMAL_KIND_RE.test(kindText)) {
    throw new Error('address kind must be a decimal kind number')
  }
  const identifier = trimRequired(dTag, 'd-tag')
  return `${kindText}:${canonicalPubkeySubject(pubkey)}:${identifier}`
}

/** Canonical relay identifier subject: `relay:wss://host[/path]`. */
export function canonicalRelaySubject(relay: string): string {
  const raw = stripPrefix(trimRequired(relay, 'relay'), 'relay:')
  const url = new URL(raw)
  if (url.protocol !== 'wss:' && url.protocol !== 'ws:') {
    throw new Error('relay subject must use ws:// or wss://')
  }
  // Written from the parsed URL's parts, which are only read: the fragment is
  // left out, and a path with no query after it drops its trailing slashes
  const host = ruledHost(url, urlHostname(url, 'relay subject'), 'relay subject', raw)
  const query = writtenQuery(url)
  const path = query === '' ? withoutTrailingSlashes(url.pathname) : url.pathname
  return `relay:${url.protocol}//${writtenCredentials(url)}${host}${writtenPort(url)}${path}${query}`
}

/**
 * Canonical NIP-05 identifier subject. The domain is written as every subject
 * host is, in lower case without a trailing dot and in its xn-- form where it
 * is in another script; the local part is kept as given.
 */
export function canonicalNip05Subject(identifier: string): string {
  const raw = stripPrefix(trimRequired(identifier, 'nip05 identifier'), 'nip05:')
  const { name, domain } = parseNameAtDomain(raw, 'NIP-05 subject')
  return `nip05:${name}@${domain}`
}

/**
 * Canonical domain identifier subject: `domain:example.com`.
 *
 * Takes a bare host, with at most one trailing `/`, or a URL, of which only
 * the host is kept.
 */
export function canonicalDomainSubject(domain: string): string {
  const raw = stripPrefix(trimRequired(domain, 'domain'), 'domain:')
  if (raw.includes('://')) {
    const url = new URL(raw)
    const hostname = hostnameSetTo(url, normaliseHostname(url.hostname))
    if (urlHostHoldsSharpSAsSs(raw)) throw new Error('domain must be a hostname')
    return `domain:${canonicalHost(hostname, 'domain')}`
  }
  // An empty host, or one with a run of dots or a space, is refused first
  normaliseHostname(raw)
  return `domain:${canonicalBareHost(raw.replace(/\/$/, ''), 'domain', 'domain must be a hostname or URL')}`
}

/** Canonical npm package release subject: `npm:package@version`. */
export function canonicalNpmPackageSubject(name: string, version: string): string {
  const packageName = trimRequired(name, 'package name').toLowerCase()
  const packageVersion = trimRequired(version, 'package version')
  const subject = `npm:${packageName}@${packageVersion}`
  if (!PACKAGE_RE.test(subject)) {
    throw new Error('npm package subject must be npm:package@version')
  }
  return subject
}

/** Canonical package artefact digest subject: `package-digest:npm:package@version:sha256:<hex>`. */
export function canonicalPackageDigestSubject(
  registry: string,
  name: string,
  version: string,
  algorithm: string,
  digest: string,
): string {
  const registrySlug = normaliseSlug(registry, 'package registry')
  if (registrySlug !== 'npm') {
    throw new Error('package digest subjects currently support the npm registry')
  }
  const digestAlgorithm = normaliseDigestAlgorithm(algorithm)
  return `package-digest:${canonicalNpmPackageSubject(name, version)}:${digestAlgorithm}:${normaliseDigestHex(digest, digestAlgorithm)}`
}

/** Canonical git repository or revision subject: `git:https://host/path[@ref]`. */
export function canonicalGitRepositorySubject(repository: string, ref?: string): string {
  const raw = stripPrefix(trimRequired(repository, 'git repository'), 'git:')
  let repositoryUrl = raw
  let repositoryRef = ref
  if (repositoryRef === undefined) {
    const separator = raw.lastIndexOf('@')
    const schemeIndex = raw.indexOf('://')
    if (separator > schemeIndex + 2) {
      repositoryUrl = raw.slice(0, separator)
      repositoryRef = raw.slice(separator + 1)
    }
  }
  const url = new URL(repositoryUrl)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error('git repository subject must use http:// or https://')
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error('git repository subject must not contain username or password')
  }
  // Written from the parsed URL's parts, which are only read: the query and
  // the fragment are left out
  const hostname = urlHostname(url, 'git repository subject')
  let pathname = withoutTrailingSlashes(url.pathname)
  if (pathname.endsWith('.git')) pathname = pathname.slice(0, -'.git'.length)
  if (pathname === '' || pathname === '/' || /\s/.test(pathname)) {
    throw new Error('git repository subject must include a repository path')
  }
  const refSuffix = repositoryRef === undefined
    ? ''
    : `@${trimNoWhitespace(repositoryRef, 'git ref')}`
  const host = ruledHost(url, hostname, 'git repository subject', repositoryUrl)
  // The path as a URL writes it, which resolves a dot segment it now ends in,
  // without the trailing slashes that leaves
  const path = withoutTrailingSlashes(new URL(`${url.protocol}//${host}${pathname}`).pathname)
  if (path === '') throw new Error('git repository subject must include a repository path')
  if (path.endsWith('.git')) throw new Error('git repository subject must not end in .git twice')
  return `git:${url.protocol}//${host}${writtenPort(url)}${path}${refSuffix}`
}

/** Canonical GitHub repository or revision subject. Owner and repo are lowercased. */
export function canonicalGithubRepositorySubject(owner: string, repo: string, ref?: string): string {
  const ownerSlug = normaliseSlug(owner, 'GitHub owner')
  const repoSlug = normaliseSlug(repo, 'GitHub repository')
  return canonicalGitRepositorySubject(`https://github.com/${ownerSlug}/${repoSlug}`, ref)
}

/** Canonical maintainer identity subject: `maintainer:service:account`. */
export function canonicalMaintainerSubject(service: string, account: string): string {
  return `maintainer:${normaliseSlug(service, 'maintainer service')}:${normaliseSlug(account, 'maintainer account')}`
}

/** Canonical service endpoint subject: `service:class:host-or-url`. */
export function canonicalServiceSubject(serviceClass: string, endpoint: string): string {
  return `service:${normaliseSlug(serviceClass, 'service class')}:${normaliseEndpoint(endpoint, 'service endpoint')}`
}

/** Canonical LNURLp/LUD-16 payment identifier subject: `lnurlp:name@domain`. */
export function canonicalLnurlpSubject(identifier: string): string {
  const raw = stripPrefix(trimRequired(identifier, 'LNURLp identifier'), 'lnurlp:')
  const { name, domain } = parseNameAtDomain(raw, 'LNURLp subject')
  return `lnurlp:${name}@${domain}`
}

/** Canonical NIP-96 upload endpoint subject: `nip96:https://host[/path]`. */
export function canonicalNip96Subject(endpoint: string): string {
  const raw = stripPrefix(trimRequired(endpoint, 'NIP-96 endpoint'), 'nip96:')
  return `nip96:${canonicalUrl(raw, 'NIP-96 endpoint', ['https:', 'http:'])}`
}

/** Canonical vendor identifier subject scoped to a marketplace hostname. */
export function canonicalVendorSubject(marketplace: string, vendorId: string): string {
  // An empty host, or one with a run of dots or a space, is refused first
  normaliseHostname(marketplace)
  const id = trimNoWhitespace(vendorId, 'vendor id')
  return `vendor:${canonicalBareHost(marketplace, 'marketplace', 'marketplace must be a hostname')}:${id}`
}

/** Canonical source identifier subject scoped to an application namespace. */
export function canonicalSourceSubject(namespace: string, sourceId: string): string {
  return `source:${normaliseSlug(namespace, 'source namespace')}:${trimNoWhitespace(sourceId, 'source id')}`
}

/** Canonical credential verifier subject: `verifier:credential-class:method:verifier-id`. */
export function canonicalVerifierSubject(credentialClass: string, method: string, verifierId: string): string {
  return `verifier:${normaliseSlug(credentialClass, 'credential class')}:${normaliseSlug(method, 'verification method')}:${normaliseSlug(verifierId, 'verifier id')}`
}

/**
 * Canonical NIP-73 paper subject: `doi:<DOI name>`. Takes a DOI name such as
 * `10.1000/182`, with or without `doi:`, and writes the letters A to Z in it
 * in lower case. The DOI Handbook ("Case Insensitivity of the DOI Name", 2025
 * edition) makes DOI names case-insensitive for those letters only, so a
 * letter in another script is kept as written, and nothing is normalised.
 *
 * Throws, rather than guess, on anything that is not a DOI name, such as a URL
 * or a URN, and on three kinds of name it does not take as written: one whose
 * directory indicator is not 10; one with whitespace in it, which is refused
 * rather than trimmed, as the Handbook lets a DOI suffix hold a space; and one
 * whose suffix holds `%` and two hex digits, as that may be a percent-encoded
 * name, though such a suffix can be a valid DOI name as written.
 */
export function canonicalDoiSubject(doi: string): string {
  const name = stripPrefix(doi, 'doi:')
  if (name === '') throw new Error('DOI must be non-empty')
  if (/\s/u.test(name)) throw new Error('DOI must not contain whitespace')
  const separator = name.indexOf('/')
  const prefix = separator === -1 ? name : name.slice(0, separator)
  const suffix = separator === -1 ? '' : name.slice(separator + 1)
  if (!DOI_PREFIX_RE.test(prefix) || suffix === '') {
    throw new Error('DOI must be a DOI name: 10., a registrant code, /, and a suffix, such as 10.1000/182')
  }
  if (!DOI_SUFFIX_RE.test(suffix)) {
    throw new Error('DOI suffix must hold only letters, marks, numbers, punctuation, and symbols')
  }
  if (PERCENT_ENCODED_RE.test(suffix)) {
    throw new Error('DOI must be written as its name, not percent-encoded')
  }
  return `doi:${prefix}/${lowerAscii(suffix)}`
}

/**
 * Canonical NIP-73 geohash subject: `geo:<geohash>`, in lower case, as NIP-73
 * requires. Takes a geohash of 1 to 12 characters, with or without `geo:`,
 * and throws on anything else, such as a letter outside the geohash alphabet
 * or a pair of coordinates. A geohash names a cell, not a point or a place.
 */
export function canonicalGeoSubject(geohash: string): string {
  const cell = lowerAscii(stripPrefix(trimRequired(geohash, 'geohash'), 'geo:'))
  if (!GEOHASH_RE.test(cell)) {
    throw new Error('geohash must be 1 to 12 characters from 0 to 9 and the letters b to z but i, l, and o')
  }
  return `geo:${cell}`
}

function canonicalNpmPackageSubjectFromSubject(subject: string): string {
  if (!subject.startsWith('npm:')) throw new Error('npm package subject must start with npm:')
  const spec = subject.slice('npm:'.length)
  const versionSeparator = spec.lastIndexOf('@')
  if (versionSeparator <= 0 || versionSeparator === spec.length - 1) {
    throw new Error('npm package subject must be npm:package@version')
  }
  return canonicalNpmPackageSubject(spec.slice(0, versionSeparator), spec.slice(versionSeparator + 1))
}

function canonicalPackageDigestSubjectFromSubject(subject: string): string {
  if (!subject.startsWith('package-digest:')) {
    throw new Error('package digest subject must start with package-digest:')
  }
  const rest = subject.slice('package-digest:'.length)
  const digestSeparator = rest.lastIndexOf(':')
  if (digestSeparator <= 0 || digestSeparator === rest.length - 1) {
    throw new Error('package digest subject must be package-digest:npm:package@version:algorithm:digest')
  }
  const algorithmSeparator = rest.lastIndexOf(':', digestSeparator - 1)
  if (algorithmSeparator <= 0 || algorithmSeparator === digestSeparator - 1) {
    throw new Error('package digest subject must be package-digest:npm:package@version:algorithm:digest')
  }
  const packageSubject = canonicalNpmPackageSubjectFromSubject(rest.slice(0, algorithmSeparator))
  const algorithm = normaliseDigestAlgorithm(rest.slice(algorithmSeparator + 1, digestSeparator))
  const digest = normaliseDigestHex(rest.slice(digestSeparator + 1), algorithm)
  return `package-digest:${packageSubject}:${algorithm}:${digest}`
}

function canonicalMaintainerSubjectFromSubject(subject: string): string {
  if (!subject.startsWith('maintainer:')) throw new Error('maintainer subject must start with maintainer:')
  const rest = subject.slice('maintainer:'.length)
  const separator = rest.indexOf(':')
  if (separator <= 0 || separator === rest.length - 1) {
    throw new Error('maintainer subject must be maintainer:service:account')
  }
  return canonicalMaintainerSubject(rest.slice(0, separator), rest.slice(separator + 1))
}

function canonicalServiceSubjectFromSubject(subject: string): string {
  if (!subject.startsWith('service:')) throw new Error('service subject must start with service:')
  const rest = subject.slice('service:'.length)
  const separator = rest.indexOf(':')
  if (separator <= 0 || separator === rest.length - 1) {
    throw new Error('service subject must be service:class:endpoint')
  }
  return canonicalServiceSubject(rest.slice(0, separator), rest.slice(separator + 1))
}

function canonicalVendorSubjectFromSubject(subject: string): string {
  if (!subject.startsWith('vendor:')) throw new Error('vendor subject must start with vendor:')
  const rest = subject.slice('vendor:'.length)
  // A marketplace given as an IPv6 address holds colons of its own, inside brackets
  const separator = rest.startsWith('[') ? rest.indexOf(']:') + 1 : rest.indexOf(':')
  if (separator <= 0 || separator === rest.length - 1) {
    throw new Error('vendor subject must be vendor:marketplace:vendor-id')
  }
  return canonicalVendorSubject(rest.slice(0, separator), rest.slice(separator + 1))
}

function canonicalSourceSubjectFromSubject(subject: string): string {
  if (!subject.startsWith('source:')) throw new Error('source subject must start with source:')
  const rest = subject.slice('source:'.length)
  const separator = rest.indexOf(':')
  if (separator <= 0 || separator === rest.length - 1) {
    throw new Error('source subject must be source:namespace:source-id')
  }
  return canonicalSourceSubject(rest.slice(0, separator), rest.slice(separator + 1))
}

function canonicalVerifierSubjectFromSubject(subject: string): string {
  if (!subject.startsWith('verifier:')) throw new Error('verifier subject must start with verifier:')
  const [, credentialClass, method, verifierId, ...extra] = subject.split(':')
  if (credentialClass === undefined || method === undefined || verifierId === undefined || extra.length > 0) {
    throw new Error('verifier subject must be verifier:credential-class:method:verifier-id')
  }
  return canonicalVerifierSubject(credentialClass, method, verifierId)
}

function matchesCanonical(subject: string, canonicalise: (value: string) => string): boolean {
  try {
    return canonicalise(subject) === subject
  } catch {
    return false
  }
}

export function subjectMatchesFormat(subject: string, format: SubjectFormat): boolean {
  switch (format) {
    case 'pubkey':
    case 'event':
      return HEX64_RE.test(subject)
    case 'address':
      return ADDRESS_RE.test(subject)
    case 'identifier':
      return subject.trim() !== ''
    case 'relay':
      return matchesCanonical(subject, canonicalRelaySubject)
    case 'nip05':
      return matchesCanonical(subject, canonicalNip05Subject)
    case 'domain':
      return matchesCanonical(subject, canonicalDomainSubject)
    case 'git':
      return matchesCanonical(subject, canonicalGitRepositorySubject)
    case 'lnurlp':
      return matchesCanonical(subject, canonicalLnurlpSubject)
    case 'maintainer':
      return matchesCanonical(subject, canonicalMaintainerSubjectFromSubject)
    case 'nip96':
      return matchesCanonical(subject, canonicalNip96Subject)
    case 'package':
      return matchesCanonical(subject, canonicalNpmPackageSubjectFromSubject)
    case 'package-digest':
      return matchesCanonical(subject, canonicalPackageDigestSubjectFromSubject)
    case 'service':
      return matchesCanonical(subject, canonicalServiceSubjectFromSubject)
    case 'vendor':
      return matchesCanonical(subject, canonicalVendorSubjectFromSubject)
    case 'verifier':
      return matchesCanonical(subject, canonicalVerifierSubjectFromSubject)
    case 'source':
      return matchesCanonical(subject, canonicalSourceSubjectFromSubject)
    case 'doi':
      return matchesCanonical(subject, canonicalDoiSubject)
    case 'geo':
      return matchesCanonical(subject, canonicalGeoSubject)
  }
}

export function subjectMatchesAnyFormat(subject: string, formats: SubjectFormat[]): boolean {
  return formats.some(format => subjectMatchesFormat(subject, format))
}
