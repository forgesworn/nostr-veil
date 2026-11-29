import { createServer } from 'node:http'
import { PassThrough } from 'node:stream'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { sha256 } from '@noble/hashes/sha2.js'
import {
  canonicalAddressSubject,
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
  probeCorrectionChannel,
  probeHttpsService,
  signEvent,
} from '../../src/index.js'
import type {
  EvidenceFetch,
  EvidenceFetchInit,
  EvidenceFetchResponse,
  NostrRelayWebSocket,
  NostrRelayWebSocketConstructor,
  NostrRelayWebSocketListener,
} from '../../src/profiles/index.js'

// The resolvers and collectors wait on servers and code that are not the
// library's: a registry, a web server, a relay, and the caller's own checks.
// Each wait has a deadline, so whatever does not answer fails the evidence it
// was for, and the rest is collected as before.

const checkedAt = 1_778_000_000
const QUICK = 20
const never = <T>(): Promise<T> => new Promise<T>(() => {})

function jsonResponse(value: unknown, options: { body?: 'never' } = {}): EvidenceFetchResponse {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  return {
    ok: true,
    status: 200,
    arrayBuffer: () => (options.body === 'never' ? never() : Promise.resolve(bytes.buffer)),
    json: () => (options.body === 'never' ? never() : Promise.resolve(value)),
    text: () => (options.body === 'never' ? never() : Promise.resolve(JSON.stringify(value))),
  }
}

type Route = EvidenceFetchResponse | 'no answer' | 'no body'

/** A fetch that answers each URL as routed, and records the signal it was handed */
function routedFetch(routes: Record<string, Route>) {
  const signals = new Map<string, unknown>()
  const fetch: EvidenceFetch = async (input: string | URL, init?: EvidenceFetchInit) => {
    const url = String(input)
    signals.set(url, init?.signal)
    const route = routes[url]
    if (route === undefined) throw new Error(`unexpected fetch ${url}`)
    if (route === 'no answer') return never()
    if (route === 'no body') return jsonResponse({}, { body: 'never' })
    return route
  }
  return { fetch, signals }
}

const packageSubject = canonicalNpmPackageSubject('nostr-veil', '0.14.0')
const tarballUrl = 'https://registry.npmjs.org/nostr-veil/-/nostr-veil-0.14.0.tgz'
const tarball = new TextEncoder().encode('a tarball')
const registryUrl = 'https://registry.npmjs.org/nostr-veil'
const sbomUrl = 'https://sbom.example.com/nostr-veil-0.14.0.spdx.json'
const osvUrl = 'https://api.osv.dev/v1/query'
const registryBody = {
  versions: {
    '0.14.0': {
      name: 'nostr-veil',
      version: '0.14.0',
      dist: {
        attestations: {
          provenance: { predicateType: 'https://slsa.dev/provenance/v1' },
          url: 'https://registry.npmjs.org/-/npm/v1/attestations/nostr-veil@0.14.0',
        },
        integrity: 'sha512-fixture',
        tarball: tarballUrl,
      },
    },
  },
}
const sbomBody = { spdxVersion: 'SPDX-2.3', name: 'nostr-veil', versionInfo: '0.14.0' }
const soundPackage: Record<string, Route> = {
  [registryUrl]: jsonResponse(registryBody),
  [sbomUrl]: jsonResponse(sbomBody),
  [osvUrl]: jsonResponse({ vulns: [] }),
  [tarballUrl]: {
    ...jsonResponse({}),
    arrayBuffer: () => Promise.resolve(tarball.buffer.slice(0) as ArrayBuffer),
  },
}

const nip05Subject = canonicalNip05Subject('alice@example.com')
const nip05Url = 'https://example.com/.well-known/nostr.json?name=alice'
const alice = 'aa'.repeat(32)

const statuses = (evidence: readonly { id: string, status: string }[]) => evidence.map(item => [item.id, item.status])
const only = (evidence: readonly { id: string, status: string }[], id: string) => evidence.find(item => item.id === id)?.status

afterEach(() => {
  vi.useRealTimers()
})

