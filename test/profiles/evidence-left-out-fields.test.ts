import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  canonicalAddressSubject,
  canonicalDomainSubject,
  canonicalNip05Subject,
  canonicalNpmPackageSubject,
  canonicalPackageDigestSubject,
  collectListLabelerCompanionEvidence,
  collectNip05DomainCompanionEvidence,
  collectPackageReleaseCompanionEvidence,
  fetchAddressableEventFromRelay,
  fetchJsonSbomEvidence,
  fetchNip05DocumentEvidence,
  fetchNpmPackageVersionEvidence,
  fetchOsvVulnerabilityReport,
  listLabelerCompanionEvidenceRequirements,
  nip05DomainCompanionEvidenceRequirements,
  normaliseSbomEvidence,
  packageReleaseCompanionEvidenceRequirements,
  probeCorrectionChannel,
  probeHttpsService,
  resolveListLabelerCompanionEvidence,
  resolveNip05DomainCompanionEvidence,
  resolvePackageReleaseCompanionEvidence,
  signEvent,
} from '../../src/index.js'
import type {
  EvidenceFetch,
  EvidenceFetchResponse,
  NostrRelayWebSocket,
  NostrRelayWebSocketConstructor,
  NostrRelayWebSocketListener,
} from '../../src/profiles/index.js'
import { outcomeAsync, outcomeWhileHeldAsync, readsThroughPrototype } from '../held.js'

const checkedAt = 1_778_000_000
const key = (byte: string) => {
  const priv = byte.repeat(32)
  return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
}
const listOwner = key('12')
const other = key('13')
const unexpectedPubkey = 'f'.repeat(64)

/** A copy of the value without the field named */
const without = (value: object, name: string): Record<string, unknown> =>
  Object.fromEntries(Object.entries(value).filter(([entry]) => entry !== name))

// Package release
const PKG = canonicalNpmPackageSubject('left-pad', '1.3.0')
const PROVEN = canonicalNpmPackageSubject('proven-pad', '2.0.0')
const AB_SUBJECT = canonicalPackageDigestSubject('npm', 'proven-pad', '2.0.0', 'sha256', 'ab'.repeat(32))
const tarball = new TextEncoder().encode('a tarball')
const TARBALL_SUBJECT = canonicalPackageDigestSubject('npm', 'proven-pad', '2.0.0', 'sha256', bytesToHex(sha256(tarball)))
const integrity = `sha512-${'A'.repeat(86)}==`
const pkgVersion = { name: 'left-pad', version: '1.3.0', dist: { integrity, tarball: 'https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz' } }
const provenVersion = { name: 'left-pad', version: '1.3.0', provenance: true, dist: { integrity: 'sha512-x' } }
const provenPad = { name: 'proven-pad', version: '2.0.0', provenance: true, dist: { integrity: 'sha512-x' } }
const sbom = { format: 'cyclonedx', subject: PKG }
const sbomOther = { format: 'cyclonedx', packageName: 'other-pad', version: '9.9.9' }
const report = { subject: PKG, ok: true, critical: 0, high: 0, vulnerabilities: [] }
const reportNoSubject = { ok: true, critical: 0, high: 0, vulnerabilities: [] }
const abDigest = { algorithm: 'sha256', digest: 'ab'.repeat(32) }

// NIP-05 and domain
const NIP05 = canonicalNip05Subject('alice@example.com')
const DOMAIN = canonicalDomainSubject('example.com')
const NIP05_URL = 'https://example.com/.well-known/nostr.json?name=alice'
const nip05Document = { names: { alice: other.pub } }
const httpsProbe = { ok: true, status: 200, url: NIP05_URL }
const dnsOwnerCheck = { domain: 'example.com', matched: true }

// List labeler
const LIST = canonicalAddressSubject(30000, listOwner.pub, 'mylist')
const listEvent = signEvent({ kind: 30000, tags: [['d', 'mylist'], ['p', other.pub]], content: '', created_at: checkedAt - 100 }, listOwner.priv)
const listEventCopy = JSON.parse(JSON.stringify(listEvent)) as typeof listEvent
const listEventUnsigned = { kind: 30000, tags: [['d', 'mylist'], ['p', other.pub]], content: '', created_at: checkedAt - 100, pubkey: listOwner.pub }
const sampleReview = { reviewedItems: 10, requiredItems: 5 }
const correctionChannel = { reachable: true, url: 'https://example.com/corrections' }
const CORRECTIONS = 'https://example.com/corrections'
const RELAY = 'wss://relay.example.com'
const HELD_RELAY = 'wss://relay.held.example'

/** An answer of a fetch the caller passes */
function answer(body: unknown, ok = true, status = 200): EvidenceFetchResponse {
  const text = JSON.stringify(body)
  return {
    ok,
    status,
    arrayBuffer: async () => new TextEncoder().encode(text).buffer as ArrayBuffer,
    json: async () => JSON.parse(text) as unknown,
    text: async () => text,
  }
}

const provenMetadata = (name: string, version: string) => ({
  versions: {
    [version]: {
      name,
      version,
      dist: {
        integrity: `sha512-${'B'.repeat(86)}==`,
        tarball: `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`,
        attestations: { url: `https://registry.npmjs.org/-/npm/v1/attestations/${name}@${version}`, provenance: { predicateType: 'https://slsa.dev/provenance/v1' } },
      },
    },
  },
})

const OSV = 'https://api.osv.dev/v1/query'
const HELD_OSV = 'https://osv.held.example/v1/query'
const ROUTES: Record<string, unknown> = {
  'https://registry.npmjs.org/left-pad': { versions: { '1.3.0': pkgVersion } },
  'https://registry.npmjs.org/proven-pad': provenMetadata('proven-pad', '2.0.0'),
  'https://registry.held.example/left-pad': provenMetadata('left-pad', '1.3.0'),
  'https://registry.npmjs.org/bare-pad': { versions: { '1.0.0': { name: 'bare-pad', version: '1.0.0', dist: {} } } },
  'https://registry.npmjs.org/plain-pad': { versions: { '1.0.0': { name: 'plain-pad', version: '1.0.0' } } },
  'https://registry.npmjs.org/single-pad': { name: 'single-pad', version: '1.0.0', dist: { integrity } },
  'https://registry.npmjs.org/gone-pad': { versions: {} },
  'https://registry.npmjs.org/half-pad': {
    versions: { '1.0.0': { name: 'half-pad', version: '1.0.0', provenance: {}, dist: { integrity, attestations: { provenance: {}, url: 'https://registry.npmjs.org/-/npm/v1/attestations/half-pad@1.0.0' } } } },
  },
  [OSV]: { vulns: [{ id: 'GHSA-0000', database_specific: { severity: 'CRITICAL' } }] },
  [HELD_OSV]: {},
  'https://example.com/sbom.json': { bomFormat: 'CycloneDX', metadata: { component: { name: 'other-pad', version: '9.9.9' } } },
  'https://held.example/sbom.json': { bomFormat: 'CycloneDX', metadata: { component: { name: 'left-pad', version: '1.3.0' } } },
  [NIP05_URL]: { names: { bob: other.pub } },
  [CORRECTIONS]: { ok: true },
}

/** A fetch the caller passes, answering from a table, so nothing leaves the process */
function routedFetch(routes: Record<string, unknown> = ROUTES): EvidenceFetch {
  return async (input) => {
    const url = String(input)
    if (url.endsWith('.tgz')) return { ...answer(null), arrayBuffer: async () => tarball.slice().buffer }
    return Object.hasOwn(routes, url) ? answer(routes[url]) : answer(null, false, 404)
  }
}
const tableFetch = routedFetch()
const osvAnswering = (body: unknown) => routedFetch({ ...ROUTES, [OSV]: body })

