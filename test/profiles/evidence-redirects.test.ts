import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createServer as createRawServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  collectNip05DomainCompanionEvidence,
  collectPackageReleaseCompanionEvidence,
  fetchAddressableEventFromRelay,
  fetchJsonSbomEvidence,
  fetchNip05DocumentEvidence,
  fetchNpmPackageVersionEvidence,
  fetchOsvVulnerabilityReport,
  probeCorrectionChannel,
  probeHttpsService,
} from '../../src/index.js'
import type { EvidenceFetch, NostrRelayWebSocketConstructor } from '../../src/index.js'
import { fetchFollowingRedirects } from '../../src/profiles/redirects.js'

// The URL check sees a host named turned-away.test as one it refuses, as it refuses a host the
// URL parser does not give back as written, and one named unparsed.test as a URL whose written
// form the parser cannot read, with the parser's own error
const unparsed = vi.hoisted(() => {
  try {
    return new URL('https://[unparsed.test/')
  } catch (error) {
    return error
  }
})
vi.mock('../../src/profiles/url.js', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    readBackError: (url: URL) => url.hostname === 'turned-away.test'
      ? new TypeError('Invalid URL')
      : url.hostname === 'unparsed.test'
        ? unparsed
        : (actual.readBackError as (url: URL) => unknown)(url),
  }
})

// Whether the platform's URL parser may write a host it cannot read back is decided once per platform.
// Here each test says which kind of platform it runs as: one that may, unless it says otherwise
const platform = vi.hoisted(() => ({ mayNotReadBack: true }))
vi.mock('../../src/profiles/readback.js', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  hostsMayNotReadBack: () => platform.mayNotReadBack,
}))

const alice = 'aa'.repeat(32)
const packageSubject = 'npm:pkg@1.0.0'
const registryBody = { versions: { '1.0.0': { name: 'pkg', version: '1.0.0', dist: { integrity: 'sha512-x', tarball: 'https://registry.example/pkg.tgz' } } } }
const sbomBody = { bomFormat: 'CycloneDX', metadata: { component: { name: 'pkg', version: '1.0.0' } } }
const tarballDigest = 'cc'.repeat(32)

interface Call { url: string, init: Record<string, unknown> }
type Answer = (call: Call) => unknown

/** A global fetch that answers each call with the next answer given, the last one repeated, and records what it was asked */
function scripted(...answers: Answer[]) {
  const calls: Call[] = []
  const fetch = async (input: unknown, init?: Record<string, unknown>) => {
    const call = { url: String(input), init: { ...(init ?? {}) } }
    calls.push(call)
    return answers[Math.min(calls.length - 1, answers.length - 1)](call)
  }
  return { calls, fetch }
}
/** A global fetch that answers each URL with the answer given for it, and records what it was asked */
function routed(routes: Record<string, Answer>) {
  const calls: Call[] = []
  const fetch = async (input: unknown, init?: Record<string, unknown>) => {
    const call = { url: String(input), init: { ...(init ?? {}) } }
    calls.push(call)
    return (routes[call.url] ?? (() => new Response('not here', { status: 404 })))(call)
  }
  return { calls, fetch }
}
const moved = (status: number, location?: string): Answer => () => new Response(null, { status, headers: location === undefined ? {} : { location } })
const json = (value: unknown): Answer => () => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } })
const page: Answer = () => new Response('a page', { status: 200 })
/** What a platform that keeps a redirect to itself, as a browser does, answers a request made with redirect: 'manual' */
const kept: Answer = () => ({ type: 'opaqueredirect', ok: false, status: 0, headers: new Headers(), json: async () => null, text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) })
const redirectModes = (calls: Call[]) => calls.map(call => call.init.redirect)
const outcome = (promise: Promise<unknown>) => promise.then(
  value => ({ value }),
  (error: Error & { cause?: Error }) => ({ error: `${error.name}: ${error.message}`, cause: error.cause === undefined ? undefined : `${error.cause.name}: ${error.cause.message}` }),
)

afterEach(() => {
  vi.unstubAllGlobals()
  platform.mayNotReadBack = true
})

// The parts of a URL a caller can set, and the URLSearchParams methods that change a query
const URL_PARTS = ['href', 'protocol', 'username', 'password', 'host', 'hostname', 'port', 'pathname', 'search', 'hash'] as const
const QUERY_CHANGES = ['append', 'delete', 'set', 'sort'] as const

/**
 * Runs the call with each URL part setter, and each URLSearchParams method
 * that changes a query, replaced by one that records its name and throws, and
 * puts the originals back after. Returns what the call gave and what it set.
 */
async function withPartsWatched(call: () => unknown): Promise<{ result: unknown, set: string[] }> {
  const set: string[] = []
  const parts = URL_PARTS.map(part => [part, Object.getOwnPropertyDescriptor(URL.prototype, part)] as const)
  const changes = QUERY_CHANGES.map(method => [method, Object.getOwnPropertyDescriptor(URLSearchParams.prototype, method)] as const)
  try {
    for (const [part, descriptor] of parts) {
      if (descriptor?.set === undefined) throw new Error(`URL ${part} has no setter`)
      Object.defineProperty(URL.prototype, part, {
        ...descriptor,
        set() {
          set.push(`URL ${part}`)
          throw new Error(`URL ${part} was set`)
        },
      })
    }
    for (const [method, descriptor] of changes) {
      if (typeof descriptor?.value !== 'function') throw new Error(`URLSearchParams has no ${method}`)
      Object.defineProperty(URLSearchParams.prototype, method, {
        ...descriptor,
        value() {
          set.push(`URLSearchParams ${method}`)
          throw new Error(`URLSearchParams ${method} was called`)
        },
      })
    }
    return { result: await call(), set }
  } finally {
    for (const [part, descriptor] of parts) {
      if (descriptor !== undefined) Object.defineProperty(URL.prototype, part, descriptor)
    }
    for (const [method, descriptor] of changes) {
      if (descriptor !== undefined) Object.defineProperty(URLSearchParams.prototype, method, descriptor)
    }
  }
}