describe('a fetch that does not answer', () => {
  it.each<[string, (fetch: EvidenceFetch) => Promise<unknown>, string]>([
    ['the npm registry', fetch => fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { fetch, timeoutMs: QUICK }), registryUrl],
    ['an SBOM', fetch => fetchJsonSbomEvidence(sbomUrl, { fetch, timeoutMs: QUICK }), sbomUrl],
    ['OSV', fetch => fetchOsvVulnerabilityReport(packageSubject, { fetch, timeoutMs: QUICK }), osvUrl],
    ['a NIP-05 document', fetch => fetchNip05DocumentEvidence(nip05Subject, { fetch, timeoutMs: QUICK }), nip05Url],
  ])('fails, from %s, once its deadline has passed', async (_name, run, url) => {
    for (const route of ['no answer', 'no body'] as const) {
      const { fetch } = routedFetch({ [url]: route })
      await expect(run(fetch)).rejects.toThrow(`did not answer within ${QUICK} ms`)
    }
  })

  it('reads as no answer from a probe', async () => {
    const { fetch } = routedFetch({ [nip05Url]: 'no answer', 'https://labels.example.com/corrections': 'no answer' })

    await expect(probeHttpsService(nip05Subject, { fetch, timeoutMs: QUICK })).resolves.toEqual({ ok: false, url: nip05Url })
    await expect(probeCorrectionChannel('https://labels.example.com/corrections', { fetch, timeoutMs: QUICK }))
      .resolves.toEqual({ reachable: false, url: 'https://labels.example.com/corrections' })
  })

  it('is told to stop through the signal it was handed', async () => {
    const { fetch, signals } = routedFetch({ [registryUrl]: 'no answer' })

    await expect(fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { fetch, timeoutMs: QUICK })).rejects.toThrow()
    expect((signals.get(registryUrl) as AbortSignal | undefined)?.aborted).toBe(true)
  })

  it('has thirty seconds unless the caller sets another deadline', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { fetch } = routedFetch({ [registryUrl]: 'no answer' })
    let failed = false
    void fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { fetch }).catch(() => { failed = true })

    await vi.advanceTimersByTimeAsync(29_999)
    expect(failed).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(failed).toBe(true)
  })

  it('has no deadline where it is Infinity', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { fetch } = routedFetch({ [registryUrl]: 'no answer' })
    let failed = false
    void fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { fetch, timeoutMs: Infinity }).catch(() => { failed = true })

    await vi.advanceTimersByTimeAsync(2_147_483_647)
    expect(failed).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('is held at the longest a timer can be set for, where the deadline is longer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { fetch } = routedFetch({ [registryUrl]: 'no answer' })
    let failed = false
    void fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { fetch, timeoutMs: 2 ** 32 }).catch(() => { failed = true })

    await vi.advanceTimersByTimeAsync(2_147_483_646)
    expect(failed).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(failed).toBe(true)
  })

  it('is waited for as long as the caller allows', async () => {
    const slow: EvidenceFetch = () => new Promise(resolve => setTimeout(() => resolve(jsonResponse(registryBody)), 40))

    await expect(fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { fetch: slow, timeoutMs: 1_000 })).resolves.toMatchObject({ version: '0.14.0' })
    await expect(fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { fetch: slow, timeoutMs: Infinity })).resolves.toMatchObject({ version: '0.14.0' })
  })

  it('has thirty seconds where the deadline is null, as the relay fetch has always read it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { fetch } = routedFetch({ [registryUrl]: 'no answer' })
    let failed = false
    void fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { fetch, timeoutMs: null as never }).catch(() => { failed = true })

    await vi.advanceTimersByTimeAsync(29_999)
    expect(failed).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(failed).toBe(true)
  })

  it.each<[string, unknown]>([
    ['a word', 'abc'],
    ['a number written as a word', '5000'],
    ['NaN', Number.NaN],
    ['negative', -1],
  ])('is not made where the deadline is %s', async (_name, timeoutMs) => {
    let called = false
    const fetch: EvidenceFetch = async () => {
      called = true
      return jsonResponse(registryBody)
    }

    await expect(fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { fetch, timeoutMs: timeoutMs as number }))
      .rejects.toThrow('timeoutMs must be a non-negative number')
    expect(called).toBe(false)
  })

  it('changes nothing when it answers or fails after its deadline', async () => {
    const late = (outcome: 'answer' | 'fail'): EvidenceFetch => () => new Promise((resolve, reject) => setTimeout(
      () => (outcome === 'answer' ? resolve(jsonResponse(registryBody)) : reject(new Error('late'))),
      QUICK * 3,
    ))
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', onUnhandled)
    try {
      for (const outcome of ['answer', 'fail'] as const) {
        await expect(fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { fetch: late(outcome), timeoutMs: QUICK }))
          .rejects.toThrow(`did not answer within ${QUICK} ms`)
      }
      await new Promise(resolve => setTimeout(resolve, QUICK * 5))
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
    expect(unhandled).toEqual([])
  })
})

