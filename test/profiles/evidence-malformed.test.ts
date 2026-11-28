import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { sha256 } from '@noble/hashes/sha2.js'
import {
  canonicalAddressSubject,
  canonicalNip05Subject,
  canonicalNpmPackageSubject,
  collectListLabelerCompanionEvidence,
  collectNip05DomainCompanionEvidence,
  collectPackageReleaseCompanionEvidence,
  resolveListLabelerCompanionEvidence,
  resolveNip05DomainCompanionEvidence,
  resolvePackageReleaseCompanionEvidence,
  signEvent,
} from '../../src/index.js'

// The resolvers read observations a caller fetched from a registry, a web
// server or a relay, so any of them can be malformed. A malformed one cannot
// make them throw, or change any evidence but the one that reads it.

const checkedAt = 1_778_000_000
type Options = Record<string, unknown>
type Statuses = Record<string, 'pass' | 'fail'>

const throwing = new Proxy({}, { get() { throw new Error('unreadable') } })
const junk: Array<[string, unknown]> = [
  ['null', null],
  ['a string', 'x'],
  ['a number', 5],
  ['a list', []],
  ['an empty object', {}],
  ['an object whose every field throws', throwing],
  ['an object with a toString that is not a function', { toString: 'x', valueOf: 'x' }],
]

/** A copy of `options` with the value at `path` replaced */
function withAt(options: Options, path: string[], value: unknown): Options {
  if (path.length === 1) return { ...options, [path[0]]: value }
  return { ...options, [path[0]]: withAt(options[path[0]] as Options, path.slice(1), value) }
}

function statuses(items: Array<{ id: string, status: string }>): Statuses {
  return Object.fromEntries(items.map(item => [item.id, item.status])) as Statuses
}

interface Resolver {
  name: string
  resolve: (options: Options) => Array<{ id: string, status: string }>
  passing: Options
  /** Each field, by path, the evidence that reads it, and any junk shape that is a valid value there */
  fields: Array<[string[], string, string[]?]>
}

const npmSubject = canonicalNpmPackageSubject('nostr-veil', '0.14.0')
const nip05Subject = canonicalNip05Subject('alice@example.com')
const pubkey = 'aa'.repeat(32)
const listAuthor = { priv: '44'.repeat(32), pub: bytesToHex(schnorr.getPublicKey(hexToBytes('44'.repeat(32)))) }
const listSubject = canonicalAddressSubject(30000, listAuthor.pub, 'trusted-relays')
const listEvent = signEvent({ content: '', created_at: checkedAt, kind: 30000, tags: [['d', 'trusted-relays'], ['relay', 'wss://relay.example.com']] }, listAuthor.priv)

