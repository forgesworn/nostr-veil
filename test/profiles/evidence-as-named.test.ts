import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  canonicalAddressSubject,
  canonicalNip05Subject,
  canonicalNpmPackageSubject,
  collectListLabelerCompanionEvidence,
  fetchAddressableEventFromRelay,
  resolveListLabelerCompanionEvidence,
  resolveNip05DomainCompanionEvidence,
  resolvePackageReleaseCompanionEvidence,
  signEvent,
} from '../../src/index.js'
import type { NostrRelayWebSocket, NostrRelayWebSocketConstructor, NostrRelayWebSocketListener } from '../../src/profiles/index.js'

// A given or fetched observation counts only for what it says, as it says it:
// a field of the wrong type or out of its range is not a weaker form of the
// same observation, and an event names only the address it names exactly.

const checkedAt = 1_778_000_000
type Statuses = Array<[string, string]>
const statuses = (evidence: readonly { id: string, status: string }[]): Statuses => evidence.map(item => [item.id, item.status])
const only = (evidence: readonly { id: string, status: string }[], id: string) => evidence.find(item => item.id === id)?.status

describe('package provenance', () => {
  const subject = canonicalNpmPackageSubject('nostr-veil', '0.14.0')
  const resolve = (dist: Record<string, unknown>) => statuses(resolvePackageReleaseCompanionEvidence({
    checkedAt,
    packageVersion: { name: 'nostr-veil', version: '0.14.0', provenance: true, dist: dist as never },
    sbom: { packageName: 'nostr-veil', version: '0.14.0' },
    subject,
    vulnerabilityReport: { ok: true, subject, vulnerabilities: [] },
  }))
  const passing: Statuses = [['npm-provenance', 'pass'], ['sbom', 'pass'], ['vulnerability-feed', 'pass']]
  const failing: Statuses = [['npm-provenance', 'fail'], ['sbom', 'pass'], ['vulnerability-feed', 'pass']]

  it.each<[string, Record<string, unknown>]>([
    ['an integrity', { integrity: 'sha512-fixture' }],
    ['a shasum', { shasum: 'abc123' }],
    ['a shasum beside an integrity that states none', { integrity: null, shasum: 'abc123' }],
    ['an integrity beside a shasum that states none', { integrity: 'sha512-fixture', shasum: '' }],
  ])('passes with %s', (_name, dist) => {
    expect(resolve(dist)).toEqual(passing)
  })

  it.each<[string, Record<string, unknown>]>([
    ['neither', {}],
    ['an integrity of null', { integrity: null }],
    ['an empty integrity', { integrity: '' }],
    ['an integrity that is a number', { integrity: 5 }],
    ['a shasum of null', { shasum: null }],
    ['an empty shasum', { shasum: '' }],
    ['a shasum that is a list', { shasum: ['abc123'] }],
    ['an integrity of spaces only', { integrity: '  ' }],
    ['a shasum of a tab only', { shasum: '\t' }],
  ])('fails with %s, and nothing else moves', (_name, dist) => {
    expect(resolve(dist)).toEqual(failing)
  })
})

describe('the HTTPS probe', () => {
  const subject = canonicalNip05Subject('alice@example.com')
  const probe = (httpsProbe: Record<string, unknown>) => only(resolveNip05DomainCompanionEvidence({
    checkedAt, httpsProbe: httpsProbe as never, subject,
  }), 'https-probe')

  it.each<[string, Record<string, unknown>]>([
    ['an https URL on the domain', { ok: true, status: 200, url: 'https://example.com/' }],
    ['a redirect status', { ok: true, status: 302, url: 'https://example.com/' }],
    ['no URL or status, as before', { ok: true }],
    ['no URL', { ok: true, status: 204 }],
    ['no status', { ok: true, url: 'https://example.com/.well-known/nostr.json?name=alice' }],
    ['its host written with a trailing dot and in upper case', { ok: true, url: 'https://Example.COM./' }],
  ])('passes with %s', (_name, given) => {
    expect(probe(given)).toBe('pass')
  })

  it.each<[string, Record<string, unknown>]>([
    ['an http URL', { ok: true, status: 200, url: 'http://example.com/' }],
    ['an ftp URL', { ok: true, url: 'ftp://example.com/' }],
    ['a URL on another domain', { ok: true, url: 'https://example.org/' }],
    ['a status that is not a whole number', { ok: true, status: 200.5, url: 'https://example.com/' }],
    ['a status that is a string', { ok: true, status: '200', url: 'https://example.com/' }],
    ['a status outside 200 to 399', { ok: true, status: 404 }],
    ['an ok that is not true', { ok: 'true' }],
  ])('fails with %s', (_name, given) => {
    expect(probe(given)).toBe('fail')
  })
})