/** A fetch whose every answer is the body, with only the response fields given */
function bareFetch(body: unknown, fields: Record<string, unknown>): EvidenceFetch {
  return async () => ({
    ...fields,
    arrayBuffer: async () => new ArrayBuffer(0),
    json: async () => JSON.parse(JSON.stringify(body)) as unknown,
    text: async () => JSON.stringify(body),
  }) as unknown as EvidenceFetchResponse
}

/** A fetch that answers a GET alone */
const getOnlyFetch: EvidenceFetch = async (_input, init) => answer({}, init?.method === 'GET', init?.method === 'GET' ? 200 : 405)

/**
 * A relay socket the caller passes. It opens, or fails where it is not at the
 * one URL it serves, then sends each raw message, each event and EOSE, all in
 * microtasks.
 */
class RelaySocket implements NostrRelayWebSocket {
  private readonly listeners = new Map<string, NostrRelayWebSocketListener[]>()

  constructor(url: string, private readonly events: readonly unknown[], private readonly raw: ReadonlyArray<{ data?: unknown }>, serves: string | undefined) {
    queueMicrotask(() => this.emit(serves === undefined || url === serves ? 'open' : 'error', {}))
  }

  addEventListener(type: string, listener: NostrRelayWebSocketListener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  close(): void {}

  send(data: string): void {
    const request = JSON.parse(data) as unknown[]
    if (request[0] !== 'REQ') return
    queueMicrotask(() => {
      for (const message of this.raw) this.emit('message', message)
      for (const event of this.events) this.emit('message', { data: JSON.stringify(['EVENT', request[1], event]) })
      this.emit('message', { data: JSON.stringify(['EOSE', request[1]]) })
    })
  }

  private emit(type: string, event: { data?: unknown }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}

function relayOf(events: readonly unknown[], raw: ReadonlyArray<{ data?: unknown }> = [], serves?: string): NostrRelayWebSocketConstructor {
  return class extends RelaySocket {
    constructor(url: string) {
      super(url, events, raw, serves)
    }
  }
}
const listRelay = relayOf([listEvent])
const heldRelay = relayOf([listEvent], [], HELD_RELAY)
const relayWithout = (name: string) => relayOf([without(listEvent, name)])

// A call that leaves out its fetch or its WebSocket uses the global one, which
// answers here as the caller's does, so nothing leaves the process
beforeAll(() => {
  vi.stubGlobal('fetch', routedFetch())
  vi.stubGlobal('WebSocket', relayOf([listEvent]))
})

afterAll(() => {
  vi.unstubAllGlobals()
})

type Row = [string, string, unknown, () => unknown]

// Each row: what is called, the name Object.prototype holds, the value it holds, and the call.
// The call leaves that name out, so it must give what it gives while Object.prototype holds nothing.
const rows: Row[] = [
  // The requirement builders
  ['packageReleaseCompanionEvidenceRequirements with no options', 'maxAgeSeconds', 0, () => packageReleaseCompanionEvidenceRequirements(PKG)],
  ['packageReleaseCompanionEvidenceRequirements with no options', 'required', false, () => packageReleaseCompanionEvidenceRequirements(PKG)],
  ['packageReleaseCompanionEvidenceRequirements with options', 'maxAgeSeconds', 0, () => packageReleaseCompanionEvidenceRequirements(PKG, {})],
  ['packageReleaseCompanionEvidenceRequirements with options', 'required', false, () => packageReleaseCompanionEvidenceRequirements(PKG, {})],
  ['nip05DomainCompanionEvidenceRequirements with no options', 'maxAgeSeconds', 0, () => nip05DomainCompanionEvidenceRequirements(NIP05)],
  ['nip05DomainCompanionEvidenceRequirements with no options', 'required', false, () => nip05DomainCompanionEvidenceRequirements(NIP05)],
  ['listLabelerCompanionEvidenceRequirements with no options', 'maxAgeSeconds', 0, () => listLabelerCompanionEvidenceRequirements(LIST)],
  ['listLabelerCompanionEvidenceRequirements with no options', 'required', false, () => listLabelerCompanionEvidenceRequirements(LIST)],

  // The package release resolver
  ['resolvePackageReleaseCompanionEvidence', 'sbom', { subject: PKG }, () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: pkgVersion, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence', 'vulnerabilityReport', { subject: PKG, ok: true }, () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: pkgVersion, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence', 'provenance', true, () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: pkgVersion, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence for a digest subject', 'artefactDigest', abDigest, () => resolvePackageReleaseCompanionEvidence({ subject: AB_SUBJECT, packageVersion: provenPad, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence for a subject with no digest', 'digest', abDigest, () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: provenVersion, sbom, vulnerabilityReport: report, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence with no subject', 'subject', PKG, () => resolvePackageReleaseCompanionEvidence({ packageVersion: pkgVersion, sbom, vulnerabilityReport: report, checkedAt } as never)],
  ['resolvePackageReleaseCompanionEvidence with no package version', 'packageVersion', provenVersion, () => resolvePackageReleaseCompanionEvidence({ subject: PKG, sbom, vulnerabilityReport: report, checkedAt } as never)],
  ['resolvePackageReleaseCompanionEvidence, an SBOM and a report with no subject', 'subject', PKG, () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: pkgVersion, sbom: sbomOther, vulnerabilityReport: reportNoSubject, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, a package version with no name', 'name', 'left-pad', () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: without(provenVersion, 'name') as never, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, a package version with no version', 'version', '1.3.0', () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: without(provenVersion, 'version') as never, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, a package version with no dist', 'dist', { integrity: 'sha512-x' }, () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: without(provenVersion, 'dist') as never, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, a dist with no digest', 'integrity', 'sha512-x', () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: { ...provenVersion, dist: {} }, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, a dist with no digest', 'shasum', 'abc123', () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: { ...provenVersion, dist: {} }, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, a provenance statement with no result', 'verified', true, () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: { ...provenVersion, provenance: {} }, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, a digest with no algorithm', 'algorithm', 'sha256', () => resolvePackageReleaseCompanionEvidence({ subject: AB_SUBJECT, packageVersion: provenPad, artefactDigest: without(abDigest, 'algorithm') as never, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, a digest with no value', 'digest', 'ab'.repeat(32), () => resolvePackageReleaseCompanionEvidence({ subject: AB_SUBJECT, packageVersion: provenPad, artefactDigest: without(abDigest, 'digest') as never, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, an SBOM with no package name', 'packageName', 'left-pad', () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: pkgVersion, sbom: { format: 'cyclonedx', version: '1.3.0' }, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, an SBOM with no version', 'version', '1.3.0', () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: pkgVersion, sbom: { format: 'cyclonedx', packageName: 'left-pad' }, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, a report with no result', 'ok', false, () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: pkgVersion, vulnerabilityReport: { subject: PKG }, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, a report with no counts', 'critical', 1, () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: pkgVersion, vulnerabilityReport: { subject: PKG }, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, a report with no counts', 'high', 1, () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: pkgVersion, vulnerabilityReport: { subject: PKG }, checkedAt })],
  ['resolvePackageReleaseCompanionEvidence, a report with no findings', 'vulnerabilities', [{ id: 'GHSA-0000' }], () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: pkgVersion, vulnerabilityReport: { subject: PKG }, checkedAt })],

  // The package release collector
  ['collectPackageReleaseCompanionEvidence', 'registryUrl', 'https://registry.held.example', () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: tableFetch, checkedAt })],
  ['collectPackageReleaseCompanionEvidence', 'sbomUrl', 'https://held.example/sbom.json', () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: tableFetch, checkedAt })],
  ['collectPackageReleaseCompanionEvidence', 'sbom', { subject: PKG }, () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: tableFetch, checkedAt })],
  ['collectPackageReleaseCompanionEvidence', 'osv', { url: HELD_OSV }, () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: tableFetch, checkedAt })],
  ['collectPackageReleaseCompanionEvidence', 'provenance', true, () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: tableFetch, checkedAt })],
  ['collectPackageReleaseCompanionEvidence', 'timeoutMs', 'held', () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: tableFetch, checkedAt })],
  ['collectPackageReleaseCompanionEvidence', 'problem', 'held', () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: tableFetch, checkedAt })],
  ['collectPackageReleaseCompanionEvidence with no fetch given', 'fetch', 'held', () => collectPackageReleaseCompanionEvidence({ subject: PKG, checkedAt })],
  ['collectPackageReleaseCompanionEvidence asking OSV', 'url', HELD_OSV, () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: tableFetch, checkedAt, osv: true })],
  ['collectPackageReleaseCompanionEvidence asking OSV', 'vulnerabilityReport', { subject: PKG, ok: true }, () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: tableFetch, checkedAt, osv: true })],
  ['collectPackageReleaseCompanionEvidence asking OSV with its own options', 'url', HELD_OSV, () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: tableFetch, checkedAt, osv: {} })],
  ['collectPackageReleaseCompanionEvidence asking OSV with its own options', 'timeoutMs', 'held', () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: osvAnswering({}), checkedAt, timeoutMs: 30_000, osv: {} })],
  ['collectPackageReleaseCompanionEvidence for a digest subject', 'artefactDigest', abDigest, () => collectPackageReleaseCompanionEvidence({ subject: AB_SUBJECT, fetch: tableFetch, checkedAt })],
  ['collectPackageReleaseCompanionEvidence for a digest subject', 'fetchArtefactDigest', true, () => collectPackageReleaseCompanionEvidence({ subject: TARBALL_SUBJECT, fetch: tableFetch, checkedAt })],
  ['collectPackageReleaseCompanionEvidence for a package with provenance', 'verifyProvenance', true, () => collectPackageReleaseCompanionEvidence({ subject: PROVEN, fetch: tableFetch, checkedAt })],
  ['collectPackageReleaseCompanionEvidence, an SBOM and a report with no subject', 'subject', PKG, () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: tableFetch, checkedAt, sbom: sbomOther, vulnerabilityReport: reportNoSubject })],
  ['collectPackageReleaseCompanionEvidence with no subject', 'subject', PKG, () => collectPackageReleaseCompanionEvidence({ fetch: tableFetch, checkedAt } as never)],

  // The package release fetch helpers
  ['fetchNpmPackageVersionEvidence', 'registryUrl', 'https://registry.held.example', () => fetchNpmPackageVersionEvidence('left-pad', '1.3.0', { fetch: tableFetch })],
  ['fetchNpmPackageVersionEvidence', 'provenance', true, () => fetchNpmPackageVersionEvidence('left-pad', '1.3.0', { fetch: tableFetch })],
  ['fetchNpmPackageVersionEvidence', 'timeoutMs', 'held', () => fetchNpmPackageVersionEvidence('left-pad', '1.3.0', { fetch: tableFetch })],
  ['fetchNpmPackageVersionEvidence', 'problem', 'held', () => fetchNpmPackageVersionEvidence('left-pad', '1.3.0', { fetch: tableFetch })],
  ['fetchNpmPackageVersionEvidence with no options', 'fetch', 'held', () => fetchNpmPackageVersionEvidence('left-pad', '1.3.0')],
  ['fetchNpmPackageVersionEvidence, a dist with nothing in it', 'integrity', 'sha512-x', () => fetchNpmPackageVersionEvidence('bare-pad', '1.0.0', { fetch: tableFetch })],
  ['fetchNpmPackageVersionEvidence, a dist with nothing in it', 'shasum', 'abc123', () => fetchNpmPackageVersionEvidence('bare-pad', '1.0.0', { fetch: tableFetch })],
  ['fetchNpmPackageVersionEvidence, a dist with nothing in it', 'tarball', 'https://held.example/bare-pad.tgz', () => fetchNpmPackageVersionEvidence('bare-pad', '1.0.0', { fetch: tableFetch })],
  ['fetchNpmPackageVersionEvidence, a dist with nothing in it', 'attestations', { provenance: { predicateType: 'https://slsa.dev/provenance/v1' }, url: 'https://held.example/attestations' }, () => fetchNpmPackageVersionEvidence('bare-pad', '1.0.0', { fetch: tableFetch })],
  ['fetchNpmPackageVersionEvidence, a version with no dist', 'dist', { integrity: 'sha512-x' }, () => fetchNpmPackageVersionEvidence('plain-pad', '1.0.0', { fetch: tableFetch })],
  ['fetchNpmPackageVersionEvidence, a document of one version', 'versions', { '1.0.0': { name: 'single-pad', version: '1.0.0', provenance: true } }, () => fetchNpmPackageVersionEvidence('single-pad', '1.0.0', { fetch: tableFetch })],
  ['fetchNpmPackageVersionEvidence, a document without the version', '1.0.0', { name: 'gone-pad', version: '1.0.0', provenance: true }, () => fetchNpmPackageVersionEvidence('gone-pad', '1.0.0', { fetch: tableFetch })],
  ['fetchNpmPackageVersionEvidence, provenance with no result', 'verified', true, () => fetchNpmPackageVersionEvidence('half-pad', '1.0.0', { fetch: tableFetch })],
  ['fetchNpmPackageVersionEvidence, an attestation with no type', 'predicateType', 'https://slsa.dev/provenance/v1', () => fetchNpmPackageVersionEvidence('half-pad', '1.0.0', { fetch: tableFetch })],
  ['fetchNpmPackageVersionEvidence, an answer with no ok', 'ok', true, () => fetchNpmPackageVersionEvidence('left-pad', '1.3.0', { fetch: bareFetch(ROUTES['https://registry.npmjs.org/left-pad'], { status: 200 }) })],
  ['fetchNpmPackageVersionEvidence, an answer with no ok or status', 'status', 299, () => fetchNpmPackageVersionEvidence('left-pad', '1.3.0', { fetch: bareFetch(ROUTES['https://registry.npmjs.org/left-pad'], {}) })],
  ['fetchJsonSbomEvidence', 'subject', PKG, () => fetchJsonSbomEvidence('https://example.com/sbom.json', { fetch: tableFetch })],
  ['fetchJsonSbomEvidence', 'timeoutMs', 'held', () => fetchJsonSbomEvidence('https://example.com/sbom.json', { fetch: tableFetch })],
  ['fetchJsonSbomEvidence', 'problem', 'held', () => fetchJsonSbomEvidence('https://example.com/sbom.json', { fetch: tableFetch })],
  ['fetchJsonSbomEvidence with no options', 'fetch', 'held', () => fetchJsonSbomEvidence('https://example.com/sbom.json')],
  ['normaliseSbomEvidence, an SBOM that names no format', 'spdxVersion', 'SPDX-2.3', () => normaliseSbomEvidence({ name: 'left-pad', versionInfo: '1.3.0' })],
  ['normaliseSbomEvidence, an SBOM that names no format', 'bomFormat', 'CycloneDX', () => normaliseSbomEvidence({ metadata: { component: { name: 'left-pad', version: '1.3.0' } } })],
  ['normaliseSbomEvidence, an SPDX document with no packages', 'packages', [{ name: 'held-pad', versionInfo: '9.9.9' }], () => normaliseSbomEvidence({ spdxVersion: 'SPDX-2.3', name: 'left-pad', versionInfo: '1.3.0' })],
  ['normaliseSbomEvidence, an SPDX document with no name', 'name', 'held-pad', () => normaliseSbomEvidence({ spdxVersion: 'SPDX-2.3', versionInfo: '1.3.0' })],
  ['normaliseSbomEvidence, an SPDX document with no version', 'versionInfo', '9.9.9', () => normaliseSbomEvidence({ spdxVersion: 'SPDX-2.3', name: 'left-pad' })],
  ['normaliseSbomEvidence, an SPDX document with no subject', 'subject', PKG, () => normaliseSbomEvidence({ spdxVersion: 'SPDX-2.3', name: 'left-pad', versionInfo: '1.3.0' })],
  ['normaliseSbomEvidence, a CycloneDX document with no metadata', 'metadata', { component: { name: 'held-pad', version: '9.9.9' } }, () => normaliseSbomEvidence({ bomFormat: 'CycloneDX', subject: PKG })],
  ['normaliseSbomEvidence, a CycloneDX document with no component', 'component', { name: 'held-pad', version: '9.9.9' }, () => normaliseSbomEvidence({ bomFormat: 'CycloneDX', metadata: {}, subject: PKG })],
  ['normaliseSbomEvidence, a CycloneDX component with no version', 'version', '9.9.9', () => normaliseSbomEvidence({ bomFormat: 'CycloneDX', metadata: { component: { name: 'left-pad' } } })],
  ['normaliseSbomEvidence, a CycloneDX document with no subject', 'subject', PKG, () => normaliseSbomEvidence({ bomFormat: 'CycloneDX', metadata: { component: { name: 'left-pad', version: '1.3.0' } } })],
  ['fetchOsvVulnerabilityReport', 'url', HELD_OSV, () => fetchOsvVulnerabilityReport(PKG, { fetch: tableFetch })],
  ['fetchOsvVulnerabilityReport', 'timeoutMs', 'held', () => fetchOsvVulnerabilityReport(PKG, { fetch: tableFetch })],
  ['fetchOsvVulnerabilityReport', 'problem', 'held', () => fetchOsvVulnerabilityReport(PKG, { fetch: tableFetch })],
  ['fetchOsvVulnerabilityReport with no options', 'fetch', 'held', () => fetchOsvVulnerabilityReport(PKG)],
  ['fetchOsvVulnerabilityReport, an answer with no findings', 'vulns', [{ id: 'GHSA-0000', database_specific: { severity: 'CRITICAL' } }], () => fetchOsvVulnerabilityReport(PKG, { fetch: osvAnswering({}) })],
  ['fetchOsvVulnerabilityReport, a finding with no severity', 'database_specific', { severity: 'CRITICAL' }, () => fetchOsvVulnerabilityReport(PKG, { fetch: osvAnswering({ vulns: [{ id: 'GHSA-0000' }] }) })],
  ['fetchOsvVulnerabilityReport, a finding with no severity', 'severity', [{ type: 'CVSS_V3', score: 'CRITICAL' }], () => fetchOsvVulnerabilityReport(PKG, { fetch: osvAnswering({ vulns: [{ id: 'GHSA-0000' }] }) })],
  ['fetchOsvVulnerabilityReport, a severity with no score', 'score', 'CRITICAL', () => fetchOsvVulnerabilityReport(PKG, { fetch: osvAnswering({ vulns: [{ id: 'GHSA-0000', severity: [{ type: 'CVSS_V3' }] }] }) })],
  ['fetchOsvVulnerabilityReport, a severity with no type', 'type', 'HIGH', () => fetchOsvVulnerabilityReport(PKG, { fetch: osvAnswering({ vulns: [{ id: 'GHSA-0000', severity: [{ score: '5.0' }] }] }) })],
  ['fetchOsvVulnerabilityReport, an answer with no ok', 'ok', true, () => fetchOsvVulnerabilityReport(PKG, { fetch: bareFetch({}, { status: 200 }) })],

  // NIP-05 and domain
  ['resolveNip05DomainCompanionEvidence', 'nip05Document', nip05Document, () => resolveNip05DomainCompanionEvidence({ subject: NIP05, checkedAt })],
  ['resolveNip05DomainCompanionEvidence', 'httpsProbe', { ok: true }, () => resolveNip05DomainCompanionEvidence({ subject: NIP05, checkedAt })],
  ['resolveNip05DomainCompanionEvidence', 'dnsOwnerCheck', dnsOwnerCheck, () => resolveNip05DomainCompanionEvidence({ subject: NIP05, checkedAt })],
  ['resolveNip05DomainCompanionEvidence with a document given', 'expectedPubkey', unexpectedPubkey, () => resolveNip05DomainCompanionEvidence({ subject: NIP05, checkedAt, nip05Document })],
  ['resolveNip05DomainCompanionEvidence, a document that does not name alice', 'alice', other.pub, () => resolveNip05DomainCompanionEvidence({ subject: NIP05, checkedAt, nip05Document: { names: {} } })],
  ['resolveNip05DomainCompanionEvidence, a document with no names', 'names', nip05Document.names, () => resolveNip05DomainCompanionEvidence({ subject: NIP05, checkedAt, nip05Document: {} as never })],
  ['resolveNip05DomainCompanionEvidence, a probe with no status', 'status', 503, () => resolveNip05DomainCompanionEvidence({ subject: NIP05, checkedAt, httpsProbe: { ok: true } })],
  ['resolveNip05DomainCompanionEvidence, a probe with no URL', 'url', 'https://other.example/', () => resolveNip05DomainCompanionEvidence({ subject: NIP05, checkedAt, httpsProbe: { ok: true } })],
  ['resolveNip05DomainCompanionEvidence, a probe with no result', 'ok', true, () => resolveNip05DomainCompanionEvidence({ subject: NIP05, checkedAt, httpsProbe: { status: 200 } as never })],
  ['resolveNip05DomainCompanionEvidence, a DNS check with no result', 'matched', true, () => resolveNip05DomainCompanionEvidence({ subject: NIP05, checkedAt, dnsOwnerCheck: { domain: 'example.com' } as never })],
  ['resolveNip05DomainCompanionEvidence, a DNS check with no domain', 'domain', 'example.com', () => resolveNip05DomainCompanionEvidence({ subject: NIP05, checkedAt, dnsOwnerCheck: { matched: true } as never })],
  ['resolveNip05DomainCompanionEvidence for a domain', 'name', 'alice', () => resolveNip05DomainCompanionEvidence({ subject: DOMAIN, checkedAt, nip05Document })],
  ['resolveNip05DomainCompanionEvidence with no subject', 'subject', NIP05, () => resolveNip05DomainCompanionEvidence({ checkedAt, nip05Document, httpsProbe, dnsOwnerCheck } as never)],
  ['collectNip05DomainCompanionEvidence', 'nip05Document', nip05Document, () => collectNip05DomainCompanionEvidence({ subject: NIP05, fetch: tableFetch, checkedAt })],
  ['collectNip05DomainCompanionEvidence', 'checkDnsOwner', () => true, () => collectNip05DomainCompanionEvidence({ subject: NIP05, fetch: tableFetch, checkedAt })],
  ['collectNip05DomainCompanionEvidence', 'timeoutMs', 'held', () => collectNip05DomainCompanionEvidence({ subject: NIP05, fetch: tableFetch, checkedAt })],
  ['collectNip05DomainCompanionEvidence', 'problem', 'held', () => collectNip05DomainCompanionEvidence({ subject: NIP05, fetch: tableFetch, checkedAt })],
  ['collectNip05DomainCompanionEvidence with a DNS check given', 'dnsOwnerCheck', dnsOwnerCheck, () => collectNip05DomainCompanionEvidence({ subject: NIP05, fetch: tableFetch, checkedAt, checkDnsOwner: () => false })],
  ['collectNip05DomainCompanionEvidence, a DNS check answering with no result', 'matched', true, () => collectNip05DomainCompanionEvidence({ subject: NIP05, fetch: tableFetch, checkedAt, checkDnsOwner: () => ({ domain: 'example.com' }) as never })],
  ['collectNip05DomainCompanionEvidence for a name it does not serve', 'httpsProbe', { ok: true }, () => collectNip05DomainCompanionEvidence({ subject: canonicalNip05Subject('carol@example.com'), fetch: tableFetch, checkedAt })],
  ['collectNip05DomainCompanionEvidence with a document given', 'expectedPubkey', unexpectedPubkey, () => collectNip05DomainCompanionEvidence({ subject: NIP05, fetch: tableFetch, checkedAt, nip05Document })],
  ['collectNip05DomainCompanionEvidence with no fetch given', 'fetch', 'held', () => collectNip05DomainCompanionEvidence({ subject: NIP05, checkedAt })],
  ['collectNip05DomainCompanionEvidence for a domain', 'name', 'alice', () => collectNip05DomainCompanionEvidence({ subject: DOMAIN, fetch: tableFetch, checkedAt })],
  ['collectNip05DomainCompanionEvidence with no subject', 'subject', NIP05, () => collectNip05DomainCompanionEvidence({ fetch: tableFetch, checkedAt } as never)],
  ['fetchNip05DocumentEvidence', 'timeoutMs', 'held', () => fetchNip05DocumentEvidence(NIP05, { fetch: tableFetch })],
  ['fetchNip05DocumentEvidence', 'problem', 'held', () => fetchNip05DocumentEvidence(NIP05, { fetch: tableFetch })],
  ['fetchNip05DocumentEvidence with no options', 'fetch', 'held', () => fetchNip05DocumentEvidence(NIP05)],
  ['fetchNip05DocumentEvidence, a document with no names', 'names', nip05Document.names, () => fetchNip05DocumentEvidence(NIP05, { fetch: routedFetch({ [NIP05_URL]: {} }) })],
  ['fetchNip05DocumentEvidence for a domain', 'name', 'alice', () => fetchNip05DocumentEvidence(DOMAIN, { fetch: tableFetch })],
  ['probeHttpsService', 'method', 'POST', () => probeHttpsService(NIP05, { fetch: getOnlyFetch })],
  ['probeHttpsService', 'timeoutMs', 'held', () => probeHttpsService(NIP05, { fetch: tableFetch })],
  ['probeHttpsService', 'problem', 'held', () => probeHttpsService(NIP05, { fetch: tableFetch })],
  ['probeHttpsService with no options', 'fetch', 'held', () => probeHttpsService(NIP05)],
  ['probeHttpsService for a domain', 'name', 'alice', () => probeHttpsService(DOMAIN, { fetch: tableFetch })],
  ['probeHttpsService, an answer with no ok', 'ok', true, () => probeHttpsService(NIP05, { fetch: bareFetch({}, { status: 200 }) })],
  ['probeHttpsService, an answer with no status', 'status', 299, () => probeHttpsService(NIP05, { fetch: bareFetch({}, { ok: true }) })],

  // List labeler
  ...(['content', 'kind', 'tags', 'pubkey', 'id', 'sig', 'created_at'] as const).map((name): Row => [
    `resolveListLabelerCompanionEvidence, a signed list event with no ${name}`, name, listEvent[name],
    () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, listEvent: without(listEvent, name) as never })]),
  ['resolveListLabelerCompanionEvidence', 'listEvent', listEventCopy, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt })],
  ['resolveListLabelerCompanionEvidence', 'sampleReview', { reviewedItems: 1000 }, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt })],
  ['resolveListLabelerCompanionEvidence', 'correctionChannel', { reachable: true, url: 'https://other.example/' }, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt })],
  ['resolveListLabelerCompanionEvidence with an unsigned event', 'requireSignature', false, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, listEvent: listEventUnsigned })],
  ['resolveListLabelerCompanionEvidence with no subject', 'subject', LIST, () => resolveListLabelerCompanionEvidence({ checkedAt, listEvent } as never)],
  ['resolveListLabelerCompanionEvidence, a review with no requirement', 'requiredItems', 5, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, sampleReview: { reviewedItems: 2 } })],
  ['resolveListLabelerCompanionEvidence, a review with no count', 'reviewedItems', 10, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, sampleReview: {} as never })],
  ['resolveListLabelerCompanionEvidence, a channel with no result', 'reachable', true, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, correctionChannel: { url: CORRECTIONS } as never })],
  ['resolveListLabelerCompanionEvidence, a channel with no URL', 'url', CORRECTIONS, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, correctionChannel: { reachable: true } as never })],
  ['resolveListLabelerCompanionEvidence, an event with no signature', 'sig', listEvent.sig, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, listEvent: without(listEvent, 'sig') as never })],
  ['resolveListLabelerCompanionEvidence, an event with no id', 'id', listEvent.id, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, listEvent: without(listEvent, 'id') as never })],
  ['resolveListLabelerCompanionEvidence, an event with no time', 'created_at', listEvent.created_at, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, listEvent: without(listEvent, 'created_at') as never })],
  ['resolveListLabelerCompanionEvidence, an event with no tags, signatures not required', 'tags', listEvent.tags, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, requireSignature: false, listEvent: without(listEvent, 'tags') as never })],
  ['resolveListLabelerCompanionEvidence, an event with no kind, signatures not required', 'kind', 30000, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, requireSignature: false, listEvent: without(listEvent, 'kind') as never })],
  ['resolveListLabelerCompanionEvidence, an event with no pubkey, signatures not required', 'pubkey', listOwner.pub, () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, requireSignature: false, listEvent: without(listEvent, 'pubkey') as never })],
  ['collectListLabelerCompanionEvidence', 'sampleReview', { reviewedItems: 1000 }, () => collectListLabelerCompanionEvidence({ subject: LIST, fetch: tableFetch, checkedAt })],
  ['collectListLabelerCompanionEvidence', 'correctionChannel', { reachable: true, url: 'https://other.example/' }, () => collectListLabelerCompanionEvidence({ subject: LIST, fetch: tableFetch, checkedAt })],
  ['collectListLabelerCompanionEvidence', 'listEvent', listEventCopy, () => collectListLabelerCompanionEvidence({ subject: LIST, fetch: tableFetch, checkedAt })],
  ['collectListLabelerCompanionEvidence', 'timeoutMs', 'held', () => collectListLabelerCompanionEvidence({ subject: LIST, fetch: tableFetch, checkedAt })],
  ['collectListLabelerCompanionEvidence', 'problem', 'held', () => collectListLabelerCompanionEvidence({ subject: LIST, fetch: tableFetch, checkedAt })],
  ['collectListLabelerCompanionEvidence with a relay socket given', 'relayUrl', HELD_RELAY, () => collectListLabelerCompanionEvidence({ subject: LIST, fetch: tableFetch, checkedAt, WebSocket: heldRelay })],
  ['collectListLabelerCompanionEvidence with an unsigned event given', 'requireSignature', false, () => collectListLabelerCompanionEvidence({ subject: LIST, fetch: tableFetch, checkedAt, listEvent: listEventUnsigned })],
  ['collectListLabelerCompanionEvidence with no socket given', 'WebSocket', 'held', () => collectListLabelerCompanionEvidence({ subject: LIST, fetch: tableFetch, checkedAt, relayUrl: RELAY })],
  ['collectListLabelerCompanionEvidence probing a correction channel with no fetch given', 'fetch', 'held', () => collectListLabelerCompanionEvidence({ subject: LIST, checkedAt, correctionChannel: CORRECTIONS })],
  ['collectListLabelerCompanionEvidence with no subject', 'subject', LIST, () => collectListLabelerCompanionEvidence({ fetch: tableFetch, checkedAt, listEvent } as never)],
  ['probeCorrectionChannel', 'timeoutMs', 'held', () => probeCorrectionChannel(CORRECTIONS, { fetch: tableFetch })],
  ['probeCorrectionChannel', 'problem', 'held', () => probeCorrectionChannel(CORRECTIONS, { fetch: tableFetch })],
  ['probeCorrectionChannel with no options', 'fetch', 'held', () => probeCorrectionChannel(CORRECTIONS)],
  ['probeCorrectionChannel, an answer with no ok', 'ok', true, () => probeCorrectionChannel(CORRECTIONS, { fetch: bareFetch({}, { status: 200 }) })],
  ['fetchAddressableEventFromRelay', 'timeoutMs', 'held', () => fetchAddressableEventFromRelay({ relayUrl: RELAY, subject: LIST, WebSocket: listRelay })],
  ['fetchAddressableEventFromRelay', 'problem', 'held', () => fetchAddressableEventFromRelay({ relayUrl: RELAY, subject: LIST, WebSocket: listRelay })],
  ['fetchAddressableEventFromRelay with no socket given', 'WebSocket', 'held', () => fetchAddressableEventFromRelay({ relayUrl: RELAY, subject: LIST })],
  ['fetchAddressableEventFromRelay with no relay URL', 'relayUrl', HELD_RELAY, () => fetchAddressableEventFromRelay({ subject: LIST, WebSocket: heldRelay } as never)],
  ['fetchAddressableEventFromRelay with no subject', 'subject', LIST, () => fetchAddressableEventFromRelay({ relayUrl: RELAY, WebSocket: listRelay } as never)],
  ['fetchAddressableEventFromRelay, an event with no signature', 'sig', listEvent.sig, () => fetchAddressableEventFromRelay({ relayUrl: RELAY, subject: LIST, WebSocket: relayWithout('sig') })],
  ['fetchAddressableEventFromRelay, an event with no id', 'id', listEvent.id, () => fetchAddressableEventFromRelay({ relayUrl: RELAY, subject: LIST, WebSocket: relayWithout('id') })],
  ['fetchAddressableEventFromRelay, an event with no pubkey', 'pubkey', listEvent.pubkey, () => fetchAddressableEventFromRelay({ relayUrl: RELAY, subject: LIST, WebSocket: relayWithout('pubkey') })],
  ['fetchAddressableEventFromRelay, an event with no kind', 'kind', listEvent.kind, () => fetchAddressableEventFromRelay({ relayUrl: RELAY, subject: LIST, WebSocket: relayWithout('kind') })],
  ['fetchAddressableEventFromRelay, an event with no time', 'created_at', listEvent.created_at, () => fetchAddressableEventFromRelay({ relayUrl: RELAY, subject: LIST, WebSocket: relayWithout('created_at') })],
  ['fetchAddressableEventFromRelay, an event with no content', 'content', listEvent.content, () => fetchAddressableEventFromRelay({ relayUrl: RELAY, subject: LIST, WebSocket: relayWithout('content') })],
  ['fetchAddressableEventFromRelay, an event with no tags', 'tags', listEvent.tags, () => fetchAddressableEventFromRelay({ relayUrl: RELAY, subject: LIST, WebSocket: relayWithout('tags') })],
]