const resolvers: Resolver[] = [
  {
    name: 'package release',
    resolve: options => resolvePackageReleaseCompanionEvidence(options as never),
    passing: {
      checkedAt,
      packageVersion: {
        dist: { integrity: 'sha512-test', tarball: 'https://registry.npmjs.org/nostr-veil/-/nostr-veil-0.14.0.tgz' },
        name: 'nostr-veil',
        provenance: { verified: true },
        version: '0.14.0',
      },
      sbom: { format: 'spdx', packageName: 'nostr-veil', version: '0.14.0' },
      subject: npmSubject,
      vulnerabilityReport: { critical: 0, high: 0, subject: npmSubject },
    },
    fields: [
      [['packageVersion', 'provenance'], 'npm-provenance'],
      [['packageVersion', 'dist'], 'npm-provenance'],
      [['sbom'], 'sbom'],
      [['sbom', 'packageName'], 'sbom'],
      [['vulnerabilityReport'], 'vulnerability-feed'],
      [['vulnerabilityReport', 'subject'], 'vulnerability-feed'],
      [['vulnerabilityReport', 'critical'], 'vulnerability-feed'],
      [['vulnerabilityReport', 'high'], 'vulnerability-feed'],
      [['vulnerabilityReport', 'ok'], 'vulnerability-feed'],
      // An empty list is the report of no vulnerabilities
      [['vulnerabilityReport', 'vulnerabilities'], 'vulnerability-feed', ['a list']],
    ],
  },
  {
    name: 'NIP-05 and domain',
    resolve: options => resolveNip05DomainCompanionEvidence(options as never),
    passing: {
      checkedAt,
      dnsOwnerCheck: { domain: 'example.com', matched: true },
      expectedPubkey: pubkey,
      httpsProbe: { ok: true, status: 200, url: 'https://example.com/.well-known/nostr.json?name=alice' },
      nip05Document: { names: { alice: pubkey } },
      subject: nip05Subject,
    },
    fields: [
      [['nip05Document'], 'nip05-resolution'],
      [['nip05Document', 'names'], 'nip05-resolution'],
      [['nip05Document', 'names', 'alice'], 'nip05-resolution'],
      [['expectedPubkey'], 'nip05-resolution'],
      [['httpsProbe'], 'https-probe'],
      [['httpsProbe', 'ok'], 'https-probe'],
      [['httpsProbe', 'status'], 'https-probe'],
      [['httpsProbe', 'url'], 'https-probe'],
      [['dnsOwnerCheck'], 'dns-owner-check'],
      [['dnsOwnerCheck', 'domain'], 'dns-owner-check'],
      [['dnsOwnerCheck', 'matched'], 'dns-owner-check'],
    ],
  },
  {
    name: 'list labeler',
    resolve: options => resolveListLabelerCompanionEvidence(options as never),
    passing: {
      checkedAt,
      correctionChannel: { reachable: true, url: 'https://example.com/corrections' },
      listEvent,
      sampleReview: { reviewedItems: 2, requiredItems: 1 },
      subject: listSubject,
    },
    fields: [
      [['listEvent'], 'list-revision-fetch'],
      [['listEvent', 'tags'], 'list-revision-fetch'],
      [['listEvent', 'kind'], 'list-revision-fetch'],
      [['listEvent', 'pubkey'], 'list-revision-fetch'],
      [['listEvent', 'sig'], 'list-revision-fetch'],
      [['sampleReview'], 'sample-review'],
      // A number is a valid count of reviewed items
      [['sampleReview', 'reviewedItems'], 'sample-review', ['a number']],
      [['sampleReview', 'requiredItems'], 'sample-review'],
      [['correctionChannel'], 'correction-channel'],
      [['correctionChannel', 'reachable'], 'correction-channel'],
      [['correctionChannel', 'url'], 'correction-channel'],
    ],
  },
]

describe.each(resolvers)('the $name resolver', ({ resolve, passing, fields }) => {
  const baseline = statuses(resolve(passing))

  it('passes every item on the observations as fetched', () => {
    expect(Object.values(baseline).every(status => status === 'pass')).toBe(true)
  })

  const cases = fields.flatMap(([path, reads, valid = []]) => junk
    .filter(([shape]) => !valid.includes(shape))
    .map(([shape, value]) => [path.join('.'), shape, path, reads, value] as const))
  it.each(cases)('fails only %s\'s evidence when it is %s', (_where, _shape, path, reads, value) => {
    let result: Statuses = {}
    expect(() => { result = statuses(resolve(withAt(passing, [...path], value))) }).not.toThrow()

    expect(result[reads]).toBe('fail')
    for (const [id, status] of Object.entries(baseline)) {
      if (id !== reads) expect(result[id], id).toBe(status)
    }
  })
})

