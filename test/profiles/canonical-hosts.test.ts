import { describe, expect, it } from 'vitest'
import {
  canonicalDomainSubject,
  collectNip05DomainCompanionEvidence,
  canonicalGitRepositorySubject,
  canonicalLnurlpSubject,
  canonicalNip05Subject,
  canonicalNip96Subject,
  canonicalRelaySubject,
  canonicalServiceSubject,
  canonicalVendorSubject,
  subjectMatchesFormat,
} from '../../src/index.js'
import type { SubjectFormat } from '../../src/index.js'

const LABEL_63 = 'a'.repeat(63)
const NAME_253 = `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(57)}.com`
const NAME_254 = `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(58)}.com`

/** A helper given a host, the format of the subjects it writes, and the host a subject holds */
interface HostHelper {
  name: string
  format: SubjectFormat
  build: (host: string) => string
  host: (subject: string) => string
}

const BARE_HOST_HELPERS: HostHelper[] = [
  { name: 'domain', format: 'domain', build: host => canonicalDomainSubject(host), host: subject => subject.slice('domain:'.length) },
  { name: 'NIP-05', format: 'nip05', build: host => canonicalNip05Subject(`alice@${host}`), host: subject => subject.slice('nip05:alice@'.length) },
  { name: 'LNURLp', format: 'lnurlp', build: host => canonicalLnurlpSubject(`alice@${host}`), host: subject => subject.slice('lnurlp:alice@'.length) },
  { name: 'vendor', format: 'vendor', build: host => canonicalVendorSubject(host, 'alice'), host: subject => subject.slice('vendor:'.length, -':alice'.length) },
  { name: 'service', format: 'service', build: host => canonicalServiceSubject('blossom', host), host: subject => subject.slice('service:blossom:'.length) },
]

const URL_HELPERS: HostHelper[] = [
  { name: 'domain from a URL', format: 'domain', build: host => canonicalDomainSubject(`https://${host}/`), host: subject => subject.slice('domain:'.length) },
  { name: 'NIP-96', format: 'nip96', build: host => canonicalNip96Subject(`https://${host}/`), host: subject => subject.slice('nip96:https://'.length) },
  { name: 'service URL', format: 'service', build: host => canonicalServiceSubject('blossom', `https://${host}/`), host: subject => subject.slice('service:blossom:https://'.length) },
  { name: 'relay', format: 'relay', build: host => canonicalRelaySubject(`wss://${host}/`), host: subject => subject.slice('relay:wss://'.length) },
  { name: 'git', format: 'git', build: host => canonicalGitRepositorySubject(`https://${host}/team/repo`), host: subject => subject.slice('git:https://'.length, -'/team/repo'.length) },
]

// A host as given, and the host every helper writes for it
const HOSTS: Array<[string, string]> = [
  ['example.com', 'example.com'],
  ['Example.COM', 'example.com'],
  ['example.com.', 'example.com'],
  ['www.example.com', 'www.example.com'],
  ['exa_mple.com', 'exa_mple.com'],
  ['localhost', 'localhost'],
  [`${LABEL_63}.com`, `${LABEL_63}.com`],
  [NAME_253, NAME_253],
  ['bücher.example', 'xn--bcher-kva.example'],
  ['BÜCHER.example', 'xn--bcher-kva.example'],
  ['bücher.example', 'xn--bcher-kva.example'],
  ['XN--BCHER-KVA.EXAMPLE', 'xn--bcher-kva.example'],
  ['ｅxample.com', 'example.com'],
  ['exаmple.com', 'xn--exmple-4nf.com'],
  ['faß.de', 'xn--fa-hia.de'],
  ['192.0.2.1', '192.0.2.1'],
  ['3221225985', '192.0.2.1'],
  ['0x7f.1', '127.0.0.1'],
  ['[2001:db8::1]', '[2001:db8::1]'],
  ['[2001:DB8:0::0001]', '[2001:db8::1]'],
  // A label may begin or end with a hyphen, as the URL parser writes it
  ['-example.com', '-example.com'],
  ['example-.com', 'example-.com'],
  ['foo-.tumblr.com', 'foo-.tumblr.com'],
  ['-u.example', '-u.example'],
  ['-\u00fc.example', 'xn----eha.example'],
  ['\u00fc-.example', 'xn----dha.example'],
]