/** Each helper that fetches with the library's own fetch, the URL it asks for, and what the moved resource answers */
const HELPERS: Array<[string, () => Promise<unknown>, string, Answer]> = [
  ['the npm registry fetch', () => fetchNpmPackageVersionEvidence('pkg', '1.0.0', { registryUrl: 'https://registry.example', timeoutMs: 5_000 }), 'https://registry.example/pkg', json(registryBody)],
  ['the SBOM fetch', () => fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }), 'https://sbom.example/sbom.json', json(sbomBody)],
  ['the OSV query', () => fetchOsvVulnerabilityReport(packageSubject, { url: 'https://osv.example/v1/query', timeoutMs: 5_000 }), 'https://osv.example/v1/query', json({})],
  ['the HTTPS probe', () => probeHttpsService('domain:example.com', { timeoutMs: 5_000 }), 'https://example.com/', page],
  ['the HTTPS probe of a NIP-05 subject', () => probeHttpsService('nip05:alice@example.com', { timeoutMs: 5_000 }), 'https://example.com/.well-known/nostr.json?name=alice', page],
  ['the correction channel probe', () => probeCorrectionChannel('https://corrections.example/report', { timeoutMs: 5_000 }), 'https://corrections.example/report', page],
]

describe('the library\'s own fetch, used where no fetch is given, on a platform whose URL parser may write a host it cannot read back', () => {
  it.each(HELPERS)('asks the platform for %s with redirects left to the library, and follows one itself', async (_name, run, first, answer) => {
    const { calls, fetch } = scripted(moved(302, '/moved?to=here'), answer)
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(run())

    expect(result).not.toHaveProperty('error')
    expect(calls.map(call => call.url)).toEqual([first, new URL('/moved?to=here', first).href])
    expect(redirectModes(calls)).toEqual(['manual', 'manual'])
  })

  it('asks the platform for the package artefact with redirects left to the library, and follows one itself', async () => {
    const { calls, fetch } = scripted(json(registryBody), moved(301, 'https://cdn.example/pkg.tgz'), page)
    vi.stubGlobal('fetch', fetch)

    await collectPackageReleaseCompanionEvidence({
      checkedAt: 1,
      fetchArtefactDigest: true,
      registryUrl: 'https://registry.example',
      sbom: { subject: `package-digest:${packageSubject}:sha256:${tarballDigest}` },
      subject: `package-digest:${packageSubject}:sha256:${tarballDigest}`,
      timeoutMs: 5_000,
      vulnerabilityReport: { ok: true, subject: packageSubject, vulnerabilities: [] },
    })

    expect(calls.map(call => call.url)).toEqual(['https://registry.example/pkg', 'https://registry.example/pkg.tgz', 'https://cdn.example/pkg.tgz'])
    expect(redirectModes(calls)).toEqual(['manual', 'manual', 'manual'])
  })

  it.each<[number, string, boolean]>([
    [301, 'GET', false],
    [302, 'GET', false],
    [303, 'GET', false],
    [307, 'POST', true],
    [308, 'POST', true],
  ])('sends the OSV query on after a %i as a %s, with its body and content type kept: %s', async (status, method, keeps) => {
    const { calls, fetch } = scripted(moved(status, 'https://elsewhere.example/v1/query'), json({}))
    vi.stubGlobal('fetch', fetch)

    await outcome(fetchOsvVulnerabilityReport(packageSubject, { url: 'https://osv.example/v1/query', timeoutMs: 5_000 }))

    expect(calls).toHaveLength(2)
    expect(calls[1].init.method).toBe(method)
    expect(calls[1].init.body).toBe(keeps ? calls[0].init.body : undefined)
    expect((calls[1].init.headers as Record<string, string> | undefined)?.['content-type']).toBe(keeps ? 'application/json' : undefined)
    expect(calls[1].init.redirect).toBe('manual')
  })

  it.each<[string, number, string]>([
    ['HEAD', 303, 'HEAD'],
    ['GET', 303, 'GET'],
    ['PUT', 301, 'PUT'],
    ['post', 302, 'GET'],
    ['DELETE', 303, 'GET'],
    ['POST', 308, 'POST'],
    ['patch', 303, 'GET'],
  ])('sends a %s probe on after a %i as a %s', async (given, status, method) => {
    const { calls, fetch } = scripted(moved(status, '/moved'), page)
    vi.stubGlobal('fetch', fetch)

    await probeHttpsService('domain:example.com', { method: given, timeoutMs: 5_000 })

    expect(calls).toHaveLength(2)
    expect(calls[1].init.method).toBe(method)
  })

  it('follows twenty redirects', async () => {
    const { calls, fetch } = scripted(...Array.from({ length: 20 }, (_, hop) => moved(302, `/hop/${hop + 1}`)), json(sbomBody))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }))

    expect(result).toEqual({ value: { format: 'cyclonedx', packageName: 'pkg', version: '1.0.0' } })
    expect(calls).toHaveLength(21)
  })

  it('fails the fetch at a twenty-first redirect', async () => {
    const { calls, fetch } = scripted(moved(302, '/again'))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }))

    expect(result).toEqual({ error: 'TypeError: fetch failed', cause: 'Error: redirect count exceeded' })
    expect(calls).toHaveLength(21)
    expect(new Set(redirectModes(calls))).toEqual(new Set(['manual']))
  })

  it('lets go of the body of a redirect it follows', async () => {
    let cancelled = false
    const body = new ReadableStream({ cancel: () => { cancelled = true } })
    const { fetch } = scripted(() => new Response(body, { status: 302, headers: { location: '/moved' } }), json(sbomBody))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }))
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(result).toEqual({ value: { format: 'cyclonedx', packageName: 'pkg', version: '1.0.0' } })
    expect(cancelled).toBe(true)
  })

  it('reads a redirect whose headers cannot be read as the answer', async () => {
    const unreadable = { get: () => { throw new Error('no headers') } }
    const { calls, fetch } = scripted(() => ({ ok: false, status: 302, headers: unreadable, json: async () => null, text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) }))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }))

    expect(result).toEqual({ error: 'Error: SBOM fetch returned HTTP 302', cause: undefined })
    expect(calls).toHaveLength(1)
  })

  it('reads a redirect with no Location as the answer', async () => {
    const { calls, fetch } = scripted(moved(302))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }))

    expect(result).toEqual({ error: 'Error: SBOM fetch returned HTTP 302', cause: undefined })
    expect(redirectModes(calls)).toEqual(['manual'])
  })

  it.each<[string, string, string]>([
    ['an ftp URL', 'ftp://sbom.example/sbom.json', 'Error: URL scheme must be a HTTP(S) scheme'],
    ['a data URL', 'data:application/json,{}', 'Error: URL scheme must be a HTTP(S) scheme'],
    ['a javascript URL', 'javascript:void(0)', 'Error: URL scheme must be a HTTP(S) scheme'],
    ['a URL that does not parse', 'https://[sbom/', 'TypeError: Invalid URL'],
    ['a URL with a user name and password', 'https://user:secret@sbom.example/sbom.json', 'Error: cross origin not allowed for request mode "cors"'],
    ['a URL with a password and no user name', 'https://:secret@sbom.example/sbom.json', 'Error: cross origin not allowed for request mode "cors"'],
    ['a host the URL check turns away', 'https://turned-away.test/sbom.json', 'TypeError: Invalid URL'],
    ['an ftp URL whose host the URL check turns away, on its scheme', 'ftp://turned-away.test/sbom.json', 'Error: URL scheme must be a HTTP(S) scheme'],
  ])('follows no redirect to %s', async (_name, location, cause) => {
    const { calls, fetch } = scripted(moved(302, location), json(sbomBody))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }))

    expect(result).toEqual({ error: 'TypeError: fetch failed', cause })
    expect(calls.map(call => call.url)).toEqual(['https://sbom.example/sbom.json'])
  })

  it('reads a probe whose redirect is turned away as not ok', async () => {
    const { calls, fetch } = scripted(moved(302, 'https://turned-away.test/'), page)
    vi.stubGlobal('fetch', fetch)

    expect(await probeHttpsService('domain:example.com', { timeoutMs: 5_000 })).toEqual({ ok: false, url: 'https://example.com/' })
    expect(calls).toHaveLength(1)
  })

  it('reads a redirect a platform keeps to itself, as a browser does, as a failed answer, asking for it once', async () => {
    const { calls, fetch } = scripted(kept, json(sbomBody))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }))

    expect(result).toEqual({ error: 'Error: SBOM fetch returned HTTP 0', cause: undefined })
    expect(redirectModes(calls)).toEqual(['manual'])
  })

  it('leaves a redirect from a fetch the caller gives to that fetch', async () => {
    const { calls, fetch } = scripted(moved(302, '/moved'), json(sbomBody))

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { fetch: fetch as unknown as EvidenceFetch, timeoutMs: 5_000 }))

    expect(result).toEqual({ error: 'Error: SBOM fetch returned HTTP 302', cause: undefined })
    expect(calls).toHaveLength(1)
    expect(calls[0].init).not.toHaveProperty('redirect')
  })
})

