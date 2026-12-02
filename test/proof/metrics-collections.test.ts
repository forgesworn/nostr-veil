import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { lsagSign, ValidationError } from '@forgesworn/ring-sig'
import { createTrustCircle } from '../../src/proof/circle.js'
import {
  contributeAddressableAssertion,
  contributeAddressableAssertionAsync,
  contributeAssertion,
  contributeAssertionAsync,
  contributeEventAssertion,
  contributeEventAssertionAsync,
  contributeIdentifierAssertion,
  contributeIdentifierAssertionAsync,
} from '../../src/proof/contribute.js'
import type { LsagSignRequest, LsagSigner } from '../../src/proof/contribute.js'
import type { Contribution } from '../../src/proof/types.js'

const privKeys = ['11', '22', '33', '66'].map(byte => byte.repeat(32))
const pubKeys = privKeys.map(key => bytesToHex(schnorr.getPublicKey(hexToBytes(key))))
const circle = createTrustCircle(pubKeys)
const subject = 'dd'.repeat(32)
const eventId = 'e1'.repeat(32)
const address = `30023:${'aa'.repeat(32)}:paper-1`
const identifier = 'https://example.com'
const at = (member: number): number => circle.members.indexOf(pubKeys[member])
const realm = createContext({})
const REFUSED = 'metrics must be an object keyed by metric name'

/** A signer that holds the first member's key, recording what it is asked to sign. */
function signer(seen: LsagSignRequest[]): LsagSigner {
  return {
    lsagSign(request) {
      seen.push(request)
      return lsagSign(request.message, request.ring, request.signerIndex, privKeys[0], request.electionId)
    },
  }
}

type Contribute = (metrics: unknown, seen: LsagSignRequest[], options?: object) => Contribution | Promise<Contribution>

// Every contribute helper: the four that sign with a private key, and the four
// that ask an external signer
const points: Array<[string, Contribute]> = [
  ['contributeAssertion', (metrics, _seen, options) => contributeAssertion(circle, subject, metrics as never, privKeys[0], at(0), options)],
  ['contributeAssertionAsync', (metrics, seen, options) => contributeAssertionAsync(circle, subject, metrics as never, signer(seen), at(0), options)],
  ['contributeEventAssertion', (metrics, _seen, options) => contributeEventAssertion(circle, eventId, metrics as never, privKeys[0], at(0), options)],
  ['contributeEventAssertionAsync', (metrics, seen, options) => contributeEventAssertionAsync(circle, eventId, metrics as never, signer(seen), at(0), options)],
  ['contributeAddressableAssertion', (metrics, _seen, options) => contributeAddressableAssertion(circle, address, metrics as never, privKeys[0], at(0), options)],
  ['contributeAddressableAssertionAsync', (metrics, seen, options) => contributeAddressableAssertionAsync(circle, address, metrics as never, signer(seen), at(0), options)],
  ['contributeIdentifierAssertion', (metrics, _seen, options) => contributeIdentifierAssertion(circle, identifier, 'web', metrics as never, privKeys[0], at(0), options)],
  ['contributeIdentifierAssertionAsync', (metrics, seen, options) => contributeIdentifierAssertionAsync(circle, identifier, 'web', metrics as never, signer(seen), at(0), options)],
]

interface Outcome { signed?: unknown; refused?: string; validation?: boolean; asked: number }

/** The metrics a helper signs, or the message it throws and whether as a ValidationError, and how often its signer was asked */
async function outcome(contribute: Contribute, metrics: unknown, options?: object): Promise<Outcome> {
  const seen: LsagSignRequest[] = []
  try {
    const contribution = await contribute(metrics, seen, options)
    return { signed: contribution.metrics, asked: seen.length }
  } catch (error) {
    return { refused: error instanceof Error ? error.message : String(error), validation: error instanceof ValidationError, asked: seen.length }
  }
}

/** A Map whose own size getter says it holds nothing, recording each of its own methods that is called */
const ownCode: string[] = []
class SaysEmpty extends Map<string, number> {
  override get size(): number {
    ownCode.push('size')
    return 0
  }

  override forEach(...given: Parameters<Map<string, number>['forEach']>): void {
    ownCode.push('forEach')
    super.forEach(...given)
  }

  override entries(): MapIterator<[string, number]> {
    ownCode.push('entries')
    return super.entries()
  }

  override [Symbol.iterator](): MapIterator<[string, number]> {
    ownCode.push('iterator')
    return super[Symbol.iterator]()
  }
}

/** A Map that copies each entry onto a field of its own as it is set */
class CopiesEntries extends Map<string, number> {
  override set(name: string, value: number): this {
    super.set(name, value)
    Object.defineProperty(this, name, { value, enumerable: true, configurable: true, writable: true })
    return this
  }
}