// A bare host may end in one trailing dot, after an IPv6 address too
const BARE_HOSTS: Array<[string, string]> = [
  ['[2001:db8::1].', '[2001:db8::1]'],
  ['192.0.2.1.', '192.0.2.1'],
]

// Hosts no helper takes: not a host name, or an xn-- label that is not the
// form the URL parser writes for the name it stands for
const NOT_HOSTS = [
  '.example.com',
  'ex!ample.com',
  '*.example.com',
  `${'a'.repeat(64)}.com`,
  NAME_254,
  'example.123',
  'example.1..',
  'xn--a.example',
  'xn--bucher-xyd.example',
  'xn--bcher-2pa.example',
]

// A bare host gives a host and nothing else
const NOT_BARE_HOSTS = [
  'example.com:443',
  'example.com:',
  'example.com/path',
  'example.com?q=1',
  'example.com#f',
  'example.com\\path',
  'user@example.com',
  'ex%61mple.com',
  '2001:db8::1',
  'example.com..',
]

describe('subject hosts are read by one rule', () => {
  for (const helper of [...BARE_HOST_HELPERS, ...URL_HELPERS]) {
    it.each(HOSTS)(`the ${helper.name} helper writes %s as %s`, (given, expected) => {
      const subject = helper.build(given)

      expect(helper.host(subject)).toBe(expected)
      expect(subjectMatchesFormat(subject, helper.format)).toBe(true)
    })

    it.each(NOT_HOSTS)(`the ${helper.name} helper refuses %s`, given => {
      expect(() => helper.build(given)).toThrow()
    })
  }

  for (const helper of BARE_HOST_HELPERS) {
    it.each(BARE_HOSTS)(`the ${helper.name} helper writes the bare host %s as %s`, (given, expected) => {
      const subject = helper.build(given)

      expect(helper.host(subject)).toBe(expected)
      expect(subjectMatchesFormat(subject, helper.format)).toBe(true)
    })

    // A bare service endpoint may give a port
    const refused = helper.name === 'service' ? NOT_BARE_HOSTS.filter(given => given !== 'example.com:443') : NOT_BARE_HOSTS
    it.each(refused)(`the ${helper.name} helper refuses %s as a bare host`, given => {
      expect(() => helper.build(given)).toThrow()
    })
  }

  it('gives a domain from a bare host with one trailing slash', () => {
    expect(canonicalDomainSubject('example.com/')).toBe('domain:example.com')
    expect(canonicalDomainSubject('Example.COM./')).toBe('domain:example.com')
  })

  it('refuses a domain given as something other than a host or a URL', () => {
    expect(() => canonicalDomainSubject('mailto:alice@example.com')).toThrow('domain must be a hostname or URL')
    expect(() => canonicalDomainSubject('domain:domain:example.com')).toThrow('domain must be a hostname or URL')
  })
})

describe('a bare service endpoint gives a host and a port', () => {
  it.each([
    ['example.com:8080', 'service:blossom:example.com:8080'],
    ['Example.COM:0443/', 'service:blossom:example.com:443'],
    ['[::1]:3000', 'service:blossom:[::1]:3000'],
    ['[2001:DB8::1]:08080', 'service:blossom:[2001:db8::1]:8080'],
    ['[::1].:3000', 'service:blossom:[::1]:3000'],
  ])('writes %s as %s', (endpoint, expected) => {
    expect(canonicalServiceSubject('blossom', endpoint)).toBe(expected)
    expect(subjectMatchesFormat(expected, 'service')).toBe(true)
  })

  it.each(['example.com:0', 'example.com:65536', 'example.com:', 'example.com:80:80', 'example.com:+80'])('refuses %s', endpoint => {
    expect(() => canonicalServiceSubject('blossom', endpoint)).toThrow('service endpoint must be a hostname or URL')
  })
})