// No helper sends these headers today, so this asks the redirect rules directly
describe('the headers a followed redirect sends on', () => {
  it('keeps the headers that carry credentials within one origin, and drops them on the way to another', async () => {
    const headers = { Authorization: 'Bearer token', Cookie: 'session=1', 'Proxy-Authorization': 'Basic x', accept: 'application/json' }
    const { calls, fetch } = scripted(moved(302, '/same-origin'), moved(302, 'https://other.example/moved'), page)

    await fetchFollowingRedirects(fetch, 'https://one.example/start', { headers }, true)

    expect(calls.map(call => call.url)).toEqual(['https://one.example/start', 'https://one.example/same-origin', 'https://other.example/moved'])
    expect(calls.map(call => call.init.headers)).toEqual([headers, headers, { accept: 'application/json' }])
  })
})

describe('the NIP-05 document fetch, which follows no redirect where no fetch is given', () => {
  it.each([true, false])('reads a redirect from the document as a failed answer, where the URL parser may not read a host back: %s', async (mayNot) => {
    platform.mayNotReadBack = mayNot
    const { calls, fetch } = scripted(moved(302, '/elsewhere.json'), json({ names: { alice } }))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchNip05DocumentEvidence('nip05:alice@example.com', { timeoutMs: 5_000 }))

    expect(result).toEqual({ error: 'Error: NIP-05 document returned HTTP 302', cause: undefined })
    expect(redirectModes(calls)).toEqual(['manual'])
  })

  it.each([true, false])('reads a redirect a platform keeps to itself as a failed answer, where the URL parser may not read a host back: %s', async (mayNot) => {
    platform.mayNotReadBack = mayNot
    const { calls, fetch } = scripted(kept, json({ names: { alice } }))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchNip05DocumentEvidence('nip05:alice@example.com', { timeoutMs: 5_000 }))

    expect(result).toEqual({ error: 'Error: NIP-05 document returned HTTP 0', cause: undefined })
    expect(redirectModes(calls)).toEqual(['manual'])
  })

  it('leaves a redirect from a fetch the caller gives to that fetch', async () => {
    const { calls, fetch } = scripted(moved(302, '/elsewhere.json'), json({ names: { alice } }))

    await outcome(fetchNip05DocumentEvidence('nip05:alice@example.com', { fetch: fetch as unknown as EvidenceFetch, timeoutMs: 5_000 }))

    expect(calls).toHaveLength(1)
    expect(calls[0].init).not.toHaveProperty('redirect')
  })

  it('fails the resolution in the collector while the HTTPS probe follows the same redirect', async () => {
    const { calls, fetch } = routed({
      'https://example.com/.well-known/nostr.json?name=alice': moved(302, '/elsewhere.json'),
      'https://example.com/elsewhere.json': json({ names: { alice } }),
    })
    vi.stubGlobal('fetch', fetch)

    const evidence = await collectNip05DomainCompanionEvidence({ checkDnsOwner: () => true, checkedAt: 1, expectedPubkey: alice, subject: 'nip05:alice@example.com', timeoutMs: 5_000 })

    expect(evidence.map(item => [item.id, item.status])).toEqual([['nip05-resolution', 'fail'], ['https-probe', 'pass'], ['dns-owner-check', 'pass']])
    expect(calls.map(call => call.url).sort()).toEqual([
      'https://example.com/.well-known/nostr.json?name=alice',
      'https://example.com/.well-known/nostr.json?name=alice',
      'https://example.com/elsewhere.json',
    ])
  })
})