describe('values that are malformed but would read as good evidence', () => {
  const nip05 = resolvers[1].passing
  const pkg = resolvers[0].passing
  const list = resolvers[2].passing
  const status = (items: Array<{ id: string, status: string }>, id: string) => items.find(item => item.id === id)?.status

  it.each([['the string "false"', 'false'], ['the string "yes"', 'yes'], ['1', 1]])(
    'does not take a correction channel as reachable when reachable is %s', (_name, reachable) => {
      expect(status(resolveListLabelerCompanionEvidence(withAt(list, ['correctionChannel', 'reachable'], reachable) as never), 'correction-channel')).toBe('fail')
    },
  )

  it.each([['ok', 'false'], ['critical', 'x'], ['high', {}], ['vulnerabilities', { length: 'x' }], ['vulnerabilities', 'none']])(
    'does not take a vulnerability report as clean when %s is %j', (field, value) => {
      expect(status(resolvePackageReleaseCompanionEvidence(withAt(pkg, ['vulnerabilityReport', field], value) as never), 'vulnerability-feed')).toBe('fail')
    },
  )

  it('does not take a URL given as a list as the URL', () => {
    const probe = withAt(nip05, ['httpsProbe', 'url'], ['https://example.com/.well-known/nostr.json?name=alice'])
    const channel = withAt(list, ['correctionChannel', 'url'], ['https://example.com/corrections'])

    expect(status(resolveNip05DomainCompanionEvidence(probe as never), 'https-probe')).toBe('fail')
    expect(status(resolveListLabelerCompanionEvidence(channel as never), 'correction-channel')).toBe('fail')
  })

  it('does not take an HTTPS probe status of the string "200" as a success', () => {
    expect(status(resolveNip05DomainCompanionEvidence(withAt(nip05, ['httpsProbe', 'status'], '200') as never), 'https-probe')).toBe('fail')
  })

  it('does not take a NIP-05 entry that only converts to the key as the key', () => {
    const lookalike = { toString: () => pubkey }
    const options = withAt(withAt(nip05, ['nip05Document', 'names', 'alice'], lookalike), ['expectedPubkey'], undefined)

    expect(status(resolveNip05DomainCompanionEvidence(options as never), 'nip05-resolution')).toBe('fail')
  })
})

// A collector fetches what it is not given and uses what it is given as
// given. An object with a then method of its own is not a promise here: it
// is never called, so each thenable below resolves to a value that would
// pass, and the evidence must still fail.
const thenableOf = (value: unknown) => ({ then: (resolve: (value: unknown) => void) => resolve(value) })
const givenShapes = (passing: unknown): Array<[string, unknown]> => [...junk, ['a thenable of a passing value', thenableOf(passing)]]
const noFetch = (() => { throw new Error('the collector fetched what it was given') }) as never

describe('the list labeler collector', () => {
  const passing = resolvers[2].passing
  it.each(givenShapes(listEvent))('fails only the list evidence for a list event that is %s', async (_shape, value) => {
    const evidence = statuses(await collectListLabelerCompanionEvidence({ ...passing, fetch: noFetch, listEvent: value } as never))

    expect(evidence).toEqual({ 'list-revision-fetch': 'fail', 'sample-review': 'pass', 'correction-channel': 'pass' })
  })

  it.each(givenShapes(passing.correctionChannel).filter(([shape]) => shape !== 'a string'))('fails only the correction evidence for a channel that is %s', async (_shape, value) => {
    const evidence = statuses(await collectListLabelerCompanionEvidence({ ...passing, correctionChannel: value, fetch: noFetch } as never))

    expect(evidence).toEqual({ 'list-revision-fetch': 'pass', 'sample-review': 'pass', 'correction-channel': 'fail' })
  })

  it('awaits a native promise of a list event, as before', async () => {
    const evidence = statuses(await collectListLabelerCompanionEvidence({ ...passing, fetch: noFetch, listEvent: Promise.resolve(listEvent) } as never))

    expect(evidence['list-revision-fetch']).toBe('pass')
  })
})