describe('the companion evidence, while Object.prototype holds a field it reads by name', () => {
  it.each(rows)('%s reads %s left out as left out', async (_call, name, value, run) => {
    const expected = await outcomeAsync(async () => run())

    expect(await outcomeWhileHeldAsync(name, value, async () => run())).toEqual(expected)
  })
})

// The time evidence is checked at is read from the clock where it is left out, so the clock is fixed here
const clockRows: Row[] = [
  ['resolvePackageReleaseCompanionEvidence', 'checkedAt', 1, () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: pkgVersion })],
  ['collectPackageReleaseCompanionEvidence', 'checkedAt', 1, () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: tableFetch })],
  ['resolveNip05DomainCompanionEvidence', 'checkedAt', 1, () => resolveNip05DomainCompanionEvidence({ subject: NIP05 })],
  ['collectNip05DomainCompanionEvidence', 'checkedAt', 1, () => collectNip05DomainCompanionEvidence({ subject: NIP05, fetch: tableFetch })],
  ['resolveListLabelerCompanionEvidence', 'checkedAt', 1, () => resolveListLabelerCompanionEvidence({ subject: LIST })],
  ['collectListLabelerCompanionEvidence', 'checkedAt', 1, () => collectListLabelerCompanionEvidence({ subject: LIST, fetch: tableFetch })],
]