describe('the package collector, waiting on what does not answer', () => {
  const collect = (routes: Record<string, Route>, extra: Record<string, unknown> = {}) => collectPackageReleaseCompanionEvidence({
    checkedAt,
    fetch: routedFetch(routes).fetch,
    osv: true,
    sbomUrl,
    subject: packageSubject,
    timeoutMs: QUICK,
    ...extra,
  })

  it('collects every piece of evidence when everything answers', async () => {
    expect(statuses(await collect(soundPackage))).toEqual([
      ['npm-provenance', 'pass'], ['sbom', 'pass'], ['vulnerability-feed', 'pass'],
    ])
  })

  it('fails all its evidence when the registry does not answer', async () => {
    const evidence = await collect({ ...soundPackage, [registryUrl]: 'no answer' })

    expect(statuses(evidence)).toEqual([['npm-provenance', 'fail'], ['sbom', 'fail'], ['vulnerability-feed', 'fail']])
    expect(evidence[0].summary).toBe(`npm registry did not answer within ${QUICK} ms`)
  })

  it.each<[string, Record<string, Route>, string]>([
    ['the SBOM', { [sbomUrl]: 'no answer' }, 'sbom'],
    ['the SBOM\'s body', { [sbomUrl]: 'no body' }, 'sbom'],
    ['OSV', { [osvUrl]: 'no answer' }, 'vulnerability-feed'],
    ['OSV\'s body', { [osvUrl]: 'no body' }, 'vulnerability-feed'],
  ])('fails only the evidence %s was for when it does not answer', async (_name, change, failed) => {
    const evidence = await collect({ ...soundPackage, ...change })

    expect(statuses(evidence)).toEqual(statuses(await collect(soundPackage)).map(([id]) => [id, id === failed ? 'fail' : 'pass']))
  })

  it('fails provenance when the tarball it hashes does not answer', async () => {
    const digest = bytesToHex(sha256(tarball))
    const subject = canonicalPackageDigestSubject('npm', 'nostr-veil', '0.14.0', 'sha256', digest)
    const run = (routes: Record<string, Route>) => collectPackageReleaseCompanionEvidence({
      checkedAt, fetch: routedFetch(routes).fetch, fetchArtefactDigest: true, subject, timeoutMs: QUICK,
      sbom: { subject: `package-digest:${packageSubject}:sha256:${digest}` },
      vulnerabilityReport: { ok: true, subject: packageSubject, vulnerabilities: [] },
    })

    expect(statuses(await run(soundPackage))[0]).toEqual(['npm-provenance', 'pass'])
    expect(statuses(await run({ ...soundPackage, [tarballUrl]: 'no answer' }))).toEqual([
      ['npm-provenance', 'fail'], ['sbom', 'pass'], ['vulnerability-feed', 'pass'],
    ])
  })

  it('fails provenance when the caller\'s check of it does not settle', async () => {
    const evidence = await collect(soundPackage, { verifyProvenance: () => never() })

    expect(statuses(evidence)).toEqual([['npm-provenance', 'fail'], ['sbom', 'pass'], ['vulnerability-feed', 'pass']])
  })

  it('gives the OSV fetch the deadline its own options set', async () => {
    const slowOsv: EvidenceFetch = async (input, init) => {
      if (String(input) !== osvUrl) return routedFetch(soundPackage).fetch(input, init)
      return new Promise(resolve => setTimeout(() => resolve(jsonResponse({ vulns: [] })), QUICK * 3))
    }
    const run = (osv: unknown, timeoutMs: number) => collectPackageReleaseCompanionEvidence({
      checkedAt, fetch: slowOsv, osv: osv as never, sbomUrl, subject: packageSubject, timeoutMs,
    })

    expect(statuses(await run({ timeoutMs: 1_000 }, QUICK))[2]).toEqual(['vulnerability-feed', 'pass'])
    expect(statuses(await run({ timeoutMs: QUICK }, 1_000))[2]).toEqual(['vulnerability-feed', 'fail'])
    expect(statuses(await run(true, QUICK))[2]).toEqual(['vulnerability-feed', 'fail'])
    // Left out or null, the collector's own deadline is used
    expect(statuses(await run({ timeoutMs: null }, QUICK))[2]).toEqual(['vulnerability-feed', 'fail'])
    expect(statuses(await run({ timeoutMs: null }, 1_000))[2]).toEqual(['vulnerability-feed', 'pass'])
  })

  it('fails the vulnerability evidence alone, unfetched, where the OSV deadline is not one', async () => {
    let osvFetched = false
    const fetch: EvidenceFetch = async (input, init) => {
      if (String(input) === osvUrl) osvFetched = true
      return routedFetch(soundPackage).fetch(input, init)
    }
    const evidence = await collectPackageReleaseCompanionEvidence({
      checkedAt, fetch, osv: { timeoutMs: 'abc' as never }, sbomUrl, subject: packageSubject, timeoutMs: 1_000,
    })

    expect(statuses(evidence)).toEqual([['npm-provenance', 'pass'], ['sbom', 'pass'], ['vulnerability-feed', 'fail']])
    expect(osvFetched).toBe(false)
  })

  it.each<[string, Record<string, unknown>, string]>([
    ['an SBOM', { sbom: never() }, 'sbom'],
    ['a vulnerability report', { vulnerabilityReport: never() }, 'vulnerability-feed'],
  ])('fails only the evidence for %s given as a promise that does not settle', async (_name, extra, failed) => {
    const evidence = await collect(soundPackage, extra)

    expect(statuses(evidence)).toEqual([['npm-provenance', 'pass'], ['sbom', 'pass'], ['vulnerability-feed', 'pass']]
      .map(([id]) => [id, id === failed ? 'fail' : 'pass']))
  })
})

describe('a collector given a deadline that is not one', () => {
  it.each<[string, unknown]>([
    ['a word', 'abc'],
    ['NaN', Number.NaN],
    ['negative', -1],
  ])('fails all its evidence, unfetched, where the deadline is %s', async (_name, timeoutMs) => {
    let fetched = false
    const fetch: EvidenceFetch = async () => {
      fetched = true
      return jsonResponse({})
    }
    const deadline = timeoutMs as number
    const runs = [
      collectPackageReleaseCompanionEvidence({ checkedAt, fetch, osv: true, sbomUrl, subject: packageSubject, timeoutMs: deadline }),
      collectNip05DomainCompanionEvidence({ checkedAt, expectedPubkey: alice, fetch, subject: nip05Subject, timeoutMs: deadline }),
      collectListLabelerCompanionEvidence({
        checkedAt,
        correctionChannel: 'https://labels.example.com/corrections',
        fetch,
        sampleReview: { reviewedItems: 3 },
        subject: canonicalAddressSubject(30000, alice, 'trusted-relays'),
        timeoutMs: deadline,
      }),
    ]

    for (const evidence of await Promise.all(runs)) {
      expect(evidence.every(item => item.status === 'fail' && item.summary === 'timeoutMs must be a non-negative number')).toBe(true)
    }
    expect(fetched).toBe(false)
  })
})