/** A socket that records the URL it is made with and closes at once */
function recordingSocket() {
  const made: string[] = []
  class Socket {
    constructor(url: string) {
      made.push(url)
    }

    addEventListener(type: string, listener: (event: { data?: unknown }) => void): void {
      if (type === 'close') setTimeout(() => listener({}), 0)
    }

    close(): void {}

    send(): void {}
  }
  return { made, Socket: Socket as unknown as NostrRelayWebSocketConstructor }
}
const listSubject = `30000:${'bb'.repeat(32)}:list`

describe('the relay fetch', () => {
  it.each(['wss://turned-away.test/', 'ws://turned-away.test/', 'https://turned-away.test/', 'http://turned-away.test:7777/path', 'https://turned-away.test/#part'])(
    'makes no socket of the platform\'s own for %s, a relay URL the URL check turns away',
    async (relayUrl) => {
      const { made, Socket } = recordingSocket()
      vi.stubGlobal('WebSocket', Socket)

      const result = await outcome(fetchAddressableEventFromRelay({ relayUrl, subject: listSubject, timeoutMs: 1_000 }))

      expect(result).toEqual({ error: 'TypeError: Invalid URL', cause: undefined })
      expect(made).toEqual([])
    },
  )

  it.each(['wss://turned-away.test/#part', 'wss://turned-away.test/#', 'ftp://turned-away.test/', 'nostr+relay://turned-away.test', 'not a URL', 'wss://relay.example.com/'])(
    'hands the platform\'s own socket %s, which it reads itself',
    async (relayUrl) => {
      const { made, Socket } = recordingSocket()
      vi.stubGlobal('WebSocket', Socket)

      await outcome(fetchAddressableEventFromRelay({ relayUrl, subject: listSubject, timeoutMs: 1_000 }))

      expect(made).toEqual([relayUrl])
    },
  )

  it.each(['//turned-away.test/', '/relay'])('makes no socket of the platform\'s own for %s where the socket would read it as a URL the URL check turns away', async (relayUrl) => {
    const { made, Socket } = recordingSocket()
    vi.stubGlobal('WebSocket', Socket)

    const result = await withGlobalOrigin('http://turned-away.test/', () => outcome(fetchAddressableEventFromRelay({ relayUrl, subject: listSubject, timeoutMs: 1_000 })))

    expect(result).toEqual({ error: 'TypeError: Invalid URL', cause: undefined })
    expect(made).toEqual([])
  })

  it('turns a relay URL away with the parser\'s own error, as the parser gives it', async () => {
    const { made, Socket } = recordingSocket()
    vi.stubGlobal('WebSocket', Socket)

    const result = await fetchAddressableEventFromRelay({ relayUrl: 'wss://unparsed.test/', subject: listSubject, timeoutMs: 1_000 }).then(() => undefined, (error: unknown) => error)

    expect(result).toBe(unparsed)
    expect(result).toMatchObject({ code: 'ERR_INVALID_URL', input: 'https://[unparsed.test/' })
    expect(made).toEqual([])
  })

  it('names the relay URL it read once in the error a socket of its own reports', async () => {
    let reads = 0
    const relayUrl = { toString: () => { reads += 1; return 'wss://relay.example.com/' } }
    class Failing {
      constructor(_url: string) {}

      addEventListener(type: string, listener: (event: { data?: unknown }) => void): void {
        if (type === 'error') setTimeout(() => listener({}), 0)
      }

      close(): void {}

      send(): void {}
    }
    vi.stubGlobal('WebSocket', Failing)

    const result = await outcome(fetchAddressableEventFromRelay({ relayUrl: relayUrl as unknown as string, subject: listSubject, timeoutMs: 1_000 }))

    expect(result).toEqual({ error: `Error: WebSocket error while fetching ${listSubject} from wss://relay.example.com/`, cause: undefined })
    expect(reads).toBe(1)
  })

  it('hands the platform\'s own socket a relay URL that cannot be read as a string as given', async () => {
    const { made, Socket } = recordingSocket()
    vi.stubGlobal('WebSocket', Socket)
    const relayUrl = Symbol('relay')

    await outcome(fetchAddressableEventFromRelay({ relayUrl: relayUrl as unknown as string, subject: listSubject, timeoutMs: 1_000 }))

    expect(made).toHaveLength(1)
    expect(made[0]).toBe(relayUrl)
  })

  it('hands the platform\'s own socket a relative relay URL as given where it reads it as a URL the check passes', async () => {
    const { made, Socket } = recordingSocket()
    vi.stubGlobal('WebSocket', Socket)

    await withGlobalOrigin('http://relay.example.com/', () => outcome(fetchAddressableEventFromRelay({ relayUrl: '//relay.example.com/', subject: listSubject, timeoutMs: 1_000 })))

    expect(made).toEqual(['//relay.example.com/'])
  })

  it.each(['https://turned-away.test/', 'wss://relay.example.com/', 'https://relay.example.com/', 'nostr+relay://relay.example.com', 'not a URL', '/relay'])(
    'hands a socket the caller gives %s as given',
    async (relayUrl) => {
      const { made, Socket } = recordingSocket()

      await outcome(fetchAddressableEventFromRelay({ relayUrl, subject: listSubject, timeoutMs: 1_000, WebSocket: Socket }))

      expect(made).toEqual([relayUrl])
    },
  )

  it.each<[string, string, unknown]>([
    ['https://turned-away.test/', '[]', { error: 'TypeError: Invalid URL', cause: undefined }],
    ['wss://relay.example.com/', '["wss://relay.example.com/"]', { value: undefined }],
  ])('reads a relay URL given as an object once, as the platform\'s own socket reads it: %s', async (text, made, expected) => {
    const sockets = recordingSocket()
    vi.stubGlobal('WebSocket', sockets.Socket)
    let reads = 0
    const relayUrl = { toString: () => { reads += 1; return text } } as unknown as string

    const result = await outcome(fetchAddressableEventFromRelay({ relayUrl, subject: listSubject, timeoutMs: 1_000 }))

    expect(result).toEqual(expected)
    expect(JSON.stringify(sockets.made)).toBe(made)
    expect(reads).toBe(1)
  })
})