describe('the HTTPS probe of a subject written as more than a host', () => {
  it('fails for a subject whose domain carries a port, a path, a query, an escape or a user', () => {
    const probe = { ok: true, status: 200, url: 'https://b.example/' }
    for (const domain of ['b.example:8443', 'b.example/x', 'b.example?x', 'b.example#x', 'b.example\\x', 'b.ex%61mple', 'a@b.example']) {
      const subject = `domain:${domain}`
      expect(only(resolveNip05DomainCompanionEvidence({ checkedAt, httpsProbe: probe, subject }), 'https-probe')).toBe('fail')
    }
    expect(only(resolveNip05DomainCompanionEvidence({ checkedAt, httpsProbe: probe, subject: 'domain:b.example' }), 'https-probe')).toBe('pass')
    expect(only(resolveNip05DomainCompanionEvidence({
      checkedAt, httpsProbe: { ok: true, status: 200, url: 'https://[::1]/' }, subject: 'domain:[::1]',
    }), 'https-probe')).toBe('pass')
  })
})

describe('the sample review', () => {
  const author = 'aa'.repeat(32)
  const subject = canonicalAddressSubject(30000, author, 'trusted-relays')
  const review = (sampleReview: Record<string, unknown>) => only(resolveListLabelerCompanionEvidence({
    checkedAt, sampleReview: sampleReview as never, subject,
  }), 'sample-review')

  it.each<[string, Record<string, unknown>]>([
    ['enough items against a requirement', { reviewedItems: 3, requiredItems: 2 }],
    ['exactly the requirement', { reviewedItems: 2, requiredItems: 2 }],
    ['one item and no requirement, as before', { reviewedItems: 1 }],
    ['items reviewed against a requirement of none', { reviewedItems: 3, requiredItems: 0 }],
  ])('passes with %s', (_name, given) => {
    expect(review(given)).toBe('pass')
  })

  it.each<[string, Record<string, unknown>]>([
    ['fewer items than required', { reviewedItems: 1, requiredItems: 2 }],
    ['no items and no requirement', { reviewedItems: 0 }],
    ['no items against a requirement of none', { reviewedItems: 0, requiredItems: 0 }],
    ['counts below zero', { reviewedItems: -3, requiredItems: -5 }],
    ['a requirement below zero', { reviewedItems: 3, requiredItems: -1 }],
    ['a requirement that is not a whole number', { reviewedItems: 3, requiredItems: 1.5 }],
    ['a count that is a string', { reviewedItems: '3' }],
  ])('fails with %s', (_name, given) => {
    expect(review(given)).toBe('fail')
  })
})

const authorPriv = '44'.repeat(32)
const author = bytesToHex(schnorr.getPublicKey(hexToBytes(authorPriv)))
const listSubject = canonicalAddressSubject(30000, author, 'trusted-relays')
const listEvent = (d: string, created_at = checkedAt) => signEvent({ content: '', created_at, kind: 30000, tags: [['d', d]] }, authorPriv)
const sound = { checkedAt, correctionChannel: { reachable: true, url: 'https://labels.example.com/corrections' }, sampleReview: { reviewedItems: 1 }, subject: listSubject }