describe('the NIP-05 and domain collector', () => {
  const passing = resolvers[1].passing
  const { dnsOwnerCheck: _unused, ...withoutDns } = passing

  it.each([['nip05Document', 'nip05-resolution'], ['httpsProbe', 'https-probe'], ['dnsOwnerCheck', 'dns-owner-check']] as const)(
    'fails only the evidence a given %s is for, whatever it is', async (field, reads) => {
      for (const [shape, value] of givenShapes(passing[field])) {
        const evidence = statuses(await collectNip05DomainCompanionEvidence({ ...passing, fetch: noFetch, [field]: value } as never))
        const expected = { 'nip05-resolution': 'pass', 'https-probe': 'pass', 'dns-owner-check': 'pass', [reads]: 'fail' }

        expect(evidence, shape).toEqual(expected)
      }
    },
  )

  // A caller can leave out an await; a native promise is still read as 0.41.1 read it
  it('awaits a native promise given in place of an observation, as before', async () => {
    const evidence = statuses(await collectNip05DomainCompanionEvidence({ ...passing, fetch: noFetch, nip05Document: Promise.resolve(passing.nip05Document) } as never))

    expect(evidence).toEqual({ 'nip05-resolution': 'pass', 'https-probe': 'pass', 'dns-owner-check': 'pass' })
  })

  it('fails only the evidence a rejected native promise was for, without rejecting', async () => {
    const evidence = statuses(await collectNip05DomainCompanionEvidence({ ...passing, fetch: noFetch, nip05Document: Promise.reject(new Error('no network')) } as never))

    expect(evidence).toEqual({ 'nip05-resolution': 'fail', 'https-probe': 'pass', 'dns-owner-check': 'pass' })
  })

  it('fails the DNS evidence, without rejecting, when the owner check throws as it is called', async () => {
    const evidence = statuses(await collectNip05DomainCompanionEvidence({
      ...withoutDns,
      checkDnsOwner: () => { throw new Error('resolver down') },
      fetch: noFetch,
    } as never))

    expect(evidence).toEqual({ 'nip05-resolution': 'pass', 'https-probe': 'pass', 'dns-owner-check': 'fail' })
  })

  it('calls the owner check on the options it came with', async () => {
    const options = {
      ...withoutDns,
      fetch: noFetch,
      owner: 'example.com',
      checkDnsOwner(this: { owner: string }, domain: string) { return domain === this.owner },
    }

    expect(statuses(await collectNip05DomainCompanionEvidence(options as never))['dns-owner-check']).toBe('pass')
  })
})

describe('the package release collector', () => {
  const passing = resolvers[0].passing
  const registry = (async (url: string | URL) => {
    if (String(url) !== 'https://registry.npmjs.org/nostr-veil') throw new Error(`unexpected fetch ${String(url)}`)
    const body = { versions: { '0.14.0': passing.packageVersion } }
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body), arrayBuffer: async () => new ArrayBuffer(0) }
  }) as never
  const options = { checkedAt, fetch: registry, sbom: passing.sbom, subject: npmSubject, vulnerabilityReport: passing.vulnerabilityReport }

  it('passes the provenance a verifyProvenance confirms, as before', async () => {
    expect(statuses(await collectPackageReleaseCompanionEvidence({ ...options, verifyProvenance: () => true } as never)))
      .toEqual({ 'npm-provenance': 'pass', sbom: 'pass', 'vulnerability-feed': 'pass' })
  })

  it.each<[string, unknown]>([
    ['throws', () => { throw new Error('attestation failed') }],
    ['rejects', async () => { throw new Error('attestation failed') }],
    ['is not a function', 5],
  ])('fails only the provenance evidence, without rejecting, when verifyProvenance %s', async (_name, verifyProvenance) => {
    expect(statuses(await collectPackageReleaseCompanionEvidence({ ...options, verifyProvenance } as never)))
      .toEqual({ 'npm-provenance': 'fail', sbom: 'pass', 'vulnerability-feed': 'pass' })
  })
})

describe('the OSV answer the package collector reads', () => {
  const passing = resolvers[0].passing
  const routes = (osvBody: unknown) => (async (url: string | URL) => {
    const body = String(url) === 'https://registry.npmjs.org/nostr-veil'
      ? { versions: { '0.14.0': passing.packageVersion } }
      : String(url) === 'https://api.osv.dev/v1/query' ? osvBody : undefined
    if (body === undefined) throw new Error(`unexpected fetch ${String(url)}`)
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body), arrayBuffer: async () => new ArrayBuffer(0) }
  }) as never
  const collect = (osvBody: unknown) => collectPackageReleaseCompanionEvidence({
    checkedAt, fetch: routes(osvBody), osv: true, sbom: passing.sbom, subject: npmSubject, verifyProvenance: () => true,
  } as never)

  it.each<[string, unknown]>([['an empty answer', {}], ['no findings', { vulns: [] }]])('passes %s, as before', async (_name, body) => {
    expect(statuses(await collect(body))['vulnerability-feed']).toBe('pass')
  })

  it.each<[string, unknown]>([
    ['null', null],
    ['a list', []],
    ['a string', 'rate limited'],
    ['findings that are not a list', { vulns: { 'GHSA-1': { severity: [{ score: 'CRITICAL' }] } } }],
    ['findings that are a string', { vulns: 'none' }],
  ])('does not read a body that is %s as a clean report', async (_name, body) => {
    expect(statuses(await collect(body))).toEqual({ 'npm-provenance': 'pass', sbom: 'pass', 'vulnerability-feed': 'fail' })
  })
})