describe('the companion evidence, where the time it was checked is left out', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'], now: checkedAt * 1000 })
  })

  afterAll(() => {
    vi.useRealTimers()
  })

  it.each(clockRows)('%s reads %s left out as left out', async (_call, name, value, run) => {
    const expected = await outcomeAsync(async () => run())

    expect(await outcomeWhileHeldAsync(name, value, async () => run())).toEqual(expected)
  })
})

// Every call above, and those that leave out every optional option or give every one
const calls: Array<[string, () => unknown]> = [
  ...[...rows, ...clockRows].map(([call, name, , run]): [string, () => unknown] => [`${call} (${name})`, run]),
  // Every optional option left out
  ['packageReleaseCompanionEvidenceRequirements with options', () => packageReleaseCompanionEvidenceRequirements(PKG, {})],
  ['nip05DomainCompanionEvidenceRequirements with options', () => nip05DomainCompanionEvidenceRequirements(NIP05, {})],
  ['listLabelerCompanionEvidenceRequirements with options', () => listLabelerCompanionEvidenceRequirements(LIST, {})],
  ['resolvePackageReleaseCompanionEvidence with every option left out', () => resolvePackageReleaseCompanionEvidence({ subject: PKG, packageVersion: pkgVersion })],
  ['collectPackageReleaseCompanionEvidence with every option left out', () => collectPackageReleaseCompanionEvidence({ subject: PKG })],
  ['collectPackageReleaseCompanionEvidence for a digest subject with every option left out', () => collectPackageReleaseCompanionEvidence({ subject: AB_SUBJECT })],
  ['fetchNpmPackageVersionEvidence with only a fetch', () => fetchNpmPackageVersionEvidence('left-pad', '1.3.0', { fetch: tableFetch })],
  ['fetchJsonSbomEvidence with only a fetch', () => fetchJsonSbomEvidence('https://example.com/sbom.json', { fetch: tableFetch })],
  ['fetchOsvVulnerabilityReport with only a fetch', () => fetchOsvVulnerabilityReport(PKG, { fetch: tableFetch })],
  ['normaliseSbomEvidence of an SPDX document with no subject', () => normaliseSbomEvidence({ spdxVersion: 'SPDX-2.3', packages: [{ name: 'left-pad', versionInfo: '1.3.0' }] })],
  ['normaliseSbomEvidence of a CycloneDX document with no subject', () => normaliseSbomEvidence({ bomFormat: 'CycloneDX', metadata: { component: { name: 'left-pad', version: '1.3.0' } } })],
  ['resolveNip05DomainCompanionEvidence with every option left out', () => resolveNip05DomainCompanionEvidence({ subject: NIP05 })],
  ['collectNip05DomainCompanionEvidence with every option left out', () => collectNip05DomainCompanionEvidence({ subject: NIP05 })],
  ['collectNip05DomainCompanionEvidence for a domain with every option left out', () => collectNip05DomainCompanionEvidence({ subject: DOMAIN })],
  ['fetchNip05DocumentEvidence with only a fetch', () => fetchNip05DocumentEvidence(NIP05, { fetch: tableFetch })],
  ['probeHttpsService with only a fetch', () => probeHttpsService(NIP05, { fetch: tableFetch })],
  ['probeHttpsService for a domain with only a fetch', () => probeHttpsService(DOMAIN, { fetch: tableFetch })],
  ['resolveListLabelerCompanionEvidence with every option left out', () => resolveListLabelerCompanionEvidence({ subject: LIST })],
  ['collectListLabelerCompanionEvidence with every option left out', () => collectListLabelerCompanionEvidence({ subject: LIST })],
  ['probeCorrectionChannel with only a fetch', () => probeCorrectionChannel(CORRECTIONS, { fetch: tableFetch })],
  ['fetchAddressableEventFromRelay with only a relay URL and a subject', () => fetchAddressableEventFromRelay({ relayUrl: RELAY, subject: LIST })],
  // Every option given
  ['packageReleaseCompanionEvidenceRequirements with every option', () => packageReleaseCompanionEvidenceRequirements(PKG, { maxAgeSeconds: 60, required: false })],
  ['nip05DomainCompanionEvidenceRequirements with every option', () => nip05DomainCompanionEvidenceRequirements(NIP05, { maxAgeSeconds: 60, required: false })],
  ['listLabelerCompanionEvidenceRequirements with every option', () => listLabelerCompanionEvidenceRequirements(LIST, { maxAgeSeconds: 60, required: false })],
  ['resolvePackageReleaseCompanionEvidence with every option', () => resolvePackageReleaseCompanionEvidence({
    artefactDigest: abDigest, checkedAt, packageVersion: provenPad, sbom: { format: 'spdx', packageName: 'proven-pad', subject: AB_SUBJECT, version: '2.0.0' }, subject: AB_SUBJECT, vulnerabilityReport: { ...report, subject: AB_SUBJECT },
  })],
  ['collectPackageReleaseCompanionEvidence with every option', () => collectPackageReleaseCompanionEvidence({
    artefactDigest: abDigest, checkedAt, fetch: tableFetch, fetchArtefactDigest: true, osv: { url: OSV, timeoutMs: 1_000 }, registryUrl: 'https://registry.npmjs.org', sbom, sbomUrl: 'https://example.com/sbom.json', subject: AB_SUBJECT, timeoutMs: Infinity, verifyProvenance: () => true, vulnerabilityReport: report,
  })],
  ['collectPackageReleaseCompanionEvidence with every option it fetches with', () => collectPackageReleaseCompanionEvidence({
    checkedAt, fetch: tableFetch, fetchArtefactDigest: true, osv: { url: OSV, timeoutMs: Infinity }, registryUrl: 'https://registry.npmjs.org/', sbomUrl: 'https://example.com/sbom.json', subject: TARBALL_SUBJECT, timeoutMs: Infinity, verifyProvenance: packageVersion => packageVersion.provenance,
  })],
  ['collectPackageReleaseCompanionEvidence asking OSV', () => collectPackageReleaseCompanionEvidence({ subject: PKG, fetch: tableFetch, osv: true, timeoutMs: Infinity })],
  ['fetchNpmPackageVersionEvidence with every option', () => fetchNpmPackageVersionEvidence('left-pad', '1.3.0', { fetch: tableFetch, registryUrl: 'https://registry.npmjs.org/', timeoutMs: Infinity })],
  ['fetchNpmPackageVersionEvidence of a package with provenance', () => fetchNpmPackageVersionEvidence('proven-pad', '2.0.0', { fetch: tableFetch })],
  ['fetchJsonSbomEvidence with every option', () => fetchJsonSbomEvidence('https://example.com/sbom.json', { fetch: tableFetch, subject: PKG, timeoutMs: Infinity })],
  ['fetchOsvVulnerabilityReport with every option', () => fetchOsvVulnerabilityReport(PKG, { fetch: tableFetch, timeoutMs: Infinity, url: OSV })],
  ['resolveNip05DomainCompanionEvidence with every option', () => resolveNip05DomainCompanionEvidence({ checkedAt, dnsOwnerCheck, expectedPubkey: other.pub, httpsProbe, nip05Document, subject: NIP05 })],
  ['collectNip05DomainCompanionEvidence with every option', () => collectNip05DomainCompanionEvidence({
    checkedAt, checkDnsOwner: () => true, dnsOwnerCheck, expectedPubkey: other.pub, fetch: tableFetch, httpsProbe, nip05Document, subject: NIP05, timeoutMs: Infinity,
  })],
  ['collectNip05DomainCompanionEvidence with every option it checks with', () => collectNip05DomainCompanionEvidence({
    checkedAt, checkDnsOwner: () => ({ domain: 'example.com', matched: true }), expectedPubkey: other.pub, fetch: tableFetch, subject: NIP05, timeoutMs: Infinity,
  })],
  ['fetchNip05DocumentEvidence with every option', () => fetchNip05DocumentEvidence(NIP05, { fetch: tableFetch, timeoutMs: Infinity })],
  ['probeHttpsService with every option', () => probeHttpsService(NIP05, { fetch: tableFetch, method: 'HEAD', timeoutMs: Infinity })],
  ['resolveListLabelerCompanionEvidence with every option', () => resolveListLabelerCompanionEvidence({ checkedAt, correctionChannel, listEvent, requireSignature: true, sampleReview, subject: LIST })],
  ['collectListLabelerCompanionEvidence with every option', () => collectListLabelerCompanionEvidence({
    checkedAt, correctionChannel, fetch: tableFetch, listEvent, relayUrl: RELAY, requireSignature: true, sampleReview, subject: LIST, timeoutMs: Infinity, WebSocket: listRelay,
  })],
  ['collectListLabelerCompanionEvidence with every option it fetches with', () => collectListLabelerCompanionEvidence({
    checkedAt, correctionChannel: CORRECTIONS, fetch: tableFetch, relayUrl: RELAY, requireSignature: true, sampleReview, subject: LIST, timeoutMs: Infinity, WebSocket: listRelay,
  })],
  ['probeCorrectionChannel with every option', () => probeCorrectionChannel(CORRECTIONS, { fetch: tableFetch, timeoutMs: Infinity })],
  ['fetchAddressableEventFromRelay with every option', () => fetchAddressableEventFromRelay({ relayUrl: RELAY, subject: LIST, timeoutMs: Infinity, WebSocket: listRelay })],
  // Observations with their optional fields left out
  ['resolvePackageReleaseCompanionEvidence with observations that leave out their fields', () => resolvePackageReleaseCompanionEvidence({
    artefactDigest: {} as never, checkedAt, packageVersion: { name: 'left-pad', version: '1.3.0' }, sbom: {}, subject: AB_SUBJECT, vulnerabilityReport: { subject: AB_SUBJECT },
  })],
  ['resolveNip05DomainCompanionEvidence with observations that leave out their fields', () => resolveNip05DomainCompanionEvidence({
    checkedAt, dnsOwnerCheck: {} as never, httpsProbe: {} as never, nip05Document: { names: {} }, subject: NIP05,
  })],
  ['resolveListLabelerCompanionEvidence with observations that leave out their fields', () => resolveListLabelerCompanionEvidence({
    checkedAt, correctionChannel: {} as never, listEvent: {} as never, requireSignature: false, sampleReview: {} as never, subject: LIST,
  })],
  ['fetchOsvVulnerabilityReport of findings that leave out their fields', () => fetchOsvVulnerabilityReport(PKG, { fetch: osvAnswering({ vulns: [{}, { database_specific: {} }, { severity: [{}] }] }) })],
  ['normaliseSbomEvidence of documents that leave out their fields', () => [
    normaliseSbomEvidence({ spdxVersion: 'SPDX-2.3', packages: [{}] }, PKG),
    normaliseSbomEvidence({ bomFormat: 'CycloneDX', metadata: { component: {} } }, PKG),
  ]],
  ['fetchAddressableEventFromRelay of messages and events that leave out their fields', () => fetchAddressableEventFromRelay({
    relayUrl: RELAY, subject: LIST, WebSocket: relayOf([{}, without(listEvent, 'sig'), without(listEvent, 'tags')], [{}, { data: 'not json' }]),
  })],
]