describe('the NIP-05 collector, waiting on what does not answer', () => {
  const base = {
    checkDnsOwner: (domain: string) => domain === 'example.com',
    checkedAt,
    expectedPubkey: alice,
    subject: nip05Subject,
    timeoutMs: QUICK,
  }
  const document = jsonResponse({ names: { alice } })

  it('fails the resolution alone when the document does not answer', async () => {
    const evidence = await collectNip05DomainCompanionEvidence({
      ...base, fetch: routedFetch({ [nip05Url]: 'no answer' }).fetch, httpsProbe: { ok: true, status: 200, url: nip05Url },
    })

    expect(statuses(evidence)).toEqual([['nip05-resolution', 'fail'], ['https-probe', 'pass'], ['dns-owner-check', 'pass']])
  })

  it('fails the probe alone when the service does not answer', async () => {
    const evidence = await collectNip05DomainCompanionEvidence({
      ...base, fetch: routedFetch({ [nip05Url]: 'no answer' }).fetch, nip05Document: { names: { alice } },
    })

    expect(statuses(evidence)).toEqual([['nip05-resolution', 'pass'], ['https-probe', 'fail'], ['dns-owner-check', 'pass']])
  })

  it('fails the DNS check alone when the caller\'s check does not settle', async () => {
    const evidence = await collectNip05DomainCompanionEvidence({
      ...base, checkDnsOwner: () => never(), fetch: routedFetch({ [nip05Url]: document }).fetch,
    })

    expect(statuses(evidence)).toEqual([['nip05-resolution', 'pass'], ['https-probe', 'pass'], ['dns-owner-check', 'fail']])
  })

  it('fails the resolution alone when the document is given as a promise that does not settle', async () => {
    const evidence = await collectNip05DomainCompanionEvidence({
      ...base, fetch: routedFetch({ [nip05Url]: document }).fetch, nip05Document: never() as never,
    })

    expect(statuses(evidence)).toEqual([['nip05-resolution', 'fail'], ['https-probe', 'pass'], ['dns-owner-check', 'pass']])
  })
})

class QuietRelaySocket implements NostrRelayWebSocket {
  readonly listeners = new Map<string, NostrRelayWebSocketListener[]>()

  constructor(readonly behaviour: { event?: unknown, closeThrows?: boolean }) {
    queueMicrotask(() => this.emit('open', {}))
  }