describe('the relay fetch on a platform whose URL parser reads back every host it writes', () => {
  beforeEach(() => {
    platform.mayNotReadBack = false
  })

  it.each(['https://turned-away.test/', 'wss://turned-away.test/', 'http://turned-away.test:7777/path', 'not a URL'])('hands the platform\'s own socket %s as given', async (relayUrl) => {
    const { made, Socket } = recordingSocket()
    vi.stubGlobal('WebSocket', Socket)

    await outcome(fetchAddressableEventFromRelay({ relayUrl, subject: listSubject, timeoutMs: 1_000 }))

    expect(made).toEqual([relayUrl])
  })

  it('hands the platform\'s own socket a relay URL given as an object as that object', async () => {
    const { made, Socket } = recordingSocket()
    vi.stubGlobal('WebSocket', Socket)
    let reads = 0
    const relayUrl = { toString: () => { reads += 1; return 'wss://relay.example.com/' } }

    await outcome(fetchAddressableEventFromRelay({ relayUrl: relayUrl as unknown as string, subject: listSubject, timeoutMs: 1_000 }))

    expect(made).toHaveLength(1)
    expect(made[0]).toBe(relayUrl)
    expect(reads).toBe(0)
  })
})

describe('a redirect and a relay URL', () => {
  it('are followed and checked without setting any part of a URL', async () => {
    const { calls, fetch } = scripted(moved(302, 'https://elsewhere.example/sbom.json'), moved(307, '../moved/sbom.json?again#part'), json(sbomBody))
    vi.stubGlobal('fetch', fetch)
    const { made, Socket } = recordingSocket()
    vi.stubGlobal('WebSocket', Socket)

    const { result, set } = await withPartsWatched(async () => [
      await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 })),
      await outcome(fetchAddressableEventFromRelay({ relayUrl: 'https://turned-away.test/', subject: listSubject, timeoutMs: 1_000 })),
      await outcome(fetchAddressableEventFromRelay({ relayUrl: 'https://relay.example.com/', subject: listSubject, timeoutMs: 1_000 })),
    ])

    expect(set).toStrictEqual([])
    expect(result).toEqual([
      { value: { format: 'cyclonedx', packageName: 'pkg', version: '1.0.0' } },
      { error: 'TypeError: Invalid URL', cause: undefined },
      { value: undefined },
    ])
    expect(calls.map(call => call.url)).toEqual(['https://sbom.example/sbom.json', 'https://elsewhere.example/sbom.json', 'https://elsewhere.example/moved/sbom.json?again#part'])
    expect(made).toEqual(['https://relay.example.com/'])
  })
})

/** The error the platform's fetch gives for a Location that is not a valid header value */
function stringFieldError(value: string): string {
  try {
    (value as unknown as Record<string, unknown>).hash = ''
  } catch (error) {
    return `${(error as Error).name}: ${(error as Error).message}`
  }
  return 'no error'
}
/** A response whose Location is read through a headers object of its own, as given, and whose URL is the one given */
const locatedAt = (status: number, location: string, url?: string): Answer => () => ({
  ok: false, status, url, headers: { get: (name: string) => (name === 'location' ? location : null) }, json: async () => null, text: async () => '', arrayBuffer: async () => new ArrayBuffer(0),
})
/** The origin the platform's fetch and socket resolve a relative URL against, where one is set */
const GLOBAL_ORIGIN = Symbol.for('undici.globalOrigin.1')
/** Runs the call with that origin set, then takes it away */
async function withGlobalOrigin<T>(origin: string, call: () => Promise<T>): Promise<T> {
  ;(globalThis as Record<symbol, unknown>)[GLOBAL_ORIGIN] = new URL(origin)
  try {
    return await call()
  } finally {
    Reflect.deleteProperty(globalThis, GLOBAL_ORIGIN)
  }
}
describe('a Location as the platform reads one', () => {
  it.each(['/next ', '/next\t', ' /next', '\t/next', '/ne\nxt', '/next\0'])('fails the fetch on %j, which is not a valid header value, as the platform does', async (location) => {
    const { calls, fetch } = scripted(locatedAt(302, location), json(sbomBody))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }))

    expect(result).toEqual({ error: 'TypeError: fetch failed', cause: stringFieldError(location) })
    expect(calls).toHaveLength(1)
  })

  it('resolves a Location against the URL the response gives, as the platform does', async () => {
    const { calls, fetch } = scripted(locatedAt(302, 'moved.json', 'https://sbom.example/files/sbom.json'), json(sbomBody))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchJsonSbomEvidence('/files/sbom.json', { timeoutMs: 5_000 }))

    expect(result).toEqual({ value: { format: 'cyclonedx', packageName: 'pkg', version: '1.0.0' } })
    expect(calls.map(call => call.url)).toEqual(['/files/sbom.json', 'https://sbom.example/files/moved.json'])
  })

  it('resolves a Location against the URL asked for where the response gives none', async () => {
    const { calls, fetch } = scripted(locatedAt(302, 'moved.json', ''), json(sbomBody))
    vi.stubGlobal('fetch', fetch)

    await outcome(fetchJsonSbomEvidence('https://sbom.example/files/sbom.json', { timeoutMs: 5_000 }))

    expect(calls.map(call => call.url)).toEqual(['https://sbom.example/files/sbom.json', 'https://sbom.example/files/moved.json'])
  })

  it('keeps a byte order mark at the start of a Location, as the platform does', async () => {
    const { calls, fetch } = scripted(locatedAt(302, '\xef\xbb\xbf/next'), json(sbomBody))
    vi.stubGlobal('fetch', fetch)

    await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }))

    expect(calls.map(call => call.url)).toEqual(['https://sbom.example/sbom.json', 'https://sbom.example/%EF%BB%BF/next'])
  })

  it('reads a 300 as the answer, with its Location unfollowed', async () => {
    const { calls, fetch } = scripted(moved(300, '/next'), json(sbomBody))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }))

    expect(result).toEqual({ error: 'Error: SBOM fetch returned HTTP 300', cause: undefined })
    expect(calls).toHaveLength(1)
  })

  it('fails a twenty-first redirect to a URL with credentials on the count, as the platform does', async () => {
    const { fetch } = scripted(...Array.from({ length: 20 }, (_, hop) => moved(302, `/hop/${hop + 1}`)), moved(302, 'https://user:secret@sbom.example/sbom.json'))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }))

    expect(result).toEqual({ error: 'TypeError: fetch failed', cause: 'Error: redirect count exceeded' })
  })

  it('fails a twenty-first redirect to ftp on its scheme, as the platform does', async () => {
    const { fetch } = scripted(...Array.from({ length: 20 }, (_, hop) => moved(302, `/hop/${hop + 1}`)), moved(302, 'ftp://sbom.example/sbom.json'))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }))

    expect(result).toEqual({ error: 'TypeError: fetch failed', cause: 'Error: URL scheme must be a HTTP(S) scheme' })
  })
})

