import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  aggregateContributions,
  contributeAssertion,
  createDeploymentPolicy,
  createTrustCircle,
  signEvent,
  USER_REPUTATION_ABUSE_REPORTING_PROFILE,
  verifyDeploymentPolicy,
  verifyProof,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { UseCaseDeploymentPolicy, UseCaseProfile } from '../../src/index.js'

const NOW = 1_778_000_000
const pubOf = (key: string): string => bytesToHex(schnorr.getPublicKey(hexToBytes(key)))
const keys = ['11', '22', '33', '66'].map(byte => byte.repeat(32))
const members = keys.map(pubOf)
const circle = createTrustCircle(members)
const subject = pubOf('ee'.repeat(32))
const at = (member: number): number => circle.members.indexOf(members[member])
const contributions = [50, 60, 70].map((rank, member) => contributeAssertion(circle, subject, { rank }, keys[member], at(member), { proofVersion: 'v2' }))
const event = signEvent({ ...aggregateContributions(circle, subject, contributions), created_at: NOW - 30 }, '55'.repeat(32))
const profile = USER_REPUTATION_ABUSE_REPORTING_PROFILE
const gate = { acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW }
const realm = createContext({})
const tight = { min: 90, max: 100 }

/** A policy as a verifier is handed one built by hand, with one field set */
function policyWith(field: 'contributionBounds' | 'metricPolicies', value: unknown): UseCaseDeploymentPolicy {
  const policy = JSON.parse(JSON.stringify(createDeploymentPolicy(profile, gate))) as Record<string, unknown>
  policy[field] = value
  return policy as unknown as UseCaseDeploymentPolicy
}

/** What a place gives for a value: its result, or the message it throws */
function outcome(run: () => unknown): unknown {
  try {
    const result = run()
    if (result !== null && typeof result === 'object' && 'valid' in result) {
      const { valid, errors, issues } = result as { valid: boolean, errors?: string[], issues?: Array<{ code: string }> }
      return { valid, errors, codes: issues?.map(issue => issue.code) }
    }
    return 'returns'
  } catch (error) {
    return `throws ${(error as Error).message}`
  }
}

// Each place a verifier or the aggregator takes a map of bounds, given a value
// as the map or as one entry of it
const places: Array<[string, (value: unknown) => unknown]> = [
  ['aggregateContributions', value => aggregateContributions(circle, subject, contributions, { contributionBounds: value as never })],
  ['verifyProof', value => verifyProof(event, { contributionBounds: value as never })],
  ['verifyUseCaseProfile', value => verifyUseCaseProfile(event, profile, { ...gate, contributionBounds: value as never })],
  ['verifyDeploymentPolicy, contribution bounds', value => verifyDeploymentPolicy(event, policyWith('contributionBounds', value), { now: NOW })],
  ['verifyDeploymentPolicy, metric policies', value => verifyDeploymentPolicy(event, policyWith('metricPolicies', value), { now: NOW })],
]
// The builder takes the two maps as plain data, so a collection given as an
// entry, or any other object that is not plain data, is refused as such; given
// as the map, it is refused as a value that is not an object is
const builder: [string, (value: unknown) => unknown] = ['createDeploymentPolicy, contribution bounds', value => createDeploymentPolicy(profile, { ...gate, contributionBounds: value as never })]

// A Map, Set, WeakMap or WeakSet holds its entries where no reading of named
// fields sees them. Each is given what a number is given in the same place.
const collections: Array<[string, () => unknown, () => unknown]> = [
  ['a Map', () => new Map([['rank', { ...tight }]]), () => new Map(Object.entries(tight))],
  ['an empty Map', () => new Map(), () => new Map()],
  ['a Map with a field of its own', () => Object.assign(new Map(), { rank: { ...tight } }), () => Object.assign(new Map(), tight)],
  ['a Map of a class of its own', () => new (class Bounds extends Map<string, unknown> {})([['rank', { ...tight }]]), () => new (class Bound extends Map<string, unknown> {})(Object.entries(tight))],
  ['a Map from another realm', () => runInContext(`new Map([['rank', ${JSON.stringify(tight)}]])`, realm) as unknown, () => runInContext(`new Map(Object.entries(${JSON.stringify(tight)}))`, realm) as unknown],
  ['a Set', () => new Set([{ ...tight }]), () => new Set([90])],
  ['a WeakMap', () => new WeakMap(), () => new WeakMap()],
  ['a WeakSet', () => new WeakSet(), () => new WeakSet()],
]