describe('what is read as a promise', () => {
  const passing = resolvers[1].passing
  const run = (nip05Document: unknown) => collectNip05DomainCompanionEvidence({ ...passing, fetch: noFetch, nip05Document } as never)

  it('never calls the then of an object that only looks like a promise', async () => {
    let called = 0
    const lookalike = Object.create(Promise.prototype, { then: { value: (resolve: (value: unknown) => void) => { called++; resolve(passing.nip05Document) } } })
    const proxied = new Proxy({}, {
      getPrototypeOf: () => Promise.prototype,
      get: (_target, key) => (key === 'then' ? (resolve: (value: unknown) => void) => { called++; resolve(passing.nip05Document) } : undefined),
    })

    expect(statuses(await run(lookalike))['nip05-resolution']).toBe('fail')
    expect(statuses(await run(proxied))['nip05-resolution']).toBe('fail')
    expect(called).toBe(0)
  })

  it('awaits a real promise through the built-in then, never one of its own', async () => {
    let called = 0
    const real = Promise.resolve(passing.nip05Document) as Promise<unknown> & { then: unknown }
    Object.defineProperty(real, 'then', { value: () => { called++ } })
    // With a constructor of its own, await would read the then it holds
    Object.defineProperty(real, 'constructor', { value: Object })

    expect(statuses(await run(real))['nip05-resolution']).toBe('pass')
    expect(called).toBe(0)
  })

  it('awaits a promise subclass and a promise from another realm, as 0.41.1 did', async () => {
    class Deferred<T> extends Promise<T> {}
    const { runInNewContext } = await import('node:vm')
    const foreign = runInNewContext('Promise.resolve(value)', { value: passing.nip05Document })

    expect(statuses(await run(Deferred.resolve(passing.nip05Document)))['nip05-resolution']).toBe('pass')
    expect(statuses(await run(foreign))['nip05-resolution']).toBe('pass')
  })

  it('awaits the promises the package collector is given, and fails only what a rejected one was for', async () => {
    const pkg = resolvers[0].passing
    const registry = (async () => {
      const body = { versions: { '0.14.0': pkg.packageVersion } }
      return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body), arrayBuffer: async () => new ArrayBuffer(0) }
    }) as never
    const options = { checkedAt, fetch: registry, subject: npmSubject, verifyProvenance: () => true }

    expect(statuses(await collectPackageReleaseCompanionEvidence({ ...options, sbom: Promise.resolve(pkg.sbom), vulnerabilityReport: Promise.resolve(pkg.vulnerabilityReport) } as never)))
      .toEqual({ 'npm-provenance': 'pass', sbom: 'pass', 'vulnerability-feed': 'pass' })
    expect(statuses(await collectPackageReleaseCompanionEvidence({ ...options, sbom: Promise.reject(new Error('sbom fetch failed')), vulnerabilityReport: pkg.vulnerabilityReport } as never)))
      .toEqual({ 'npm-provenance': 'pass', sbom: 'fail', 'vulnerability-feed': 'pass' })
  })

  it('handles a rejected promise it was given even where the subject is not valid', async () => {
    const unhandled: unknown[] = []
    const record = (reason: unknown) => unhandled.push(reason)
    process.on('unhandledRejection', record)
    try {
      await collectNip05DomainCompanionEvidence({ checkedAt, fetch: noFetch, nip05Document: Promise.reject(new Error('no network')), subject: 'not a subject' } as never)
      await collectListLabelerCompanionEvidence({ checkedAt, fetch: noFetch, listEvent: Promise.reject(new Error('no relay')), subject: 'not a subject' } as never)
      await collectPackageReleaseCompanionEvidence({ checkedAt, fetch: noFetch, sbom: Promise.reject(new Error('no sbom')), subject: 'not a subject' } as never)
      await new Promise(resolve => setTimeout(resolve, 50))
    } finally {
      process.off('unhandledRejection', record)
    }

    expect(unhandled).toEqual([])
  })
})