// Each holds an entry that a spread of its fields does not see, so its
// metrics were signed without it
const losingEntries: Array<[string, () => unknown]> = [
  ['a Map holding an entry', () => new Map([['rank', 50]])],
  ['a Map holding two entries', () => new Map([['rank', 50], ['reach', 1]])],
  ['a Map with a field of its own and an entry', () => Object.assign(new Map([['rank', 50]]), { reach: 1 })],
  ['a Map whose own field differs from its entry', () => Object.assign(new Map([['rank', 50]]), { rank: 60 })],
  ['a Map whose own fields hold one of its two entries', () => Object.assign(new Map([['rank', 50], ['reach', 1]]), { rank: 50 })],
  ['a Map holding an entry under an object', () => new Map([[{}, 1]])],
  ['a Map of a class of its own holding an entry', () => new (class Metrics extends Map<string, number> {})([['rank', 50]])],
  ['a Map from another realm holding an entry', () => runInContext("new Map([['rank', 50]])", realm) as unknown],
  ['a Map whose own size getter says it holds nothing', () => new SaysEmpty([['rank', 50]])],
  ['a Set holding an entry', () => new Set(['rank'])],
  ['a Set holding two entries', () => new Set(['rank', 'reach'])],
  ['a Set of a class of its own holding an entry', () => new (class Names extends Set<string> {})(['rank'])],
  ['a Set from another realm holding an entry', () => runInContext("new Set(['rank'])", realm) as unknown],
]

// Each is signed with nothing lost, and is signed as before, as its plain
// twin is
const asBefore: Array<[string, () => unknown, Record<string, unknown>]> = [
  ['an empty Map', () => new Map(), {}],
  ['an empty Set', () => new Set(), {}],
  ['a WeakMap, which cannot hold a metric name', () => new WeakMap(), {}],
  ['a WeakSet, which cannot hold a metric name', () => new WeakSet(), {}],
  ['a Map with a field of its own and no entries', () => Object.assign(new Map(), { reach: 1 }), { reach: 1 }],
  ['a Map whose own fields hold each of its entries', () => Object.assign(new Map([['rank', 50]]), { rank: 50 }), { rank: 50 }],
  ['a Map whose own fields hold its entries and more', () => Object.assign(new Map([['rank', 50]]), { rank: 50, reach: 1 }), { rank: 50, reach: 1 }],
  ['a Map whose own field holds 0 for its entry of -0, signed the same', () => Object.assign(new Map([['rank', -0]]), { rank: 0 }), { rank: 0 }],
  ['a Map of a class that copies each entry onto a field', () => new CopiesEntries([['rank', 50]]), { rank: 50 }],
  ['plain metrics holding a size metric', () => ({ size: 3, rank: 50 }), { size: 3, rank: 50 }],
  ['a list holding a metric at index 10', () => Object.assign([], { 10: 5 }), { 10: 5 }],
]

describe('metrics given as a Map or Set', () => {
  it.each(points.flatMap(([name, contribute]) => losingEntries.map(([what, make]) => [name, what, contribute, make] as const)))(
    '%s refuses metrics given as %s, before any signer is asked',
    async (_name, _what, contribute, make) => {
      expect(await outcome(contribute, make())).toEqual({ refused: REFUSED, validation: true, asked: 0 })
    },
  )

  it.each(points.flatMap(([name, contribute]) => asBefore.map(([what, make, twin]) => [name, what, contribute, make, twin] as const)))(
    '%s signs metrics given as %s as its plain twin',
    async (_name, _what, contribute, make, twin) => {
      const given = await outcome(contribute, make())

      expect(given.refused).toBeUndefined()
      expect(given).toStrictEqual(await outcome(contribute, twin))
    },
  )

  it.each(points)('%s still signs plain metrics', async (_name, contribute) => {
    expect((await outcome(contribute, { rank: 50 })).signed).toStrictEqual({ rank: 50 })
  })

  it.each(points)('%s runs none of the code of a Map of a class of its own', async (_name, contribute) => {
    const given = new SaysEmpty([['rank', 50]])
    ownCode.length = 0
    await outcome(contribute, given)

    expect(ownCode).toEqual([])
  })

  // A proxy over a Map or Set has no internal slot of its own, so it is not
  // found, and its metrics are signed from its own fields, as before
  it.each(points)('%s signs a proxy over a Map holding an entry as before, without the entry', async (_name, contribute) => {
    const given = await outcome(contribute, new Proxy(new Map([['rank', 50]]), {}))

    expect(given.refused).toBeUndefined()
    expect(given.signed).toStrictEqual({})
  })
})

describe('the metrics check among the other checks', () => {
  const losing = (): unknown => new Map([['rank', 50]])

  it('names a member contributing about themselves before metrics that would lose an entry', async () => {
    const own = pubKeys[0]
    const sync = await outcome(metrics => contributeAssertion(circle, own, metrics as never, privKeys[0], at(0)), losing())
    const async = await outcome((metrics, seen) => contributeAssertionAsync(circle, own, metrics as never, signer(seen), at(0)), losing())

    for (const given of [sync, async]) {
      expect(given.refused).toBe('A circle member cannot contribute to an assertion about themselves')
      expect(given.asked).toBe(0)
    }
  })

  it.each(points.slice(0, 2))('%s names metrics that would lose an entry before a proofVersion it does not take', async (_name, contribute) => {
    expect((await outcome(contribute, losing(), { proofVersion: 'v3' })).refused).toBe(REFUSED)
  })

  it.each(points.slice(2))('%s names a proofVersion it does not take before metrics that would lose an entry', async (_name, contribute) => {
    expect((await outcome(contribute, losing(), { proofVersion: 'v3' })).refused).toBe('proofVersion must be v1 or v2')
  })

  it.each(points)('%s names metrics that would lose an entry before an empty metric name', async (_name, contribute) => {
    expect((await outcome(contribute, Object.assign(new Map([['rank', 50]]), { '': 1 }))).refused).toBe(REFUSED)
  })
})
