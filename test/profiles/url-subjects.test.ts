import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { describe, expect, it } from 'vitest'
import {
  ECASH_MINT_RELIABILITY_PROFILE,
  NIP05_DOMAIN_SERVICE_PROVIDER_TRUST_PROFILE,
  RELAY_SERVICE_REPUTATION_PROFILE,
  RELEASE_MERGE_SIGNOFF_QUORUMS_PROFILE,
  aggregateIdentifierContributions,
  canonicalDomainSubject,
  canonicalGitRepositorySubject,
  canonicalGithubRepositorySubject,
  canonicalNip96Subject,
  canonicalRelaySubject,
  canonicalServiceSubject,
  collectNip05DomainCompanionEvidence,
  contributeIdentifierAssertion,
  createTrustCircle,
  fetchNip05DocumentEvidence,
  probeHttpsService,
  subjectMatchesFormat,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { EventTemplate, SubjectFormat, UseCaseProfile } from '../../src/index.js'
import { hostnameSetTo, readBackError, withQueryParameter } from '../../src/profiles/url.js'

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

const HELPER_CALLS: Array<[string, () => string, string]> = [
  ['a relay with a port, a path and a query', () => canonicalRelaySubject('relay:WSS://Relay.Example.COM:7777/path/?q=1#f'), 'relay:wss://relay.example.com:7777/path/?q=1'],
  ['a relay with a trailing dot and slash', () => canonicalRelaySubject('wss://relay.example.com./'), 'relay:wss://relay.example.com'],
  ['a NIP-96 endpoint with a path, a query and a fragment', () => canonicalNip96Subject('HTTPS://Upload.Example.COM:8443/api/?q=1#f'), 'nip96:https://upload.example.com:8443/api'],
  ['a service URL', () => canonicalServiceSubject('mcp', 'wss://Tools.Example.com:8443/v1/?q#f'), 'service:mcp:wss://tools.example.com:8443/v1'],
  ['a git repository with a port, a query and a ref', () => canonicalGitRepositorySubject('https://Git.Example.COM:8443/Team/Repo.git/?q=1#f', 'v1'), 'git:https://git.example.com:8443/Team/Repo@v1'],
  ['a git repository whose path ends in a dot segment', () => canonicalGitRepositorySubject('https://git.example.com/team/repo/..git'), 'git:https://git.example.com/team/repo'],
  ['a GitHub repository', () => canonicalGithubRepositorySubject('ForgeSworn', 'Nostr-Veil', '36f74b0'), 'git:https://github.com/forgesworn/nostr-veil@36f74b0'],
  ['a domain given as a URL', () => canonicalDomainSubject('https://Example.COM:8443/path?q#f'), 'domain:example.com'],
]

const FORMAT_CALLS: Array<[SubjectFormat, string]> = [
  ['relay', 'relay:wss://relay.example.com:7777/path/?q=1'],
  ['nip96', 'nip96:https://upload.example.com:8443/api'],
  ['service', 'service:mcp:wss://tools.example.com:8443/v1'],
  ['git', 'git:https://git.example.com:8443/Team/Repo@v1'],
  ['domain', 'domain:example.com'],
]

function key(byte: string): { priv: string, pub: string } {
  const priv = byte.repeat(32)
  return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
}

const members = ['d1', 'd2', 'd3', 'd4', 'd5'].map(key)
const circle = createTrustCircle(members.map(member => member.pub))
const CREATED_AT = 1_778_000_000

/** A valid event under the profile about the subject, from three of a ring of five */
function eventAbout(subject: string, profile: UseCaseProfile): EventTemplate {
  const metrics: Record<string, number> = {}
  const bounds: Record<string, NonNullable<UseCaseProfile['metrics'][number]['contribution']>> = {}
  for (const metric of profile.metrics) {
    metrics[metric.name] = metric.contribution?.min ?? 50
    if (metric.contribution !== undefined) bounds[metric.name] = metric.contribution
  }
  const k = profile.subjectTagValue as string
  const contributions = members.slice(0, 3).map(member => contributeIdentifierAssertion(
    circle, subject, k, metrics, member.priv, circle.members.indexOf(member.pub), { proofVersion: 'v2' },
  ))
  const event = aggregateIdentifierContributions(circle, subject, k, contributions, {
    proofVersion: 'v2',
    ...(profile.aggregate === undefined ? {} : { aggregate: profile.aggregate }),
    ...(Object.keys(bounds).length === 0 ? {} : { contributionBounds: bounds }),
  })
  event.created_at = CREATED_AT
  return event
}

const PROFILE_CALLS: Array<[string, UseCaseProfile]> = [
  ['relay:wss://relay.example.com:7777/path/?q=1', RELAY_SERVICE_REPUTATION_PROFILE],
  ['nip96:https://upload.example.com:8443/api', NIP05_DOMAIN_SERVICE_PROVIDER_TRUST_PROFILE],
  ['service:mcp:wss://tools.example.com:8443/v1', ECASH_MINT_RELIABILITY_PROFILE],
  ['git:https://git.example.com:8443/Team/Repo@v1', RELEASE_MERGE_SIGNOFF_QUORUMS_PROFILE],
]

function documentFetch(fetched: string[]) {
  return async (url: string) => {
    fetched.push(String(url))
    return { ok: true, status: 200, json: async () => ({ names: { alice: 'aa'.repeat(32), 'a+b': 'aa'.repeat(32) } }) }
  }
}

describe('URL subjects are written from the parsed URL', () => {
  it.each(HELPER_CALLS)('reads %s without setting any part of it', async (_name, call, expected) => {
    const { result, set } = await withPartsWatched(call)

    expect(set).toStrictEqual([])
    expect(result).toBe(expected)
  })

  it.each(FORMAT_CALLS)('checks a %s subject without setting any part of a URL', async (format, subject) => {
    const { result, set } = await withPartsWatched(() => subjectMatchesFormat(subject, format))

    expect(set).toStrictEqual([])
    expect(result).toBe(true)
  })

  it.each(PROFILE_CALLS)('verifies an event about %s without setting any part of a URL', async (subject, profile) => {
    const event = eventAbout(subject, profile)

    const { result, set } = await withPartsWatched(() => verifyUseCaseProfile(event, profile, {
      acceptedCircleIds: [circle.circleId],
      now: CREATED_AT,
      expectedSubject: subject,
    }))

    expect(set).toStrictEqual([])
    expect((result as { errors: string[] }).errors).toStrictEqual([])
    expect((result as { valid: boolean }).valid).toBe(true)
  })

  it('collects NIP-05 evidence without setting any part of a URL', async () => {
    const fetched: string[] = []

    const { result, set } = await withPartsWatched(() => collectNip05DomainCompanionEvidence({
      subject: 'nip05:a+b@Example.COM',
      fetch: documentFetch(fetched),
      checkDnsOwner: async () => true,
      expectedPubkey: 'aa'.repeat(32),
      checkedAt: CREATED_AT,
    }))

    expect(set).toStrictEqual([])
    expect((result as Array<{ status: string }>).map(item => item.status)).toStrictEqual(['pass', 'pass', 'pass'])
    expect(fetched).toStrictEqual([
      'https://example.com/.well-known/nostr.json?name=a%2Bb',
      'https://example.com/.well-known/nostr.json?name=a%2Bb',
    ])
  })

  it('fetches a NIP-05 document and probes its host without setting any part of a URL', async () => {
    const fetched: string[] = []

    const { result, set } = await withPartsWatched(async () => [
      await fetchNip05DocumentEvidence('nip05:alice@example.com', { fetch: documentFetch(fetched) }),
      await probeHttpsService('nip05:alice@example.com', { fetch: documentFetch(fetched) }),
    ])

    expect(set).toStrictEqual([])
    expect(result).toStrictEqual([
      { names: { alice: 'aa'.repeat(32), 'a+b': 'aa'.repeat(32) } },
      { ok: true, status: 200, url: 'https://example.com/.well-known/nostr.json?name=alice' },
    ])
    expect(fetched).toStrictEqual([
      'https://example.com/.well-known/nostr.json?name=alice',
      'https://example.com/.well-known/nostr.json?name=alice',
    ])
  })
})

describe('URL subjects keep the form they are written in', () => {
  it.each([
    ['relay:WSS://Relay.Example.COM/', 'relay:wss://relay.example.com'],
    ['wss://relay.example.com:443', 'relay:wss://relay.example.com'],
    ['wss://relay.example.com:7777/path/', 'relay:wss://relay.example.com:7777/path'],
    ['wss://relay.example.com/?q=1#f', 'relay:wss://relay.example.com/?q=1'],
    ['wss://relay.example.com/path?q=1', 'relay:wss://relay.example.com/path?q=1'],
    ['wss://relay.example.com.', 'relay:wss://relay.example.com'],
    ['ws://127.0.0.1:7777', 'relay:ws://127.0.0.1:7777'],
    ['wss://[2001:DB8::1]/', 'relay:wss://[2001:db8::1]'],
    ['wss://bücher.example', 'relay:wss://xn--bcher-kva.example'],
    ['wss://user:pw@relay.example.com', 'relay:wss://user:pw@relay.example.com'],
    ['wss://relay.example.com/?', 'relay:wss://relay.example.com/?'],
    ['wss://user@relay.example.com:7777/path/?', 'relay:wss://user@relay.example.com:7777/path/?'],
  ])('writes the relay %s as %s', async (input, expected) => {
    const { result, set } = await withPartsWatched(() => canonicalRelaySubject(input))
    expect(set).toStrictEqual([])
    expect(result).toBe(expected)
  })

  it.each([
    ['nip96:HTTPS://Upload.Example.COM/', 'nip96:https://upload.example.com'],
    ['https://upload.example.com:8443/api/?q=1#f', 'nip96:https://upload.example.com:8443/api'],
    ['https://upload.example.com:443', 'nip96:https://upload.example.com'],
    ['http://upload.example.com/', 'nip96:http://upload.example.com'],
    ['https://[2001:db8::1]/', 'nip96:https://[2001:db8::1]'],
    ['https://upload.example.com./', 'nip96:https://upload.example.com'],
  ])('writes the NIP-96 endpoint %s as %s', async (input, expected) => {
    const { result, set } = await withPartsWatched(() => canonicalNip96Subject(input))
    expect(set).toStrictEqual([])
    expect(result).toBe(expected)
  })

  it.each([
    ['Moderation', 'HTTPS://Mod.Example.com/api/', 'service:moderation:https://mod.example.com/api'],
    ['mcp', 'wss://Tools.Example.com:8443/v1/?q#f', 'service:mcp:wss://tools.example.com:8443/v1'],
    ['mcp', 'https://bücher.example/', 'service:mcp:https://xn--bcher-kva.example'],
  ])('writes the %s service at %s as %s', async (serviceClass, endpoint, expected) => {
    const { result, set } = await withPartsWatched(() => canonicalServiceSubject(serviceClass, endpoint))
    expect(set).toStrictEqual([])
    expect(result).toBe(expected)
  })

  it.each([
    ['https://Git.Example.COM:8443/Team/Repo.git/?q=1#f', undefined, 'git:https://git.example.com:8443/Team/Repo'],
    ['http://192.0.2.1/team/repo', 'v1', 'git:http://192.0.2.1/team/repo@v1'],
    ['https://git.example.com./team/repo', undefined, 'git:https://git.example.com/team/repo'],
    ['https://git.example.com/team/repo/..git', undefined, 'git:https://git.example.com/team/repo'],
    ['https://git.example.com/team/%2e.git', undefined, 'git:https://git.example.com/team'],
    ['https://bücher.example/team/repo', undefined, 'git:https://xn--bcher-kva.example/team/repo'],
    ['https://192.0.2.1../team/repo', undefined, 'git:https://192.0.2.1/team/repo'],
    ['https://git.example.com/team/repo/%2E%2E.git', undefined, 'git:https://git.example.com/team'],
  ])('writes the repository %s at %s as %s', async (repository, ref, expected) => {
    const { result, set } = await withPartsWatched(() => canonicalGitRepositorySubject(repository, ref))
    expect(set).toStrictEqual([])
    expect(result).toBe(expected)
  })

  it.each([
    [() => canonicalRelaySubject('https://relay.example.com'), 'relay subject must use ws:// or wss://'],
    [() => canonicalRelaySubject('wss://relay..example.com'), 'domain must be a non-empty hostname'],
    [() => canonicalNip96Subject('https://user@upload.example.com'), 'NIP-96 endpoint must not contain username or password'],
    [() => canonicalNip96Subject('wss://upload.example.com'), 'NIP-96 endpoint must use one of: https:, http:'],
    [() => canonicalServiceSubject('mcp', 'ftp://tools.example.com'), 'service endpoint must use one of: http:, https:, ws:, wss:'],
    [() => canonicalGitRepositorySubject('https://user@git.example.com/team/repo'), 'git repository subject must include a repository path'],
    [() => canonicalGitRepositorySubject('https://git.example.com/'), 'git repository subject must include a repository path'],
  ])('refuses as before (%#)', (call, message) => {
    expect(call).toThrow(message)
  })

  it.each([
    ['nip05:alice@example.com', 'https://example.com/.well-known/nostr.json?name=alice'],
    ['nip05:a+b@Example.COM', 'https://example.com/.well-known/nostr.json?name=a%2Bb'],
    ['nip05:_@example.com', 'https://example.com/.well-known/nostr.json?name=_'],
  ])('fetches the NIP-05 document for %s from %s', async (subject, url) => {
    const fetched: string[] = []

    const { set } = await withPartsWatched(() => fetchNip05DocumentEvidence(subject, { fetch: documentFetch(fetched) }))

    expect(set).toStrictEqual([])
    expect(fetched).toStrictEqual([url])
  })

  it('fetches no NIP-05 document for a name whose domain holds a query and a fragment', async () => {
    const fetched: string[] = []

    await expect(fetchNip05DocumentEvidence('nip05:alice@example.com?name=x#f', { fetch: documentFetch(fetched) })).rejects.toThrow()

    expect(fetched).toStrictEqual([])
  })
})

describe('a URL written from its parts', () => {
  it.each([
    ['https://example.com/.well-known/nostr.json', 'alice'],
    ['https://example.com/.well-known/nostr.json?', 'alice'],
    ['https://example.com/.well-known/nostr.json?a=1', 'a+b'],
    ['https://example.com/.well-known/nostr.json?name=x', 'alice'],
    ['https://example.com/.well-known/nostr.json?name=x&a=1&name=y', 'a b'],
    ['https://example.com/.well-known/nostr.json?a=1&name=x#f', 'ä'],
    ['https://example.com/.well-known/nostr.json#f', 'a&b=c'],
  ])('gives %s the name %s as setting the parameter does', (href, value) => {
    const set = new URL(href)
    set.searchParams.set('name', value)

    expect(withQueryParameter(new URL(href), 'name', value)).toBe(set.href)
  })

  it.each([
    ['https://example.com.', 'example.com'],
    ['https://Example.COM', 'example.com'],
    ['https://192.0.2.1..', '192.0.2.1.'],
    ['https://example.1..', 'example.1.'],
    ['wss://[2001:db8::1]', '[2001:DB8::1]'],
    ['https://example.com', 'exa mple.com'],
    ['https://example.com', ''],
  ])('gives %s the host %s as setting its hostname does', (href, value) => {
    const set = new URL(href)
    set.hostname = value

    expect(hostnameSetTo(new URL(href), value)).toBe(set.hostname)
  })
})

describe('a URL read back as it is written', () => {
  it('reads back a URL the parser gives back with the same host', () => {
    expect(readBackError(new URL('https://example.com/path?q#f'))).toBeUndefined()
  })

  it('gives the parser\'s own error for a URL whose written form does not parse', () => {
    const error = readBackError({ href: 'https://[written/', hostname: 'written' } as unknown as URL)

    expect(error).toBeInstanceOf(TypeError)
    expect((error as Error).message).toBe('Invalid URL')
  })

  it('gives a TypeError for a URL whose written form reads back with another host', () => {
    const error = readBackError({ href: 'https://other.example/', hostname: 'one.example' } as unknown as URL)

    expect(error).toBeInstanceOf(TypeError)
    expect((error as Error).message).toBe('Invalid URL')
  })
})