describe('the companion evidence reads nothing by name through Object.prototype', () => {
  it.each(calls)('%s', async (_call, run) => {
    expect(await readsThroughPrototype(run)).toEqual([])
  })
})

// Answers, records and attestations that leave a field out, a deadline lifted with Infinity, and
// a tag with no value of its own: sites the rows above do not tell apart
describe('the companion evidence, on answers that leave a field out', () => {
  const answerWith = (body: unknown, fields: Record<string, unknown> = { ok: true, status: 200 }): EvidenceFetchResponse => {
    const text = JSON.stringify(body)
    return { ...fields, arrayBuffer: async () => tarball.slice().buffer, json: async () => JSON.parse(text) as unknown, text: async () => text } as unknown as EvidenceFetchResponse
  }
  const routesOf = (table: Record<string, unknown>, late = 0): EvidenceFetch => async input => {
    if (late > 0) await new Promise(settle => setTimeout(settle, late))
    const url = String(input)
    if (url.endsWith('.tgz')) return answerWith(null)
    return Object.hasOwn(table, url) ? answerWith(table[url]) : answerWith(null, { ok: false, status: 404 })
  }
  const versionOf = (name: string, v: string, extra: Record<string, unknown>) => ({ versions: { [v]: { name, version: v, ...extra } } })
  const lateRegistry = routesOf({ 'https://registry.npmjs.org/left-pad': versionOf('left-pad', '1.3.0', { provenance: true, dist: { integrity } }) }, 5)
  const slowRelay = class {
    private readonly listeners = new Map<string, NostrRelayWebSocketListener[]>()
    constructor() { queueMicrotask(() => this.emit('open', {})) }
    addEventListener(type: string, listener: NostrRelayWebSocketListener) { this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]) }
    send(data: string) {
      const request = JSON.parse(data) as unknown[]
      if (request[0] === 'REQ') setTimeout(() => {
        this.emit('message', { data: JSON.stringify(['EVENT', request[1], listEvent]) })
        this.emit('message', { data: JSON.stringify(['EOSE', request[1]]) })
      }, 5)
    }
    close() {}
    private emit(type: string, event: { data?: unknown }) { for (const listener of this.listeners.get(type) ?? []) listener(event) }
  }
  const valuelessD = signEvent({ kind: 30000, tags: [['d']], content: '', created_at: checkedAt - 100 }, listOwner.priv)
  const emptyFirstTag = signEvent({ kind: 30000, tags: [[], ['d', 'mylist'], ['p', other.pub]], content: '', created_at: checkedAt - 100 }, listOwner.priv)

  const rows: Row[] = [
    ['fetchNpmPackageVersionEvidence with the deadline lifted', 'ms', 0, () => fetchNpmPackageVersionEvidence('left-pad', '1.3.0', { fetch: lateRegistry, timeoutMs: Infinity })],
    ['collectPackageReleaseCompanionEvidence with the deadline lifted', 'ms', 0, () => collectPackageReleaseCompanionEvidence({ subject: PKG, checkedAt, fetch: lateRegistry, timeoutMs: Infinity })],
    ['fetchAddressableEventFromRelay with the deadline lifted', 'ms', 0, () => fetchAddressableEventFromRelay({ relayUrl: 'wss://r.example', subject: LIST, WebSocket: slowRelay as unknown as NostrRelayWebSocketConstructor, timeoutMs: Infinity })],
    ['fetchNpmPackageVersionEvidence, an attestation with no provenance', 'provenance', { predicateType: 'https://slsa.dev/provenance/v1' }, () => fetchNpmPackageVersionEvidence('att-pad', '1.0.0', { fetch: routesOf({ 'https://registry.npmjs.org/att-pad': versionOf('att-pad', '1.0.0', { dist: { integrity, attestations: { url: 'https://registry.npmjs.org/-/npm/v1/attestations/att-pad@1.0.0' } } }) }) })],
    ['fetchNpmPackageVersionEvidence, an attestation with no URL', 'url', 'https://held.example/attestation', () => fetchNpmPackageVersionEvidence('att-pad', '1.0.0', { fetch: routesOf({ 'https://registry.npmjs.org/att-pad': versionOf('att-pad', '1.0.0', { dist: { integrity, attestations: { provenance: { predicateType: 'https://slsa.dev/provenance/v1' } } } }) }) })],
    ['fetchNpmPackageVersionEvidence, a record with no name', 'name', 'anon-pad', () => fetchNpmPackageVersionEvidence('anon-pad', '1.0.0', { fetch: routesOf({ 'https://registry.npmjs.org/anon-pad': { versions: { '1.0.0': { version: '1.0.0', provenance: true, dist: { integrity } } } } }) })],
    ['fetchNpmPackageVersionEvidence, a record with no version', 'version', '1.0.0', () => fetchNpmPackageVersionEvidence('anon-pad', '1.0.0', { fetch: routesOf({ 'https://registry.npmjs.org/anon-pad': { versions: { '1.0.0': { name: 'anon-pad', provenance: true, dist: { integrity } } } } }) })],
    ['fetchJsonSbomEvidence, an answer with no ok', 'ok', true, () => fetchJsonSbomEvidence('https://example.com/sbom.json', { fetch: async () => answerWith({ bomFormat: 'CycloneDX', metadata: { component: { name: 'left-pad', version: '1.3.0' } } }, { status: 200 }) })],
    ['fetchNip05DocumentEvidence, an answer with no ok', 'ok', true, () => fetchNip05DocumentEvidence(NIP05, { fetch: async () => answerWith({ names: { alice: listOwner.pub } }, { status: 200 }) })],
    ['collectNip05DomainCompanionEvidence, a document answer with no ok', 'ok', true, () => collectNip05DomainCompanionEvidence({ subject: NIP05, checkedAt, expectedPubkey: listOwner.pub, fetch: async () => answerWith({ names: { alice: listOwner.pub } }, { status: 200 }) })],
    ['collectPackageReleaseCompanionEvidence, a dist with no tarball', 'tarball', 'https://held.example/proven-pad.tgz', () => collectPackageReleaseCompanionEvidence({ subject: TARBALL_SUBJECT, checkedAt, fetchArtefactDigest: true, fetch: routesOf({ 'https://registry.npmjs.org/proven-pad': versionOf('proven-pad', '2.0.0', { provenance: true, dist: { integrity } }) }) })],
    ['collectPackageReleaseCompanionEvidence, a tarball answer with no ok', 'ok', true, () => collectPackageReleaseCompanionEvidence({ subject: TARBALL_SUBJECT, checkedAt, fetchArtefactDigest: true, fetch: async input => String(input).endsWith('.tgz') ? answerWith(null, { status: 200 }) : answerWith(versionOf('proven-pad', '2.0.0', { provenance: true, dist: { integrity, tarball: 'https://registry.npmjs.org/proven-pad/-/proven-pad-2.0.0.tgz' } })) })],
    ['resolveListLabelerCompanionEvidence, a list event signed with a d tag of no value', '1', 'mylist', () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, listEvent: valuelessD })],
    ['resolveListLabelerCompanionEvidence, a list event signed with an empty tag first', '0', 'd', () => resolveListLabelerCompanionEvidence({ subject: LIST, checkedAt, listEvent: emptyFirstTag })],
  ]

  it.each(rows)('%s reads %s left out as left out', async (_call, name, value, run) => {
    const expected = await outcomeAsync(async () => run())

    expect(await outcomeWhileHeldAsync(name, value, async () => run())).toEqual(expected)
  })
})