describe('what the package collector fetches in place of what it was given', () => {
  const tarball = new TextEncoder().encode('nostr-veil-0.14.0.tgz bytes')
  const tarballUrl = 'https://registry.npmjs.org/nostr-veil/-/nostr-veil-0.14.0.tgz'
  const sbomUrl = 'https://sbom.example.com/nostr-veil-0.14.0.spdx.json'
  const osvUrl = 'https://api.osv.dev/v1/query'

  /** Serves a passing registry entry, SBOM, OSV answer and tarball, and records what was fetched */
  function recordingFetch() {
    const fetched: string[] = []
    const bodies: Record<string, unknown> = {
      'https://registry.npmjs.org/nostr-veil': { versions: { '0.14.0': { name: 'nostr-veil', version: '0.14.0', dist: { integrity: 'sha512-fixture', tarball: tarballUrl } } } },
      [sbomUrl]: { spdxVersion: 'SPDX-2.3', name: 'nostr-veil', versionInfo: '0.14.0' },
      [osvUrl]: { vulns: [] },
    }
    const fetch = (async (url: string | URL) => {
      fetched.push(String(url))
      if (String(url) === tarballUrl) return { ok: true, status: 200, arrayBuffer: async () => tarball.slice().buffer, json: async () => undefined, text: async () => '' }
      const body = bodies[String(url)]
      if (body === undefined) throw new Error(`unexpected fetch ${String(url)}`)
      return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body), arrayBuffer: async () => new ArrayBuffer(0) }
    }) as never
    return { fetch, fetched }
  }

  const base = { checkedAt, verifyProvenance: () => true }
  const nothing: Array<[string, () => Promise<unknown>]> = [
    ['rejects', () => Promise.reject(new Error('fetch failed'))],
    ['resolves to nothing', () => Promise.resolve(undefined)],
  ]

  it('fetches each one it was not given, as before', async () => {
    const one = recordingFetch()
    expect(statuses(await collectPackageReleaseCompanionEvidence({ ...base, fetch: one.fetch, osv: true, sbomUrl, subject: npmSubject } as never)))
      .toEqual({ 'npm-provenance': 'pass', sbom: 'pass', 'vulnerability-feed': 'pass' })
    expect(one.fetched).toEqual(expect.arrayContaining([sbomUrl, osvUrl]))

    const two = recordingFetch()
    const subject = `package-digest:${npmSubject}:sha256:${bytesToHex(sha256(tarball))}`
    expect(statuses(await collectPackageReleaseCompanionEvidence({ ...base, fetch: two.fetch, fetchArtefactDigest: true, subject } as never))['npm-provenance'])
      .toBe('pass')
    expect(two.fetched).toContain(tarballUrl)
  })

  it.each(nothing)('never fetches an SBOM in place of a given one that %s', async (_name, make) => {
    const { fetch, fetched } = recordingFetch()
    const evidence = await collectPackageReleaseCompanionEvidence({ ...base, fetch, osv: true, sbom: make(), sbomUrl, subject: npmSubject } as never)

    expect(statuses(evidence)).toEqual({ 'npm-provenance': 'pass', sbom: 'fail', 'vulnerability-feed': 'pass' })
    expect(fetched).not.toContain(sbomUrl)
  })

  it.each(nothing)('never asks OSV in place of a given report that %s', async (_name, make) => {
    const { fetch, fetched } = recordingFetch()
    const evidence = await collectPackageReleaseCompanionEvidence({ ...base, fetch, osv: true, sbomUrl, subject: npmSubject, vulnerabilityReport: make() } as never)

    expect(statuses(evidence)).toEqual({ 'npm-provenance': 'pass', sbom: 'pass', 'vulnerability-feed': 'fail' })
    expect(fetched).not.toContain(osvUrl)
  })

  it.each(nothing)('never fetches the tarball in place of a given digest that %s', async (_name, make) => {
    const { fetch, fetched } = recordingFetch()
    const subject = `package-digest:${npmSubject}:sha256:${bytesToHex(sha256(tarball))}`
    const evidence = await collectPackageReleaseCompanionEvidence({ ...base, artefactDigest: make(), fetch, fetchArtefactDigest: true, osv: true, sbomUrl, subject } as never)

    expect(statuses(evidence)['npm-provenance']).toBe('fail')
    expect(fetched).not.toContain(tarballUrl)
  })
})