describe('a URL path is written without trailing slashes', () => {
  it.each([
    [() => canonicalNip96Subject('https://upload.example.com//'), 'nip96:https://upload.example.com'],
    [() => canonicalNip96Subject('https://upload.example.com/path//'), 'nip96:https://upload.example.com/path'],
    [() => canonicalServiceSubject('mcp', 'https://tools.example.com/v1//'), 'service:mcp:https://tools.example.com/v1'],
    [() => canonicalRelaySubject('wss://relay.example.com//'), 'relay:wss://relay.example.com'],
    [() => canonicalRelaySubject('wss://relay.example.com/path//'), 'relay:wss://relay.example.com/path'],
    [() => canonicalRelaySubject('wss://relay.example.com/path//?q=1'), 'relay:wss://relay.example.com/path//?q=1'],
  ])('writes the subject %# as %s', (call, expected) => {
    expect(call()).toBe(expected)
  })
})

describe('a repository path is written without trailing slashes', () => {
  it.each([
    ['https://git.example.com/team/repo//..git', 'git:https://git.example.com/team/repo'],
    ['https://git.example.com/team/repo/.git//', 'git:https://git.example.com/team/repo'],
  ])('writes %s as %s', (repository, expected) => {
    expect(canonicalGitRepositorySubject(repository)).toBe(expected)
    expect(subjectMatchesFormat(expected, 'git')).toBe(true)
  })

  it.each(['https://git.example.com//.git', 'https://git.example.com/..git'])('refuses %s, which leaves no path', repository => {
    expect(() => canonicalGitRepositorySubject(repository, 'v1')).toThrow('git repository subject must include a repository path')
  })

  it.each(['https://git.example.com/team/repo.git/.git', 'https://git.example.com/team/repo.git.git'])('refuses %s, which ends in .git twice', repository => {
    expect(() => canonicalGitRepositorySubject(repository)).toThrow('git repository subject must not end in .git twice')
  })
})

describe('a long host or path is read in time', () => {
  const BUDGET_MS = 1_000
  function within<T>(run: () => T): T {
    const started = performance.now()
    const value = run()
    expect(performance.now() - started).toBeLessThan(BUDGET_MS)
    return value
  }
  const NAMES = Array.from({ length: 100_000 }, (_, index) => String.fromCodePoint(0x4e00 + (index % 20_000))).join('')

  it.each([
    ['.git', `https://git.example.com/team${'.git'.repeat(50_000)}`],
    ['/.git', `https://git.example.com/team${'/.git'.repeat(50_000)}`],
  ])('refuses a path that ends in a long run of %s in time', (_run, repository) => {
    expect(within(() => {
      try {
        return canonicalGitRepositorySubject(repository)
      } catch {
        return 'refused'
      }
    })).toBe('refused')
    expect(within(() => subjectMatchesFormat(`git:${repository}`, 'git'))).toBe(false)
  })

  it('refuses a host of a hundred thousand characters in another script in time', () => {
    for (const helper of BARE_HOST_HELPERS) {
      expect(within(() => {
        try {
          return helper.build(NAMES)
        } catch {
          return 'refused'
        }
      })).toBe('refused')
      expect(within(() => subjectMatchesFormat(`domain:${NAMES}`, 'domain'))).toBe(false)
    }
  })
})

describe('a marketplace given as an IPv6 address', () => {
  it.each([
    ['[2001:DB8::1]', 'alice', 'vendor:[2001:db8::1]:alice'],
    ['[::1]', 'a:b', 'vendor:[::1]:a:b'],
  ])('writes %s and the id %s as %s, which reads back', (marketplace, id, expected) => {
    expect(canonicalVendorSubject(marketplace, id)).toBe(expected)
    expect(subjectMatchesFormat(expected, 'vendor')).toBe(true)
  })
})