  addEventListener(type: string, listener: NostrRelayWebSocketListener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  close(): void {
    if (this.behaviour.closeThrows === true) throw new Error('cannot close')
  }

  send(data: string): void {
    const request = JSON.parse(data) as unknown[]
    if (request[0] !== 'REQ' || this.behaviour.event === undefined) return
    queueMicrotask(() => {
      this.emit('message', { data: JSON.stringify(['EVENT', request[1], this.behaviour.event]) })
      this.emit('message', { data: JSON.stringify(['EOSE', request[1]]) })
    })
  }

  emit(type: string, event: { data?: unknown }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}

function relayOf(behaviour: { event?: unknown, closeThrows?: boolean }): NostrRelayWebSocketConstructor {
  return class extends QuietRelaySocket {
    constructor(_url: string) {
      super(behaviour)
    }
  }
}

describe('the list collector, waiting on what does not answer', () => {
  const authorPriv = '44'.repeat(32)
  const author = bytesToHex(schnorr.getPublicKey(hexToBytes(authorPriv)))
  const subject = canonicalAddressSubject(30000, author, 'trusted-relays')
  const listEvent = signEvent({ content: '', created_at: checkedAt, kind: 30000, tags: [['d', 'trusted-relays']] }, authorPriv)
  const corrections = 'https://labels.example.com/corrections'
  const base = {
    checkedAt,
    relayUrl: 'wss://relay.example.com',
    sampleReview: { reviewedItems: 3, requiredItems: 2 },
    subject,
    timeoutMs: QUICK,
  }

  it('fails the correction channel alone when it does not answer', async () => {
    const evidence = await collectListLabelerCompanionEvidence({
      ...base, correctionChannel: corrections, fetch: routedFetch({ [corrections]: 'no answer' }).fetch, WebSocket: relayOf({ event: listEvent }),
    })

    expect(statuses(evidence)).toEqual([['list-revision-fetch', 'pass'], ['sample-review', 'pass'], ['correction-channel', 'fail']])
  })

  it('settles when the relay socket cannot be closed', async () => {
    const fetch = routedFetch({ [corrections]: jsonResponse('ok') }).fetch
    const answered = await collectListLabelerCompanionEvidence({
      ...base, correctionChannel: corrections, fetch, WebSocket: relayOf({ closeThrows: true, event: listEvent }),
    })
    const silent = await collectListLabelerCompanionEvidence({
      ...base, correctionChannel: corrections, fetch, WebSocket: relayOf({ closeThrows: true }),
    })

    expect(statuses(answered)).toEqual([['list-revision-fetch', 'pass'], ['sample-review', 'pass'], ['correction-channel', 'pass']])
    expect(statuses(silent)).toEqual([['list-revision-fetch', 'fail'], ['sample-review', 'pass'], ['correction-channel', 'pass']])
  })

  it('leaves no timer behind when the relay socket cannot be set up', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    class Unlistenable {
      constructor(_url: string) {}
      addEventListener(): void {
        throw new Error('cannot listen')
      }
      close(): void {}
      send(): void {}
    }

    await expect(fetchAddressableEventFromRelay({ relayUrl: 'wss://relay.example.com', subject, WebSocket: Unlistenable }))
      .rejects.toThrow('cannot listen')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('waits on the relay for its deadline, or not at all where the deadline is not one', async () => {
    const silent = { relayUrl: 'wss://relay.example.com', subject, WebSocket: relayOf({}) }

    await expect(fetchAddressableEventFromRelay({ ...silent, timeoutMs: QUICK })).resolves.toBeUndefined()
    await expect(fetchAddressableEventFromRelay({ ...silent, timeoutMs: Number.NaN }))
      .rejects.toThrow('timeoutMs must be a non-negative number')
    const answering = { ...silent, WebSocket: relayOf({ event: listEvent }) }
    await expect(fetchAddressableEventFromRelay({ ...answering, timeoutMs: Infinity })).resolves.toMatchObject({ id: listEvent.id })
  })

  it('waits on the relay for ten seconds where the deadline is null', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let settled = false
    void fetchAddressableEventFromRelay({ relayUrl: 'wss://relay.example.com', subject, timeoutMs: null as never, WebSocket: relayOf({}) })
      .then(() => { settled = true })

    await vi.advanceTimersByTimeAsync(9_999)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(settled).toBe(true)
  })

  it('reads a sample review given as a promise as it reads the other observations', async () => {
    const collect = (sampleReview: unknown) => collectListLabelerCompanionEvidence({
      ...base,
      correctionChannel: { reachable: true, url: corrections },
      listEvent,
      relayUrl: undefined,
      sampleReview: sampleReview as never,
    })
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', onUnhandled)
    try {
      expect(only(await collect(Promise.resolve({ reviewedItems: 3, requiredItems: 2 })), 'sample-review')).toBe('pass')
      expect(statuses(await collect(Promise.reject(new Error('sampling job failed')))))
        .toEqual([['list-revision-fetch', 'pass'], ['sample-review', 'fail'], ['correction-channel', 'pass']])
      expect(only(await collect(never()), 'sample-review')).toBe('fail')
      await new Promise(resolve => setTimeout(resolve, 20))
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
    expect(unhandled).toEqual([])
  })

  it('fails the list revision alone when it is given as a promise that does not settle', async () => {
    const evidence = await collectListLabelerCompanionEvidence({
      ...base,
      correctionChannel: { reachable: true, url: corrections },
      listEvent: never() as never,
      relayUrl: undefined,
    })

    expect(statuses(evidence)).toEqual([['list-revision-fetch', 'fail'], ['sample-review', 'pass'], ['correction-channel', 'pass']])
  })
})

/** A real server on this machine, so that the close of each request's socket is seen */
async function serve(handler: (request: IncomingMessage, response: ServerResponse) => void) {
  const closes = new Map<string, number>()
  const server = createServer((request, response) => {
    const path = request.url ?? ''
    request.socket.once('close', () => closes.set(path, Date.now()))
    handler(request, response)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = server.address() as AddressInfo
  return {
    base: `http://127.0.0.1:${port}`,
    /** Whether the socket of a request to a path so named closes within the time given */
    closedWithin: async (named: (path: string) => boolean, ms: number) => {
      const start = Date.now()
      const closed = () => [...closes.keys()].some(named)
      while (!closed() && Date.now() - start < ms) await new Promise(resolve => setTimeout(resolve, 10))
      return closed()
    },
    stop: () => new Promise<void>((resolve) => {
      server.closeAllConnections()
      server.close(() => resolve())
    }),
  }
}

const realFetch = globalThis.fetch
const writeJson = (response: ServerResponse, value: unknown, status = 200) => {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(value))
}
const tarballBytes = new TextEncoder().encode('a tarball')
const tarballDigest = bytesToHex(sha256(tarballBytes))

/** Answers each helper's request in full, and in time */
function answer(request: IncomingMessage, response: ServerResponse): void {
  const path = request.url ?? ''
  const base = `http://${request.headers.host}`
  if (path === '/nostr-veil' || path === '/registry/nostr-veil') {
    const version = registryBody.versions['0.14.0']
    writeJson(response, { versions: { '0.14.0': { ...version, dist: { ...version.dist, tarball: `${base}/tarball` } } } })
    return
  }
  if (path === '/sbom.json') return writeJson(response, sbomBody)
  if (path === '/osv') return writeJson(response, { vulns: [] })
  if (path === '/tarball') {
    response.writeHead(200, { 'content-type': 'application/octet-stream' })
    response.end(tarballBytes)
    return
  }
  if (path.startsWith('/.well-known/nostr.json')) return writeJson(response, { names: { alice } })
  response.writeHead(200, { 'content-type': 'text/plain' })
  response.end('the corrections page')
}

/**
 * Answers a probe with its status and the start of a body, and a request whose
 * body a helper reads with a failed status and the start of one: neither body
 * ends. The registry the package collector reads first is answered in full.
 */
function partly(request: IncomingMessage, response: ServerResponse): void {
  const path = request.url ?? ''
  if (path === '/registry/nostr-veil') return answer(request, response)
  const probe = path === '/' || path === '/corrections'
  response.writeHead(probe ? 200 : 404, { 'content-type': 'text/plain' })
  response.write('the rest never comes')
}

/** Each helper that fetches, sent to the server at base through the fetch given or the global one, and the path of its own request */
const helpers: Array<[string, (base: string, fetch?: EvidenceFetch) => Promise<unknown>, string]> = [
  ['the npm registry fetch', (base, fetch) => fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { fetch, registryUrl: base, timeoutMs: 5_000 }), '/nostr-veil'],
  ['the SBOM fetch', (base, fetch) => fetchJsonSbomEvidence(`${base}/sbom.json`, { fetch, timeoutMs: 5_000 }), '/sbom.json'],
  ['the OSV fetch', (base, fetch) => fetchOsvVulnerabilityReport(packageSubject, { fetch, url: `${base}/osv`, timeoutMs: 5_000 }), '/osv'],
  ['the package artefact fetch', (base, fetch) => collectPackageReleaseCompanionEvidence({
    checkedAt,
    fetch,
    fetchArtefactDigest: true,
    registryUrl: `${base}/registry`,
    sbom: { subject: `package-digest:${packageSubject}:sha256:${tarballDigest}` },
    subject: canonicalPackageDigestSubject('npm', 'nostr-veil', '0.14.0', 'sha256', tarballDigest),
    timeoutMs: 5_000,
    vulnerabilityReport: { ok: true, subject: packageSubject, vulnerabilities: [] },
  }), '/tarball'],
  ['the NIP-05 document fetch', (_base, fetch) => fetchNip05DocumentEvidence(nip05Subject, { fetch, timeoutMs: 5_000 }), '/.well-known/nostr.json?name=alice'],
  ['the HTTPS probe', (_base, fetch) => probeHttpsService('domain:example.com', { fetch, timeoutMs: 5_000 }), '/'],
  ['the correction channel probe', (base, fetch) => probeCorrectionChannel(`${base}/corrections`, { fetch, timeoutMs: 5_000 }), '/corrections'],
]

/** A fetch that sends what is for example.com to the server at base */
const toServer = (base: string) => (input: unknown, init?: unknown) => realFetch(
  String(input).replace('https://example.com', base),
  init as RequestInit,
) as unknown as Promise<EvidenceFetchResponse>

describe('a request made with the global fetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each(helpers)('is closed once %s settles, a body it did not read included', async (_name, run, path) => {
    const server = await serve(partly)
    vi.stubGlobal('fetch', toServer(server.base))
    try {
      await run(server.base).catch(() => undefined)
      expect(await server.closedWithin(closed => closed === path, 1_000)).toBe(true)
    } finally {
      await server.stop()
    }
  })

  it('is the caller\'s where the global fetch is given as the fetch to use', async () => {
    const server = await serve((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end('the corrections page')
    })
    const signals: AbortSignal[] = []
    vi.stubGlobal('fetch', (input: unknown, init?: RequestInit) => {
      signals.push(init?.signal as AbortSignal)
      return realFetch(String(input), init)
    })
    try {
      const probed = await probeCorrectionChannel(`${server.base}/corrections`, { fetch: globalThis.fetch as unknown as EvidenceFetch, timeoutMs: 5_000 })
      expect(probed.reachable).toBe(true)
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(signals.map(signal => signal.aborted)).toEqual([false])
    } finally {
      await server.stop()
    }
  })

  it('is the library\'s own where fetch is null, as where it is left out', async () => {
    const server = await serve(partly)
    try {
      await probeCorrectionChannel(`${server.base}/corrections`, { fetch: null as never, timeoutMs: 5_000 })
      expect(await server.closedWithin(closed => closed === '/corrections', 1_000)).toBe(true)
    } finally {
      await server.stop()
    }
  })

  it.each<[string, (base: string, fetch?: EvidenceFetch) => Promise<unknown>, string]>([
    ['the NIP-05 collector', (_base, fetch) => collectNip05DomainCompanionEvidence({
      checkDnsOwner: () => true, checkedAt, expectedPubkey: alice, fetch, subject: nip05Subject, timeoutMs: 5_000,
    }), '/.well-known/nostr.json?name=alice'],
    ['the list collector', (base, fetch) => collectListLabelerCompanionEvidence({
      checkedAt, correctionChannel: `${base}/corrections`, sampleReview: { reviewedItems: 1 },
      subject: canonicalAddressSubject(30000, 'bb'.repeat(32), 'x'), timeoutMs: 5_000,
      ...(fetch === undefined ? {} : { fetch }),
    }), '/corrections'],
  ])('is closed once %s settles', async (_name, run, path) => {
    const server = await serve(partly)
    vi.stubGlobal('fetch', toServer(server.base))
    try {
      await run(server.base)
      expect(await server.closedWithin(closed => closed === path, 1_000)).toBe(true)
    } finally {
      await server.stop()
    }
  })

  it('is the caller\'s where it is given, after a global fetch whose own bind returns itself was used', async () => {
    const server = await serve(answer)
    const signals: AbortSignal[] = []
    const replaced = (input: unknown, init?: RequestInit) => {
      signals.push(init?.signal as AbortSignal)
      return realFetch(String(input), init)
    }
    Object.defineProperty(replaced, 'bind', { value: () => replaced })
    vi.stubGlobal('fetch', replaced)
    try {
      await probeCorrectionChannel(`${server.base}/corrections`, { timeoutMs: 5_000 })
      vi.unstubAllGlobals()
      await probeCorrectionChannel(`${server.base}/corrections`, { fetch: replaced as unknown as EvidenceFetch, timeoutMs: 5_000 })
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(signals.map(signal => signal.aborted)).toEqual([true, false])
    } finally {
      await server.stop()
    }
  })

  it('collects what answers in time where the global AbortController is not the platform\'s own', async () => {
    const server = await serve(answer)
    class StandInSignal extends EventTarget {
      aborted = false
      reason: unknown = undefined
      onabort = null
      throwIfAborted(): void {}
    }
    class StandInController {
      readonly signal = new StandInSignal()
      abort(reason?: unknown): void {
        this.signal.aborted = true
        this.signal.reason = reason
        this.signal.dispatchEvent(new Event('abort'))
      }
    }
    vi.stubGlobal('AbortController', StandInController)
    try {
      await expect(fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { registryUrl: server.base, timeoutMs: 5_000 }))
        .resolves.toMatchObject({ version: '0.14.0' })
      await expect(probeCorrectionChannel(`${server.base}/corrections`, { timeoutMs: 5_000 })).resolves.toMatchObject({ reachable: true })
      await expect(probeCorrectionChannel(`${server.base}/corrections`, { fetch: toServer(server.base) as unknown as EvidenceFetch, timeoutMs: 5_000 }))
        .resolves.toMatchObject({ reachable: true })
    } finally {
      vi.unstubAllGlobals()
      await server.stop()
    }
  })