describe('bounds given as a collection', () => {
  it.each([...places, builder].flatMap(([place, run]) => collections.map(([what, asMap]) => [place, what, run, asMap] as const)))(
    '%s takes %s as the map as it takes a number',
    (_place, _what, run, asMap) => {
      expect(outcome(() => run(asMap()))).toEqual(outcome(() => run(5)))
    },
  )

  it.each(places.flatMap(([place, run]) => collections.map(([what, , asEntry]) => [place, what, run, asEntry] as const)))(
    '%s takes %s as an entry as it takes a number',
    (_place, _what, run, asEntry) => {
      expect(outcome(() => run({ rank: asEntry() }))).toEqual(outcome(() => run({ rank: 5 })))
    },
  )

  it.each(collections.map(([what, , asEntry]) => [what, asEntry] as const))('createDeploymentPolicy refuses %s given as an entry, as not plain data', (_what, asEntry) => {
    expect(() => builder[1]({ rank: asEntry() })).toThrow(/^contributionBounds must be plain data: contributionBounds\.rank is not a plain object or list$/)
  })

  it('takes a profile whose own bound is a collection as it takes a number', () => {
    const withBound = (bound: unknown): UseCaseProfile => ({
      ...profile,
      metrics: profile.metrics.map(metric => (metric.name === 'rank' ? { ...metric, contribution: bound } : metric)),
    }) as UseCaseProfile

    expect(outcome(() => verifyUseCaseProfile(event, withBound(new Map(Object.entries(tight))), gate))).toEqual(outcome(() => verifyUseCaseProfile(event, withBound(5), gate)))
  })

  // The verifiers and the aggregator still read the bounds as before wherever
  // they are an object that is not a collection, and the builder does where
  // they are plain data
  const sound: Array<[string, () => unknown]> = [
    ['a plain object', () => ({ rank: { ...tight } })],
    ['an object with no prototype', () => Object.assign(Object.create(null) as object, { rank: { ...tight } })],
    ['a frozen object', () => Object.freeze({ rank: Object.freeze({ ...tight }) })],
    ['a class instance with its own field', () => new (class { rank = { ...tight } })()],
    ['a plain object from another realm', () => runInContext(`({ rank: ${JSON.stringify(tight)} })`, realm) as unknown],
    ['a proxy over a plain object', () => new Proxy({ rank: new Proxy({ ...tight }, {}) }, {})],
    // Objects with internal slots of their own that are not a collection's
    ['a Date with an entry of its own', () => Object.assign(new Date(0), { rank: { ...tight } })],
    ['an entry that is a Date with bounds of its own', () => ({ rank: Object.assign(new Date(0), tight) })],
    ['a typed array with an entry of its own', () => Object.assign(new Uint8Array(0), { rank: { ...tight } })],
    ['an entry that is a typed array with bounds of its own', () => ({ rank: Object.assign(new Uint8Array(0), tight) })],
  ]

  it.each([
    ...places.flatMap(([place, run]) => sound.map(([what, make]) => [place, what, run, make] as const)),
    ...sound.filter(([what]) => !/class instance|another realm|Date|typed array/.test(what)).map(([what, make]) => [builder[0], what, builder[1], make] as const),
  ])(
    '%s still reads %s as its plain twin',
    (_place, _what, run, make) => {
      expect(outcome(() => run(make()))).toEqual(outcome(() => run({ rank: { ...tight } })))
    },
  )

  // Only the two maps of bounds and their entries, and a profile's own bound
  // for a metric, are held to this: every other field of a policy reads a
  // collection as before
  it('reads a companion evidence requirement given as a Map with fields of its own as before', () => {
    const withEvidence = (requirement: unknown): UseCaseDeploymentPolicy => {
      const policy = policyWith('metricPolicies', {}) as unknown as Record<string, unknown>
      policy.companionEvidence = [requirement]
      return policy as unknown as UseCaseDeploymentPolicy
    }
    const fields = { id: 'nip05-domain', required: false }

    expect(outcome(() => verifyDeploymentPolicy(event, withEvidence(Object.assign(new Map(), fields)), { now: NOW })))
      .toEqual(outcome(() => verifyDeploymentPolicy(event, withEvidence({ ...fields }), { now: NOW })))
  })

  it('runs no trap of a proxy of bounds to find a collection: the verifiers and the aggregator read it as before, and the builder as plain data', () => {
    const traps = (run: (bounds: unknown) => unknown): string[] => {
      const log: string[] = []
      const handler = (label: string): ProxyHandler<object> => Object.fromEntries(
        (['get', 'has', 'ownKeys', 'getOwnPropertyDescriptor', 'getPrototypeOf', 'defineProperty', 'deleteProperty', 'set', 'isExtensible', 'preventExtensions', 'setPrototypeOf'] as const)
          .map(trap => [trap, (...args: unknown[]) => {
            log.push(`${label}.${trap}${trap === 'get' || trap === 'has' || trap === 'getOwnPropertyDescriptor' ? `(${String(args[1])})` : ''}`)
            return (Reflect[trap] as (...given: unknown[]) => unknown)(...args)
          }]),
      )
      run(new Proxy({ rank: new Proxy({ min: 0, max: 100 }, handler('rank')) }, handler('bounds')))
      return log
    }
    const once = ['bounds.ownKeys', 'bounds.getOwnPropertyDescriptor(rank)', 'bounds.get(rank)', 'rank.get(min)', 'rank.get(max)', 'rank.get(integer)', 'rank.get(required)']

    expect(traps(bounds => verifyUseCaseProfile(event, profile, { ...gate, contributionBounds: bounds as never }))).toEqual(once)
    // The builder reads the map as plain data: each object's prototype and
    // listing, and each field from its descriptor, once, and no getter
    expect(traps(bounds => createDeploymentPolicy(profile, { ...gate, contributionBounds: bounds as never }))).toEqual([
      'bounds.getPrototypeOf', 'bounds.ownKeys', 'bounds.getOwnPropertyDescriptor(rank)',
      'rank.getPrototypeOf', 'rank.ownKeys', 'rank.getOwnPropertyDescriptor(min)', 'rank.getOwnPropertyDescriptor(max)',
    ])
    for (const run of [
      (bounds: unknown) => verifyProof(event, { contributionBounds: bounds as never }),
      (bounds: unknown) => aggregateContributions(circle, subject, contributions, { contributionBounds: bounds as never }),
    ]) {
      const log = traps(run)
      expect(log.slice(0, once.length)).toEqual(once)
      expect(log.filter(entry => !/\.(ownKeys|getOwnPropertyDescriptor\(rank\)|get\((rank|min|max|integer|required)\))$/.test(entry))).toEqual([])
    }
  })
})