describe('a subject is read only in the form its helper writes', () => {
  it.each([
    ['domain:xn--bcher-kva.example', 'domain'],
    ['domain:192.0.2.1', 'domain'],
    ['domain:[2001:db8::1]', 'domain'],
    ['domain:exa_mple.com', 'domain'],
    ['nip05:alice@xn--bcher-kva.example', 'nip05'],
    ['vendor:[2001:db8::1]:alice', 'vendor'],
    ['service:blossom:example.com:443', 'service'],
    ['relay:wss://relay.example.com/?', 'relay'],
    ['git:https://xn--bcher-kva.example/team/repo', 'git'],
    ['domain:-example.com', 'domain'],
    ['relay:wss://foo-.example.com', 'relay'],
    ['nip96:https://foo-.example.com', 'nip96'],
    ['git:https://foo-.example.com/team/repo', 'git'],
    ['nip05:alice@foo-.tumblr.com', 'nip05'],
  ] as Array<[string, SubjectFormat]>)('reads %s as a %s subject', (subject, format) => {
    expect(subjectMatchesFormat(subject, format)).toBe(true)
  })

  it.each([
    ['domain:bücher.example', 'domain'],
    ['domain:example.com:443', 'domain'],
    ['domain:example.com/', 'domain'],
    ['domain:3221225985', 'domain'],
    ['domain:2001:db8::1', 'domain'],
    ['domain:xn--bucher-xyd.example', 'domain'],
    ['nip05:alice@bücher.example', 'nip05'],
    ['nip05:alice@example.com:443', 'nip05'],
    ['lnurlp:alice@example.com/', 'lnurlp'],
    ['vendor:bücher.example:alice', 'vendor'],
    ['service:blossom:example.com:0443', 'service'],
    ['service:blossom:user@example.com', 'service'],
    ['nip96:https://ex!ample.com', 'nip96'],
    ['git:https://ex!ample.com/team/repo', 'git'],
  ] as Array<[string, SubjectFormat]>)('does not read %s as a %s subject', (subject, format) => {
    expect(subjectMatchesFormat(subject, format)).toBe(false)
  })

  it('reads every subject a helper writes as a subject of its format', () => {
    const given = [
      ...HOSTS.map(([host]) => host), ...NOT_HOSTS, ...NOT_BARE_HOSTS,
      'Example.COM./', 'example.com..', '192.0.2.1.', '[::1]', 'xn--xn---zra.example', 'üxn--.example',
    ]
    for (const helper of [...BARE_HOST_HELPERS, ...URL_HELPERS]) {
      for (const host of given) {
        let subject: string
        try {
          subject = helper.build(host)
        } catch {
          continue
        }
        expect(subjectMatchesFormat(subject, helper.format), `${helper.name} ${host} gave ${subject}`).toBe(true)
      }
    }
  })
})

describe('a host label with a hyphen at either end', () => {
  it('passes the NIP-05 evidence for a name on such a host', async () => {
    const fetch = async () => ({ ok: true, status: 200, json: async () => ({ names: { alice: 'aa'.repeat(32) } }) })

    const evidence = await collectNip05DomainCompanionEvidence({
      subject: 'nip05:alice@foo-.tumblr.com',
      fetch,
      checkDnsOwner: async () => true,
      expectedPubkey: 'aa'.repeat(32),
      checkedAt: 1,
    })

    expect(evidence.map(item => item.status)).toStrictEqual(['pass', 'pass', 'pass'])
  })
})