  it('is closed once a probe has its answer, with no rejection left unhandled', async () => {
    const server = await serve((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.write('the rest never comes')
    })
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', onUnhandled)
    try {
      const probed = await probeCorrectionChannel(`${server.base}/corrections`, { timeoutMs: 5_000 })
      expect(probed.reachable).toBe(true)
      expect(await server.closedWithin(() => true, 1_000)).toBe(true)
      await new Promise(resolve => setTimeout(resolve, 50))
    } finally {
      process.off('unhandledRejection', onUnhandled)
      await server.stop()
    }
    expect(unhandled).toEqual([])
  })

  it('is still read in full where it is needed', async () => {
    const server = await serve((_request, response) => writeJson(response, registryBody))
    try {
      await expect(fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { registryUrl: server.base, timeoutMs: 5_000 }))
        .resolves.toMatchObject({ dist: { integrity: 'sha512-fixture' }, version: '0.14.0' })
    } finally {
      await server.stop()
    }
  })
})

describe('a response from the caller\'s own fetch', () => {
  it.each(helpers)('is left to it once %s settles, which tells it to stop only at the deadline', async (_name, run) => {
    const server = await serve(answer)
    const signals: AbortSignal[] = []
    const watching: EvidenceFetch = async (input, init) => {
      signals.push(init?.signal as AbortSignal)
      return toServer(server.base)(input, init)
    }
    try {
      await run(server.base, watching)
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(signals.length).toBeGreaterThan(0)
      expect(signals.map(signal => signal.aborted)).toEqual(signals.map(() => false))
    } finally {
      await server.stop()
    }
  })

  it.each<[string, (base: string, fetch: EvidenceFetch) => Promise<unknown>]>([
    ['the NIP-05 collector', (_base, fetch) => collectNip05DomainCompanionEvidence({
      checkDnsOwner: () => true, checkedAt, expectedPubkey: alice, fetch, subject: nip05Subject, timeoutMs: 5_000,
    })],
    ['the list collector', (base, fetch) => collectListLabelerCompanionEvidence({
      checkedAt, correctionChannel: `${base}/corrections`, fetch, sampleReview: { reviewedItems: 1 },
      subject: canonicalAddressSubject(30000, 'bb'.repeat(32), 'x'), timeoutMs: 5_000,
    })],
  ])('is left to it once %s settles', async (_name, run) => {
    const server = await serve(answer)
    const signals: AbortSignal[] = []
    const watching: EvidenceFetch = async (input, init) => {
      signals.push(init?.signal as AbortSignal)
      return toServer(server.base)(input, init)
    }
    try {
      await run(server.base, watching)
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(signals.length).toBeGreaterThan(0)
      expect(signals.map(signal => signal.aborted)).toEqual(signals.map(() => false))
    } finally {
      await server.stop()
    }
  })

  it('keeps a copy of it that the caller\'s fetch keeps', async () => {
    const server = await serve((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end('the corrections page')
    })
    const kept: Response[] = []
    const keeping: EvidenceFetch = async (input, init) => {
      const response = await realFetch(String(input), init as RequestInit)
      kept.push(response.clone())
      return response as unknown as EvidenceFetchResponse
    }
    try {
      const probed = await probeCorrectionChannel(`${server.base}/corrections`, { fetch: keeping, timeoutMs: 5_000 })
      expect(probed.reachable).toBe(true)
      await expect(kept[0].text()).resolves.toBe('the corrections page')
    } finally {
      await server.stop()
    }
  })

  it.each<[string, (base: string, fetch: EvidenceFetch) => Promise<unknown>, string]>([
    ['a probe has its answer', (base, fetch) => probeCorrectionChannel(`${base}/corrections`, { fetch, timeoutMs: 5_000 }), 'the corrections page'],
    ['a fetch fails on its status', (base, fetch) => fetchNpmPackageVersionEvidence('nostr-veil', '0.14.0', { fetch, registryUrl: base, timeoutMs: 5_000 }).catch(() => undefined), '{"error":"Not found"}'],
  ])('keeps the very response readable by the caller\'s fetch once %s', async (_name, run, body) => {
    const server = await serve((request, response) => {
      if (request.url === '/corrections') {
        response.writeHead(200, { 'content-type': 'text/plain' })
        response.end('the corrections page')
        return
      }
      response.writeHead(404, { 'content-type': 'application/json' })
      response.end('{"error":"Not found"}')
    })
    let kept: Response | undefined
    const keeping: EvidenceFetch = async (input, init) => {
      kept = await realFetch(String(input), init as RequestInit)
      return kept as unknown as EvidenceFetchResponse
    }
    try {
      await run(server.base, keeping)
      await expect(kept!.text()).resolves.toBe(body)
    } finally {
      await server.stop()
    }
  })

  it('leaves a pipe the caller\'s fetch makes from the body to run on', async () => {
    const server = await serve((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end('the corrections page')
    })
    let piped: Promise<string> | undefined
    const piping: EvidenceFetch = async (input, init) => {
      const response = await realFetch(String(input), init as RequestInit)
      const through = new TransformStream()
      piped = response.body!.pipeTo(through.writable).then(() => 'finished', () => 'failed')
      return new Response(through.readable, { status: response.status }) as unknown as EvidenceFetchResponse
    }
    try {
      const probed = await probeCorrectionChannel(`${server.base}/corrections`, { fetch: piping, timeoutMs: 5_000 })
      expect(probed.reachable).toBe(true)
      const outcome = await Promise.race([piped!, new Promise(resolve => setTimeout(() => resolve('running'), 50))])
      expect(outcome).not.toBe('failed')
    } finally {
      await server.stop()
    }
  })

  it('serves a second call from a response the caller\'s fetch keeps and hands out again', async () => {
    const server = await serve((_request, response) => writeJson(response, {
      versions: {
        '0.14.0': { ...registryBody.versions['0.14.0'] },
        '0.15.0': { ...registryBody.versions['0.14.0'], version: '0.15.0' },
      },
    }))
    const kept = new Map<string, Promise<Response>>()
    const memoising: EvidenceFetch = async (input, init) => {
      const key = String(input)
      if (!kept.has(key)) kept.set(key, realFetch(key, init as RequestInit))
      return (await kept.get(key)!).clone() as unknown as EvidenceFetchResponse
    }
    try {
      for (const version of ['0.14.0', '0.15.0']) {
        await expect(fetchNpmPackageVersionEvidence('nostr-veil', version, { fetch: memoising, registryUrl: server.base, timeoutMs: 5_000 }))
          .resolves.toMatchObject({ version })
      }
    } finally {
      await server.stop()
    }
  })

  it('is not told to stop for an answer with no body to read', async () => {
    const server = await serve((request, response) => {
      if (request.method === 'HEAD') {
        response.writeHead(200, { 'content-type': 'text/plain', 'content-length': '20' })
        response.end()
        return
      }
      response.writeHead(204)
      response.end()
    })
    const signals: AbortSignal[] = []
    const watching: EvidenceFetch = async (input, init) => {
      signals.push(init?.signal as AbortSignal)
      return realFetch(String(input).replace('https://example.com', server.base), init as RequestInit) as unknown as EvidenceFetchResponse
    }
    try {
      const head = await probeHttpsService(nip05Subject, { fetch: watching, method: 'HEAD', timeoutMs: 5_000 })
      const none = await probeCorrectionChannel(`${server.base}/corrections`, { fetch: watching, timeoutMs: 5_000 })
      expect([head.ok, none.reachable]).toEqual([true, true])
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(signals.map(signal => signal.aborted)).toEqual([false, false])
    } finally {
      await server.stop()
    }
  })

  it.each<[string, () => unknown]>([
    ['a body that is a Node stream', () => {
      const stream = new PassThrough()
      stream.write('the corrections page')
      return stream
    }],
    ['no body at all', () => undefined],
  ])('is not told to stop for an answer with %s', async (_name, makeBody) => {
    let signal: AbortSignal | undefined
    const body = makeBody()
    const answering: EvidenceFetch = async (_input, init) => {
      signal = init?.signal as AbortSignal
      return (body === undefined
        ? jsonResponse({}, { body: 'never' })
        : { ...jsonResponse({}), body }) as unknown as EvidenceFetchResponse
    }

    await expect(probeCorrectionChannel('https://labels.example.com/corrections', { fetch: answering, timeoutMs: 5_000 }))
      .resolves.toEqual({ reachable: true, url: 'https://labels.example.com/corrections' })
    expect(signal?.aborted).toBe(false)
    if (body instanceof PassThrough) {
      expect(body.destroyed).toBe(false)
      body.end()
    }
  })
})