describe('a redirect followed after the helper has settled', () => {
  it('is not followed: nothing more is sent once the deadline has passed', async () => {
    const calls: string[] = []
    // A global fetch that does not listen to its signal, and answers a redirect late
    vi.stubGlobal('fetch', async (input: unknown) => {
      calls.push(String(input))
      await new Promise(resolve => setTimeout(resolve, 120))
      return new Response(null, { status: 302, headers: { location: `/hop/${calls.length}` } })
    })

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 40 }))
    await new Promise(resolve => setTimeout(resolve, 400))

    expect(result).toEqual({ error: 'Error: SBOM fetch did not answer within 40 ms', cause: undefined })
    expect(calls).toEqual(['https://sbom.example/sbom.json'])
  })

  it('is not asked for again where the platform keeps it to itself and answers late', async () => {
    const modes: unknown[] = []
    vi.stubGlobal('fetch', async (_input: unknown, init?: Record<string, unknown>) => {
      modes.push(init?.redirect)
      await new Promise(resolve => setTimeout(resolve, 120))
      return { type: 'opaqueredirect', ok: false, status: 0, headers: new Headers(), json: async () => null, text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) }
    })

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 40 }))
    await new Promise(resolve => setTimeout(resolve, 400))

    expect(result).toEqual({ error: 'Error: SBOM fetch did not answer within 40 ms', cause: undefined })
    expect(modes).toEqual(['manual'])
  })
})

describe('the library\'s own fetch on a platform whose URL parser reads back every host it writes', () => {
  beforeEach(() => {
    platform.mayNotReadBack = false
  })

  it.each(HELPERS)(
    'calls the global fetch for %s with the request as the helper makes it, and leaves a redirect to it',
    async (_name, run, first) => {
      const seen: Array<{ input: unknown, init: Record<string, unknown> }> = []
      vi.stubGlobal('fetch', async (input: unknown, init: Record<string, unknown>) => {
        seen.push({ input, init })
        return new Response(null, { status: 302, headers: { location: '/moved' } })
      })

      await outcome(run())

      expect(seen).toHaveLength(1)
      expect(seen[0].input).toBe(first)
      expect(seen[0].init).not.toHaveProperty('redirect')
      expect(seen[0].init.signal).toBeInstanceOf(AbortSignal)
    },
  )

  it('reads a redirect the global fetch hands back as the answer, as before', async () => {
    const { calls, fetch } = scripted(moved(302, '/moved'), json(sbomBody))
    vi.stubGlobal('fetch', fetch)

    const result = await outcome(fetchJsonSbomEvidence('https://sbom.example/sbom.json', { timeoutMs: 5_000 }))

    expect(result).toEqual({ error: 'Error: SBOM fetch returned HTTP 302', cause: undefined })
    expect(calls).toHaveLength(1)
  })
})

describe('the redirect module', () => {
  it('reads no getter of URL or Request when it is loaded, so it loads where neither is defined', async () => {
    vi.resetModules()
    const read: unknown[] = []
    const real = Object.getOwnPropertyDescriptor
    const spy = vi.spyOn(Object, 'getOwnPropertyDescriptor').mockImplementation((target: object, key: PropertyKey) => {
      if (target === URL.prototype || (typeof Request === 'function' && target === Request.prototype)) read.push(key)
      return real(target, key)
    })
    try {
      await import('../../src/profiles/redirects.js')
    } finally {
      spy.mockRestore()
    }

    expect(read).toEqual([])
  })
})

describe('a URL given as a Request or a URL object', () => {
  it('is fetched as given, and a redirect from it resolved against its URL', async () => {
    const inputs: unknown[] = []
    const { calls, fetch } = scripted(moved(302, '/moved'), json(sbomBody))
    vi.stubGlobal('fetch', (input: unknown, init?: Record<string, unknown>) => {
      inputs.push(input)
      return fetch(typeof input === 'string' ? input : (input as { url?: string, href?: string }).url ?? (input as { href: string }).href, init)
    })

    const result = await outcome(fetchJsonSbomEvidence(new Request('https://sbom.example/sbom.json') as unknown as string, { timeoutMs: 5_000 }))

    expect(result).toEqual({ value: { format: 'cyclonedx', packageName: 'pkg', version: '1.0.0' } })
    expect(inputs[0]).toBeInstanceOf(Request)
    expect(calls.map(call => call.url)).toEqual(['https://sbom.example/sbom.json', 'https://sbom.example/moved'])
  })

  it('is fetched as given where it is a URL object', async () => {
    const inputs: unknown[] = []
    const { fetch } = scripted(moved(302, '/moved'), json(sbomBody))
    vi.stubGlobal('fetch', (input: unknown, init?: Record<string, unknown>) => {
      inputs.push(input)
      return fetch(String(input), init)
    })

    const result = await outcome(fetchJsonSbomEvidence(new URL('https://sbom.example/sbom.json') as unknown as string, { timeoutMs: 5_000 }))

    expect(result).toEqual({ value: { format: 'cyclonedx', packageName: 'pkg', version: '1.0.0' } })
    expect(inputs[0]).toBeInstanceOf(URL)
  })
})