describe('a capital sharp S', () => {
  // Some URL parsers write U+1E9E as ss, a name of its own, and others as a
  // sharp s: where the parser writes ss, a host that holds one is refused
  const writesSs = new URL('https://\u1e9e.example').hostname === 'ss.example'

  it.each([
    ['domain', () => canonicalDomainSubject('STRA\u1e9eE.de'), 'domain:xn--strae-oqa.de'],
    ['domain from a URL', () => canonicalDomainSubject('https://STRA\u1e9eE.de/'), 'domain:xn--strae-oqa.de'],
    ['NIP-05', () => canonicalNip05Subject('alice@STRA\u1e9eE.de'), 'nip05:alice@xn--strae-oqa.de'],
    ['LNURLp', () => canonicalLnurlpSubject('alice@STRA\u1e9eE.de'), 'lnurlp:alice@xn--strae-oqa.de'],
    ['vendor', () => canonicalVendorSubject('STRA\u1e9eE.de', 'alice'), 'vendor:xn--strae-oqa.de:alice'],
    ['service', () => canonicalServiceSubject('blossom', 'STRA\u1e9eE.de:8080'), 'service:blossom:xn--strae-oqa.de:8080'],
    ['service URL', () => canonicalServiceSubject('blossom', 'https://STRA\u1e9eE.de/'), 'service:blossom:https://xn--strae-oqa.de'],
    ['NIP-96', () => canonicalNip96Subject('https://STRA\u1e9eE.de/'), 'nip96:https://xn--strae-oqa.de'],
    ['NIP-96, escaped', () => canonicalNip96Subject('https://STRA%E1%BA%9EE.de/'), 'nip96:https://xn--strae-oqa.de'],
    ['NIP-96, without slashes', () => canonicalNip96Subject('https:STRA\u1e9eE.de'), 'nip96:https://xn--strae-oqa.de'],
    ['relay', () => canonicalRelaySubject('wss://STRA\u1e9eE.de'), 'relay:wss://xn--strae-oqa.de'],
    ['relay with a user name', () => canonicalRelaySubject('wss://user@STRA\u1e9eE.de'), 'relay:wss://user@xn--strae-oqa.de'],
    ['git', () => canonicalGitRepositorySubject('https://STRA\u1e9eE.de/team/repo'), 'git:https://xn--strae-oqa.de/team/repo'],
  ])('the %s helper writes it as a sharp s, or refuses it where the parser writes ss', (_name, call, expected) => {
    if (writesSs) expect(call).toThrow()
    else expect(call()).toBe(expected)
  })

  it('keeps a capital sharp S in a path or a user part, and a small sharp s in a host', () => {
    expect(canonicalNip96Subject('https://upload.example/STRA\u1e9eE')).toBe('nip96:https://upload.example/STRA%E1%BA%9EE')
    expect(canonicalRelaySubject('wss://\u1e9e@relay.example')).toBe('relay:wss://%E1%BA%9E@relay.example')
    expect(canonicalRelaySubject('wss://user:\u1e9e@relay.example')).toBe('relay:wss://user:%E1%BA%9E@relay.example')
    expect(canonicalDomainSubject('https://\u1e9e@example.com/')).toBe('domain:example.com')
    expect(canonicalDomainSubject('stra\u00dfe.de')).toBe('domain:xn--strae-oqa.de')
  })

  it.each([
    ['a query', () => canonicalNip96Subject('https://upload.example?\u1e9e'), 'nip96:https://upload.example'],
    ['a fragment', () => canonicalNip96Subject('https://upload.example#\u1e9e'), 'nip96:https://upload.example'],
    ['a path after a backslash', () => canonicalNip96Subject('https://upload.example\\\u1e9e'), 'nip96:https://upload.example/%E1%BA%9E'],
    ['a user part that holds an @', () => canonicalRelaySubject('wss://a@\u1e9e@relay.example'), 'relay:wss://a%40%E1%BA%9E@relay.example'],
  ])('reads a capital sharp S in %s as no part of the host', (_where, call, expected) => {
    expect(call()).toBe(expected)
  })

  it('reads a host written after backslashes as the host', () => {
    const call = () => canonicalNip96Subject('https:\\\\STRA\u1e9eE.de\\up')
    if (writesSs) expect(call).toThrow()
    else expect(call()).toBe('nip96:https://xn--strae-oqa.de/up')
  })
})