describe('the list revision', () => {
  const revision = (event: unknown, requireSignature?: boolean) => statuses(resolveListLabelerCompanionEvidence({
    ...sound, listEvent: event as never, ...(requireSignature === undefined ? {} : { requireSignature }),
  }))
  const passing: Statuses = [['list-revision-fetch', 'pass'], ['sample-review', 'pass'], ['correction-channel', 'pass']]
  const failing: Statuses = [['list-revision-fetch', 'fail'], ['sample-review', 'pass'], ['correction-channel', 'pass']]

  it('passes for the event at the subject\'s address', () => {
    expect(revision(listEvent('trusted-relays'))).toEqual(passing)
  })

  it('fails for an event that names another address, signed or not', () => {
    const elsewhere = [' trusted-relays', 'trusted-relays ', '\ttrusted-relays\n'].map(d => listEvent(d))
    for (const event of elsewhere) {
      expect(revision(event)).toEqual(failing)
      expect(revision({ ...event, id: undefined, sig: undefined }, false)).toEqual(failing)
    }
    const exact = listEvent('trusted-relays')
    expect(revision({ ...exact, pubkey: exact.pubkey.toUpperCase() }, false)).toEqual(failing)
  })

  it.each<[string, (event: ReturnType<typeof listEvent>) => unknown]>([
    ['a kind that is a string', event => ({ ...event, kind: '30000' })],
    ['a kind that is not a whole number', event => ({ ...event, kind: 30000.5 })],
    ['a d tag that is not a string', event => ({ ...event, tags: [['d', 30000]] })],
  ])('fails for an event with %s, where signatures are not required', (_name, change) => {
    expect(revision(change(listEvent('trusted-relays')), false)).toEqual(failing)
  })
})

class ListRelaySocket implements NostrRelayWebSocket {
  readonly listeners = new Map<string, NostrRelayWebSocketListener[]>()

  constructor(readonly events: readonly unknown[]) {
    queueMicrotask(() => this.emit('open', {}))
  }

  addEventListener(type: string, listener: NostrRelayWebSocketListener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  close(): void {}

  send(data: string): void {
    const request = JSON.parse(data) as unknown[]
    if (request[0] !== 'REQ') return
    queueMicrotask(() => {
      for (const event of this.events) this.emit('message', { data: JSON.stringify(['EVENT', request[1], event]) })
      this.emit('message', { data: JSON.stringify(['EOSE', request[1]]) })
    })
  }

  emit(type: string, event: { data?: unknown }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}

const relayOf = (events: readonly unknown[]): NostrRelayWebSocketConstructor => class extends ListRelaySocket {
  constructor(_url: string) {
    super(events)
  }
}

describe('the list revision fetched from a relay', () => {
  const fetchFrom = (events: readonly unknown[]) => fetchAddressableEventFromRelay({
    relayUrl: 'wss://relay.example.com', subject: listSubject, timeoutMs: 1_000, WebSocket: relayOf(events),
  })

  it('keeps the newest event at the subject\'s exact address', async () => {
    const exact = listEvent('trusted-relays', checkedAt)
    const newerElsewhere = listEvent(' trusted-relays', checkedAt + 100)
    const fetched = await fetchFrom([exact, newerElsewhere])

    expect(fetched?.id).toBe(exact.id)
    expect(await fetchFrom([newerElsewhere])).toBeUndefined()
  })

  it('is collected only from the subject\'s exact address', async () => {
    const collect = (events: readonly unknown[]) => collectListLabelerCompanionEvidence({
      ...sound, relayUrl: 'wss://relay.example.com', timeoutMs: 1_000, WebSocket: relayOf(events),
    })

    expect(only(await collect([listEvent('trusted-relays')]), 'list-revision-fetch')).toBe('pass')
    expect(only(await collect([listEvent('trusted-relays ')]), 'list-revision-fetch')).toBe('fail')
  })
})