/** A server on this machine that writes each answer's bytes as given, so a header can hold what the Headers class would trim */
async function serveRaw(answer: (path: string) => string) {
  const requests: string[] = []
  const sockets = new Set<import('node:net').Socket>()
  const server = createRawServer((socket) => {
    sockets.add(socket)
    let buffered = ''
    socket.on('error', () => {})
    socket.on('data', (chunk) => {
      buffered += chunk.toString('latin1')
      while (buffered.includes('\r\n\r\n')) {
        const head = buffered.slice(0, buffered.indexOf('\r\n\r\n'))
        buffered = buffered.slice(buffered.indexOf('\r\n\r\n') + 4)
        const path = head.split(' ')[1]
        requests.push(path)
        socket.write(Buffer.from(answer(path), 'latin1'))
      }
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = server.address() as AddressInfo
  return {
    base: `http://127.0.0.1:${port}`,
    requests,
    stop: () => new Promise<void>((resolve) => {
      for (const socket of sockets) socket.destroy()
      server.close(() => resolve())
    }),
  }
}

/** What a fetch from the server gives, and the paths the server is asked for, with the library following and with the platform following */
async function bothWays(answer: (path: string) => string): Promise<Array<{ result: unknown, requests: string[] }>> {
  const seen = []
  for (const mayNot of [true, false]) {
    platform.mayNotReadBack = mayNot
    const server = await serveRaw(answer)
    try {
      seen.push({ result: await outcome(fetchJsonSbomEvidence(`${server.base}/start`, { timeoutMs: 5_000 })), requests: [...server.requests] })
    } finally {
      await server.stop()
    }
  }
  return seen
}

describe('a Location from a server on this machine', () => {
  it.each(['/next\xa0', '\xa0/next'])('is followed where it holds byte A0 at an end, %j, as the platform follows it', async (location) => {
    const sbom = JSON.stringify(sbomBody)
    const [library, platformFollowed] = await bothWays(path => path === '/start'
      ? `HTTP/1.1 302 Found\r\nlocation: ${location}\r\ncontent-length: 0\r\n\r\n`
      : `HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: ${sbom.length}\r\n\r\n${sbom}`)

    expect(library).toEqual(platformFollowed)
    expect(library.requests).toHaveLength(2)
  })

  it('follows an empty Location back to the URL that gave it, as the platform does, until the count runs out', async () => {
    const [library, platformFollowed] = await bothWays(() => 'HTTP/1.1 302 Found\r\nlocation: \r\ncontent-length: 0\r\n\r\n')

    expect(library).toEqual(platformFollowed)
    expect(library.result).toEqual({ error: 'TypeError: fetch failed', cause: 'Error: redirect count exceeded' })
    expect(library.requests).toHaveLength(21)
  })

  it.each(['/next ', '/next\t'])('fails the fetch on %j, as the platform does', async (location) => {
    const sbom = JSON.stringify(sbomBody)
    const server = await serveRaw(path => path === '/next'
      ? `HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: ${sbom.length}\r\n\r\n${sbom}`
      : `HTTP/1.1 302 Found\r\nlocation: ${location}\r\ncontent-length: 0\r\n\r\n`)
    try {
      const result = await outcome(fetchJsonSbomEvidence(`${server.base}/start`, { timeoutMs: 5_000 }))

      expect(result).toEqual({ error: 'TypeError: fetch failed', cause: stringFieldError(location) })
      expect(server.requests).toEqual(['/start'])
    } finally {
      await server.stop()
    }
  })

  it('keeps a byte order mark at its start, as the platform does', async () => {
    const sbom = JSON.stringify(sbomBody)
    const server = await serveRaw(path => path === '/start'
      ? 'HTTP/1.1 302 Found\r\nlocation: \xef\xbb\xbf/next\r\ncontent-length: 0\r\n\r\n'
      : `HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: ${sbom.length}\r\n\r\n${sbom}`)
    try {
      await outcome(fetchJsonSbomEvidence(`${server.base}/start`, { timeoutMs: 5_000 }))

      expect(server.requests).toEqual(['/start', '/%EF%BB%BF/next'])
    } finally {
      await server.stop()
    }
  })
})

/** A server on this machine that answers each path with the handler given for it */
async function serve(routes: Record<string, (request: IncomingMessage, response: ServerResponse, body: string) => void>) {
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const path = new URL(request.url ?? '/', 'http://localhost').pathname
      const route = routes[path] ?? routes['*']
      route(request, response, Buffer.concat(chunks).toString('utf8'))
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
  const { port } = server.address() as AddressInfo
  return {
    base: `http://127.0.0.1:${port}`,
    stop: () => new Promise<void>((resolve) => {
      server.closeAllConnections()
      server.close(() => resolve())
    }),
  }
}
const send = (status: number, headers: Record<string, string>, body = '') => (_request: IncomingMessage, response: ServerResponse) => {
  response.writeHead(status, headers)
  response.end(body)
}
const sendJson = (value: unknown) => send(200, { 'content-type': 'application/json' }, JSON.stringify(value))
/** The OSV answer: clean for the query as sent, and a finding naming what came instead */
const osv = (request: IncomingMessage, response: ServerResponse, body: string) => {
  const sent = request.method === 'POST' && request.headers['content-type'] === 'application/json' && body.includes('"pkg"')
  sendJson(sent ? {} : { vulns: [{ id: `${request.method} ${request.headers['content-type'] ?? 'no content type'}` }] })(request, response)
}

describe('redirects from a server on this machine', () => {
  let server: Awaited<ReturnType<typeof serve>>
  const realFetch = globalThis.fetch

  beforeAll(async () => {
    const chain: Record<string, ReturnType<typeof send>> = {}
    for (let hop = 0; hop < 21; hop += 1) chain[`/chain/${hop}`] = send(302, { location: `/chain/${hop + 1}` })
    chain['/chain/20'] = sendJson(sbomBody)
    server = await serve({
      ...chain,
      '/chain/21-start': send(302, { location: '/long/1' }),
      '/long/1': send(302, { location: '/chain/0' }),
      '/loop/a': send(302, { location: '/loop/b' }),
      '/loop/b': send(302, { location: '/loop/a' }),
      '/corrections': send(302, { location: '/corrections/new' }),
      '/corrections/new': send(200, {}, 'the corrections page'),
      '/sbom.json': send(301, { location: '/files/sbom.json' }),
      '/files/sbom.json': sendJson(sbomBody),
      '/files/start': send(302, { location: 'sbom.json' }),
      '/registry/pkg': send(307, { location: '/mirror/pkg' }),
      '/mirror/pkg': sendJson(registryBody),
      '/osv/301': send(301, { location: '/osv/answer' }),
      '/osv/303': send(303, { location: '/osv/answer' }),
      '/osv/307': send(307, { location: '/osv/answer' }),
      '/osv/308': send(308, { location: '/osv/answer' }),
      '/osv/answer': osv,
      '/no-location': send(302, {}),
      // A Location written in UTF-8, as some servers send one
      '/utf8': send(302, { location: Buffer.from('/files/sübom.json', 'utf8').toString('latin1') }),
      '/files/s%C3%BCbom.json': sendJson(sbomBody),
      '/to-ftp': send(302, { location: 'ftp://127.0.0.1/sbom.json' }),
      '/.well-known/nostr.json': send(302, { location: '/.well-known/moved.json' }),
      '/.well-known/moved.json': sendJson({ names: { alice } }),
      '*': send(404, {}, 'not here'),
    })
  })

  afterAll(async () => {
    await server.stop()
  })

  /** A global fetch that sends what is for example.com to this server */
  const toServer = () => vi.stubGlobal('fetch', (input: unknown, init?: RequestInit) => realFetch(String(input).replace('https://example.com', server.base), init))

  const sbomRead = { value: { format: 'cyclonedx', packageName: 'pkg', version: '1.0.0' } }
  const osvFinding = (id: string) => ({ value: { critical: 0, high: 0, ok: false, subject: packageSubject, vulnerabilities: [{ id }] } })
  const osvClean = { value: { critical: 0, high: 0, ok: true, subject: packageSubject, vulnerabilities: [] } }
  it.each<[string, (base: string) => Promise<unknown>, (base: string) => unknown]>([
    ['reaches a correction channel moved with a 302', base => probeCorrectionChannel(`${base}/corrections`, { timeoutMs: 5_000 }), base => ({ value: { reachable: true, url: `${base}/corrections` } })],
    ['reads an SBOM moved with a 301', base => fetchJsonSbomEvidence(`${base}/sbom.json`, { timeoutMs: 5_000 }), () => sbomRead],
    ['reads a registry answer moved with a 307', async base => (await fetchNpmPackageVersionEvidence('pkg', '1.0.0', { registryUrl: `${base}/registry`, timeoutMs: 5_000 })).version, () => ({ value: '1.0.0' })],
    ['sends the OSV query on as a GET after a 301', base => fetchOsvVulnerabilityReport(packageSubject, { url: `${base}/osv/301`, timeoutMs: 5_000 }), () => osvFinding('GET no content type')],
    ['sends the OSV query on as a GET after a 303', base => fetchOsvVulnerabilityReport(packageSubject, { url: `${base}/osv/303`, timeoutMs: 5_000 }), () => osvFinding('GET no content type')],
    ['sends the OSV query on as it is after a 307', base => fetchOsvVulnerabilityReport(packageSubject, { url: `${base}/osv/307`, timeoutMs: 5_000 }), () => osvClean],
    ['sends the OSV query on as it is after a 308', base => fetchOsvVulnerabilityReport(packageSubject, { url: `${base}/osv/308`, timeoutMs: 5_000 }), () => osvClean],
    ['follows twenty redirects', base => fetchJsonSbomEvidence(`${base}/chain/0`, { timeoutMs: 5_000 }), () => sbomRead],
    ['fails the fetch at a twenty-first redirect', base => fetchJsonSbomEvidence(`${base}/chain/21-start`, { timeoutMs: 5_000 }), () => ({ error: 'TypeError: fetch failed', cause: 'Error: redirect count exceeded' })],
    ['fails the fetch on a redirect loop', base => fetchJsonSbomEvidence(`${base}/loop/a`, { timeoutMs: 5_000 }), () => ({ error: 'TypeError: fetch failed', cause: 'Error: redirect count exceeded' })],
    ['reads a redirect with no Location as the answer', base => fetchJsonSbomEvidence(`${base}/no-location`, { timeoutMs: 5_000 }), () => ({ error: 'Error: SBOM fetch returned HTTP 302', cause: undefined })],
    ['follows a Location written in UTF-8 as the platform reads it', base => fetchJsonSbomEvidence(`${base}/utf8`, { timeoutMs: 5_000 }), () => sbomRead],
    ['follows no redirect to an ftp URL', base => fetchJsonSbomEvidence(`${base}/to-ftp`, { timeoutMs: 5_000 }), () => ({ error: 'TypeError: fetch failed', cause: 'Error: URL scheme must be a HTTP(S) scheme' })],
  ])('%s', async (_name, run, expected) => {
    expect(await outcome(run(server.base))).toEqual(expected(server.base))
  })

  it.each([true, false])('reads a moved NIP-05 document as a failed answer, where the URL parser may not read a host back: %s', async (mayNot) => {
    platform.mayNotReadBack = mayNot
    toServer()

    expect(await outcome(fetchNip05DocumentEvidence('nip05:alice@example.com', { timeoutMs: 5_000 }))).toEqual({ error: 'Error: NIP-05 document returned HTTP 302', cause: undefined })
  })

  it.each([true, false])('follows a redirect from a URL given relative to the platform\'s origin where the platform does, the library following: %s', async (mayNot) => {
    platform.mayNotReadBack = mayNot

    expect(await withGlobalOrigin(`${server.base}/`, () => outcome(fetchJsonSbomEvidence('/files/start', { timeoutMs: 5_000 })))).toEqual(sbomRead)
  })

  it.each<[string, (base: string) => Promise<unknown>, (base: string) => unknown]>([
    ['reads an SBOM moved with a 301', base => fetchJsonSbomEvidence(`${base}/sbom.json`, { timeoutMs: 5_000 }), () => sbomRead],
    ['fails the fetch at a twenty-first redirect', base => fetchJsonSbomEvidence(`${base}/chain/21-start`, { timeoutMs: 5_000 }), () => ({ error: 'TypeError: fetch failed', cause: 'Error: redirect count exceeded' })],
  ])('leaves the platform to follow where the URL parser reads back every host it writes: %s', async (_name, run, expected) => {
    platform.mayNotReadBack = false

    expect(await outcome(run(server.base))).toEqual(expected(server.base))
  })

  it('follows a redirect from the HTTPS probe of a NIP-05 subject', async () => {
    toServer()

    expect(await probeHttpsService('nip05:alice@example.com', { timeoutMs: 5_000 })).toEqual({ ok: true, status: 200, url: 'https://example.com/.well-known/nostr.json?name=alice' })
  })
})