describe('what each helper refuses and keeps of a host', () => {
  const NON_ASCII_NOT_BARE = [
    'b\u00fc%63her.example',
    '@b\u00fccher.example',
    'b\u00fccher.example\\',
    'b\u00fccher.example?',
    'b\u00fccher.example#',
    'b\u00fccher.example\u0001',
  ]
  const BARE: Array<[string, (host: string) => string]> = [
    ['domain', host => canonicalDomainSubject(host)],
    ['NIP-05', host => canonicalNip05Subject(`alice@${host}`)],
    ['LNURLp', host => canonicalLnurlpSubject(`alice@${host}`)],
    ['vendor', host => canonicalVendorSubject(host, 'alice')],
    ['service', host => canonicalServiceSubject('blossom', host)],
  ]

  for (const [name, build] of BARE) {
    it.each(NON_ASCII_NOT_BARE)(`the ${name} helper refuses %s, a name in another script with another part`, host => {
      expect(() => build(host)).toThrow()
    })
  }

  it('refuses a name in another script with a port, but in a bare service endpoint', () => {
    for (const [name, build] of BARE) {
      if (name === 'service') expect(build('b\u00fccher.example:443')).toBe('service:blossom:xn--bcher-kva.example:443')
      else expect(() => build('b\u00fccher.example:443')).toThrow()
    }
  })

  it('reads a host whose last label is a 0x number as an IPv4 address', () => {
    expect(canonicalDomainSubject('0x7f000001')).toBe('domain:127.0.0.1')
    expect(canonicalDomainSubject('0x7F000001.')).toBe('domain:127.0.0.1')
    expect(subjectMatchesFormat('domain:0x7f000001', 'domain')).toBe(false)
    expect(subjectMatchesFormat('domain:127.0.0.1', 'domain')).toBe(true)
  })

  it('refuses a host whose last label is a number that is not an IPv4 address, with a trailing dot too', () => {
    for (const [, build] of BARE) {
      expect(() => build('example.123.')).toThrow()
      expect(() => build('example.123')).toThrow()
    }
  })

  it.each([
    [() => canonicalDomainSubject('_dmarc.example.com'), 'domain:_dmarc.example.com'],
    [() => canonicalDomainSubject('[::ffff:192.0.2.1]'), 'domain:[::ffff:c000:201]'],
    [() => canonicalVendorSubject(' market.example.com ', 'alice'), 'vendor:market.example.com:alice'],
    [() => canonicalNip05Subject('alice@_dmarc.example.com'), 'nip05:alice@_dmarc.example.com'],
  ])('keeps the host of %#', (call, expected) => {
    expect(call()).toBe(expected)
  })

  it('reads a label that begins xn- with one hyphen as a plain label, beside an xn-- label', () => {
    expect(canonicalDomainSubject('xn-abc.xn--bcher-kva.example')).toBe('domain:xn-abc.xn--bcher-kva.example')
  })

  it('refuses a space or a tab between a bare service host and its port', () => {
    expect(() => canonicalServiceSubject('blossom', 'example.com :443')).toThrow()
    expect(() => canonicalServiceSubject('blossom', 'example.com\t:443')).toThrow()
  })
})

describe('a host refused for a run of dots names the helper that refused it', () => {
  it.each([
    [() => canonicalRelaySubject('wss://example.1../path'), 'relay subject must be a non-empty hostname'],
    [() => canonicalNip96Subject('https://example.1..'), 'NIP-96 endpoint must be a non-empty hostname'],
    [() => canonicalGitRepositorySubject('https://example.1../team/repo'), 'git repository subject must be a non-empty hostname'],
    [() => canonicalNip05Subject('alice@example.com..'), 'NIP-05 subject must be a non-empty hostname'],
    [() => canonicalVendorSubject('example.com..', 'alice'), 'marketplace must be a non-empty hostname'],
    [() => canonicalServiceSubject('blossom', 'example.com..'), 'service endpoint must be a non-empty hostname'],
    [() => canonicalDomainSubject('example.com..'), 'domain must be a non-empty hostname'],
  ])('refuses %#', (call, message) => {
    expect(call).toThrow(message)
  })
})
