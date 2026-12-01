import { schnorr } from '@noble/curves/secp256k1.js'
import { hexToBytes } from '@noble/hashes/utils.js'
import { isDeepStrictEqual } from 'node:util'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { assertion as packageAssertion } from '../../examples/use-cases/release-package-maintainer-reputation.js'
import {
  RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE,
  createCircleManifest,
  createDeploymentPolicy,
  createSignedDeploymentBundle,
  signEvent,
  verifyDeploymentBundle,
  verifyProductionDeployment,
  verifySignedDeploymentBundle,
} from '../../src/index.js'
import type { EventTemplate, SignedDeploymentBundle, UseCaseDeploymentPolicy } from '../../src/index.js'

const BUNDLE_PUBLISHER_KEY = '44'.repeat(32)
const RELAY_PUBLISHER_KEY = '55'.repeat(32)

function ring(event: EventTemplate): string[] {
  const members = event.tags.find(tag => tag[0] === 'veil-ring')?.slice(1)
  if (members === undefined) throw new Error('missing veil-ring tag')
  return members
}

function tagValue(event: EventTemplate, name: string): string {
  const value = event.tags.find(tag => tag[0] === name)?.[1]
  if (value === undefined) throw new Error(`missing ${name} tag`)
  return value
}

function bundle(): SignedDeploymentBundle {
  const manifest = createCircleManifest({
    issuedAt: packageAssertion.created_at ?? 0,
    expiresAt: (packageAssertion.created_at ?? 0) + 900,
    members: ring(packageAssertion),
    name: 'Package reviewers',
    profileIds: [RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE.id],
    purpose: 'Release safety review',
  })
  const policy = createDeploymentPolicy(RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE, {
    circleManifests: [manifest],
    expectedSubject: tagValue(packageAssertion, 'd'),
    metricPolicies: {
      rank: { required: true, min: 80, max: 100, integer: true },
    },
    now: packageAssertion.created_at ?? 0,
    rejectUnknownMetrics: true,
    requireNostrSignature: true,
  })

  return createSignedDeploymentBundle(policy, {
    expiresAt: (packageAssertion.created_at ?? 0) + 600,
    id: 'package-release-gate',
    issuedAt: packageAssertion.created_at ?? 0,
    privateKey: BUNDLE_PUBLISHER_KEY,
  })
}

describe('signed deployment bundles', () => {
  it('verifies the bundle publisher, deployment policy, and signed assertion together', () => {
    const signedAssertion = signEvent(packageAssertion, RELAY_PUBLISHER_KEY)
    const signedBundle = bundle()
    const result = verifyDeploymentBundle(signedAssertion, signedBundle, {
      now: packageAssertion.created_at,
      trustedPublishers: [signedBundle.signer],
    })

    expect(result.valid, result.errors.join('; ')).toBe(true)
    expect(result.bundle.signatureValid).toBe(true)
    expect(result.bundle.publisherTrusted).toBe(true)
    expect(result.deployment.valid).toBe(true)
  })

  it('rejects a tampered policy even when the assertion still passes the original policy', () => {
    const signedAssertion = signEvent(packageAssertion, RELAY_PUBLISHER_KEY)
    const signedBundle = bundle()
    const tampered: SignedDeploymentBundle = {
      ...signedBundle,
      policy: {
        ...signedBundle.policy,
        metricPolicies: {
          ...signedBundle.policy.metricPolicies,
          rank: { ...signedBundle.policy.metricPolicies.rank, min: 90 },
        },
      },
    }
    const result = verifyDeploymentBundle(signedAssertion, tampered, {
      now: packageAssertion.created_at,
      trustedPublishers: [signedBundle.signer],
    })

    expect(result.valid).toBe(false)
    expect(result.errors.join('; ')).toContain('bundle signature is invalid')
  })

  it('rejects expired bundles when no now is supplied (fail closed)', () => {
    const signedAssertion = signEvent(packageAssertion, RELAY_PUBLISHER_KEY)
    const signedBundle = bundle()
    const result = verifyDeploymentBundle(signedAssertion, signedBundle, {
      trustedPublishers: [signedBundle.signer],
    })

    expect(result.valid).toBe(false)
    expect(result.errors.join('; ')).toContain('bundle is expired')
  })

  it('rejects untrusted, expired, and unsigned deployment authority', () => {
    const signedAssertion = signEvent(packageAssertion, RELAY_PUBLISHER_KEY)
    const signedBundle = bundle()

    const untrusted = verifyDeploymentBundle(signedAssertion, signedBundle, {
      now: packageAssertion.created_at,
      trustedPublishers: ['f'.repeat(64)],
    })
    const expired = verifyDeploymentBundle(signedAssertion, signedBundle, {
      now: (signedBundle.expiresAt ?? 0) + 1,
      trustedPublishers: [signedBundle.signer],
    })
    const noTrustAnchor = verifyDeploymentBundle(signedAssertion, signedBundle, {
      now: packageAssertion.created_at,
    })

    expect(untrusted.valid).toBe(false)
    expect(untrusted.errors.join('; ')).toContain('bundle signer is not trusted')
    expect((untrusted.issues ?? []).map(issue => issue.code)).toContain('bundle.signer_untrusted')
    expect(expired.valid).toBe(false)
    expect(expired.errors.join('; ')).toContain('bundle is expired')
    expect((expired.issues ?? []).map(issue => issue.code)).toContain('bundle.expired')
    expect(noTrustAnchor.valid).toBe(false)
    expect(noTrustAnchor.errors.join('; ')).toContain('no trusted bundle publishers configured')
    expect((noTrustAnchor.issues ?? []).map(issue => issue.code)).toContain('bundle.trusted_publishers_missing')
  })
})

// A bundle signs its policy as JSON writes it and holds that copy, frozen, so a
// verifier applies to the bundle what was signed. A policy that is not plain
// data is refused, so nothing in it is dropped or changed without a word.
describe('signing a policy that is not plain data', () => {
  const at = packageAssertion.created_at ?? 0
  const built = bundle().policy
  const event = signEvent(packageAssertion, RELAY_PUBLISHER_KEY)
  const sign = (policy: unknown) => createSignedDeploymentBundle(policy as UseCaseDeploymentPolicy, {
    expiresAt: at + 600,
    id: 'plain-data',
    issuedAt: at,
    privateKey: BUNDLE_PUBLISHER_KEY,
  })
  // The bundle decided as given and as read back from its JSON
  const decided = (signedBundle: SignedDeploymentBundle) => {
    const options = { now: at, trustedPublishers: [signedBundle.signer] }
    const asObject = verifyProductionDeployment([event], signedBundle, options)
    const asJson = verifyProductionDeployment([event], JSON.parse(JSON.stringify(signedBundle)) as SignedDeploymentBundle, options)
    return { asObject: [asObject.decision, asObject.errors], asJson: [asJson.decision, asJson.errors] }
  }
  // As many objects as given, each holding the next
  const nest = (levels: number): object => {
    let inner: object = {}
    for (let level = 1; level < levels; level += 1) inner = { next: inner }
    return inner
  }
  // A value's own fields, each read from its descriptor, with nothing refused:
  // what a bundle that signs the value must hold
  const ownFields = (value: unknown): unknown => {
    if (value === null || typeof value !== 'object') return value
    const copy: object = Array.isArray(value) ? [] : {}
    for (const name of Reflect.ownKeys(value)) {
      const field = Object.getOwnPropertyDescriptor(value, name)
      if (typeof name !== 'string' || field?.enumerable !== true || !('value' in field)) continue
      Object.defineProperty(copy, name, { value: ownFields(field.value), enumerable: true, writable: true, configurable: true })
    }
    return copy
  }
  // Every object and list in a value
  const parts = (value: unknown): unknown[] =>
    value !== null && typeof value === 'object' ? [value, ...Object.values(value).flatMap(parts)] : []
  // A proxy that answers a read of one name otherwise than its target holds it.
  // JSON reads a value that way, and the signer reads its own fields.
  const answering = (target: object, name: string, answer: unknown): object =>
    new Proxy(target, { get: (inner, field) => (field === name ? answer : Reflect.get(inner, field)) })
  // Names like numbers, made out of order, as any object lists those like indices first
  const madeOutOfOrder = (target: object): object => {
    for (const [index, name] of ['1', '0', 'b', '4294967294', '4294967295', '4294967296', '01', '-1'].entries()) {
      Object.defineProperty(target, name, { value: index, enumerable: true, writable: true, configurable: true })
    }
    return target
  }

  // The assertion's rank is under 99, so each of these turns it away where read
  class AtLeastNinetyNine {
    get min() {
      return 99
    }
  }
  const circular: Record<string, unknown> = { min: 99 }
  circular.self = circular
  const shared = { required: true, min: 80, max: 100 }
  const circleId = 'ab'.repeat(32)
  const otherCircleId = 'cd'.repeat(32)
  const rawJson = (JSON as unknown as { rawJSON?: (text: string) => object }).rawJSON

  // Each row makes its policy afresh, as some hold proxies that count their reads
  const refused: Array<[string, () => unknown, string]> = [
    ['a class instance', () => ({ ...built, metricPolicies: { rank: new AtLeastNinetyNine() } }), 'policy.metricPolicies.rank is not a plain object or list'],
    ['an object that inherits its fields', () => ({ ...built, metricPolicies: { rank: Object.create({ min: 99 }) as object } }), 'policy.metricPolicies.rank is not a plain object or list'],
    ['a getter', () => ({ ...built, metricPolicies: { rank: { get min() { return 99 } } } }), 'policy.metricPolicies.rank.min is read through an accessor'],
    ['a setter', () => ({ ...built, metricPolicies: { rank: Object.defineProperty({}, 'min', { enumerable: true, set: () => undefined }) } }), 'policy.metricPolicies.rank.min is read through an accessor'],
    ['a field that is not enumerable', () => ({ ...built, metricPolicies: { rank: Object.defineProperty({}, 'min', { value: 99 }) } }), 'policy.metricPolicies.rank.min is not enumerable'],
    ['a profile bound given by a class', () => ({ ...built, profile: { ...built.profile, metrics: built.profile.metrics.map((metric, index) => (index === 0 ? { ...metric, contribution: new AtLeastNinetyNine() } : metric)) } }), 'policy.profile.metrics[0].contribution is not a plain object or list'],
    ['a boxed primitive', () => ({ ...built, note: new Boolean(true) }), 'policy.note is not a plain object or list'],
    ['a boxed primitive passed off as an object', () => ({ ...built, note: Object.setPrototypeOf(new Boolean(true), Object.prototype) as object }), 'policy.note is written otherwise as JSON'],
    ['a proxy whose own field reads otherwise', () => ({ ...built, metricPolicies: { rank: answering({ min: 80 }, 'min', 99) } }), 'policy.metricPolicies.rank.min is written otherwise as JSON'],
    // Has no field when the signer reads it, and one when JSON writes it
    ['a proxy whose fields change between reads', () => {
      let reads = 0
      return { ...built, metricPolicies: { rank: new Proxy({}, { ownKeys: () => ['min'], getOwnPropertyDescriptor: () => (reads++ === 0 ? undefined : { value: 99, enumerable: true, configurable: true, writable: true }), get: (target, name) => (name === 'min' ? 99 : Reflect.get(target, name)) }) } }
    }, 'policy.metricPolicies.rank.min is written otherwise as JSON'],
    ['a function', () => ({ ...built, rejectUnknownMetrics: () => true }), 'policy.rejectUnknownMetrics is a function'],
    ['a function listed before a symbol', () => ({ ...built, metricPolicies: { rank: { a: () => 1, [Symbol('note')]: 1 } } }), 'policy.metricPolicies.rank.a is a function'],
    ['a date', () => ({ ...built, circleManifests: [{ ...built.circleManifests?.[0], issuedAt: new Date(at * 1000) }] }), 'policy.circleManifests[0].issuedAt is not a plain object or list'],
    ['a list holding undefined', () => ({ ...built, acceptedCircleIds: [undefined] }), 'policy.acceptedCircleIds[0] is undefined'],
    ['a list with a gap', () => ({ ...built, acceptedCircleIds: Object.assign(new Array<string>(2), { 1: circleId }) }), 'policy.acceptedCircleIds has a gap'],
    ['a list with a named field', () => ({ ...built, acceptedCircleIds: Object.assign([circleId], { note: 'unsigned' }) }), 'policy.acceptedCircleIds[note] is not an entry of its list'],
    // Past the last index a list can have: a field, which could hide a gap
    ['a list with a field named like an index', () => ({ ...built, acceptedCircleIds: Object.assign(new Array<string>(2), { 1: circleId, 4294967295: 'unsigned' }) }), 'policy.acceptedCircleIds[4294967295] is not an entry of its list'],
    ['a list whose length is not a number', () => ({ ...built, acceptedCircleIds: new Proxy([circleId], { getOwnPropertyDescriptor: (target, name) => (name === 'length' ? { value: { valueOf: () => 1 }, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(target, name)) }) }), 'policy.acceptedCircleIds has a length that is not a number'],
    ['a big integer', () => ({ ...built, minDistinctSigners: 1n }), 'policy.minDistinctSigners is a bigint'],
    ['a value that holds itself', () => ({ ...built, metricPolicies: { rank: circular } }), 'policy.metricPolicies.rank.self holds itself'],
    ['a field under a symbol', () => ({ ...built, metricPolicies: { rank: { min: 99, [Symbol('note')]: 1 } } }), 'policy.metricPolicies.rank has a field under a symbol'],
    // Listed when the signer first lists the fields, and not after
    ['a field under a symbol listed only once', () => {
      const note = Symbol('note')
      let listings = 0
      return { ...built, metricPolicies: { rank: new Proxy({ min: 80, [note]: 1 }, { ownKeys: target => (listings++ === 0 ? Reflect.ownKeys(target) : ['min']) }) } }
    }, 'policy.metricPolicies.rank has a field under a symbol'],
    // Listed or read one way when the signer first reads them, and another way after
    ['a proxy listing a field only after its first listing', () => {
      let listings = 0
      return { ...built, metricPolicies: { rank: new Proxy({ min: 80, max: 85 }, { ownKeys: target => (listings++ === 0 ? ['min'] : Reflect.ownKeys(target)) }) } }
    }, 'policy.metricPolicies.rank.max is written otherwise as JSON'],
    ['a proxy listing a field only on its first listing', () => {
      let listings = 0
      return { ...built, metricPolicies: { rank: new Proxy({ min: 80, max: 85 }, { ownKeys: target => (listings++ === 0 ? Reflect.ownKeys(target) : ['min']) }) } }
    }, 'policy.metricPolicies.rank.max is written otherwise as JSON'],
    ['a proxy whose field reads otherwise after its first read', () => {
      let reads = 0
      return { ...built, metricPolicies: { rank: new Proxy({ min: 99 }, { getOwnPropertyDescriptor: (target, name) => (name === 'min' && reads++ === 0 ? { value: 80, writable: true, enumerable: true, configurable: true } : Reflect.getOwnPropertyDescriptor(target, name)) }) } }
    }, 'policy.metricPolicies.rank.min is written otherwise as JSON'],
    ['a proxy listing a symbol before a function', () => ({ ...built, metricPolicies: { rank: new Proxy({ a: () => 1, [Symbol.for('note')]: 1 }, { ownKeys: () => [Symbol.for('note'), 'a'] }) } }), 'policy.metricPolicies.rank has a field under a symbol'],
    // Made in another realm, as a vm context makes them, so with that realm's prototypes
    ['an object made in another realm', () => ({ ...built, metricPolicies: { rank: runInNewContext('({ min: 99 })') as object } }), 'policy.metricPolicies.rank is not a plain object or list'],
    ['a list made in another realm', () => ({ ...built, acceptedCircleIds: runInNewContext(`[${JSON.stringify(circleId)}]`) as string[] }), 'policy.acceptedCircleIds is not a plain object or list'],
    ['a list given the object prototype', () => ({ ...built, acceptedCircleIds: Object.setPrototypeOf([circleId], Object.prototype) as string[] }), 'policy.acceptedCircleIds is not a plain object or list'],
    ['an object given the list prototype', () => ({ ...built, metricPolicies: { rank: Object.setPrototypeOf({ min: 80 }, Array.prototype) as object } }), 'policy.metricPolicies.rank is not a plain object or list'],
    ['a value nested past the limit', () => ({ ...built, note: nest(100) }), 'policy is nested more than 100 levels deep'],
    ...(rawJson === undefined ? [] : [['a raw JSON value', () => ({ ...built, note: rawJson('7') }), 'policy.note is written otherwise as JSON'] as [string, () => unknown, string]]),
    ['a list that JSON reads as longer', () => ({ ...built, acceptedCircleIds: answering([circleId], 'length', 2) }), 'policy.acceptedCircleIds is written otherwise as JSON'],
    ['a list entry that JSON reads otherwise', () => ({ ...built, acceptedCircleIds: answering([circleId], '0', otherCircleId) }), 'policy.acceptedCircleIds[0] is written otherwise as JSON'],
    ['a number that JSON reads as a string', () => ({ ...built, note: answering({ count: 2 }, 'count', '2') }), 'policy.note.count is written otherwise as JSON'],
    ['a field that JSON leaves out', () => ({ ...built, metricPolicies: { rank: answering({ required: true, max: 85 }, 'max', undefined) } }), 'policy.metricPolicies.rank.max is written otherwise as JSON'],
    ['an object that JSON writes as a list', () => ({ ...built, note: answering({ 0: circleId }, 'toJSON', () => [circleId]) }), 'policy.note is written otherwise as JSON'],
    ['a policy that JSON writes as nothing', () => answering({ ...built }, 'toJSON', () => undefined), 'policy is written otherwise as JSON'],
    // JSON writes the names as listed, and an object read back lists those like indices first
    ['a proxy listing a name before one like an index', () => ({ ...built, note: new Proxy({ rank: 1, 0: 2 }, { ownKeys: () => ['rank', '0'] }) }), 'policy is written otherwise as JSON'],
  ]
  const plain: Array<[string, () => unknown]> = [
    ['the policy as built', () => built],
    ['an object with no prototype', () => ({ ...built, metricPolicies: Object.assign(Object.create(null) as object, { rank: { min: 80 } }) })],
    ['a list with no prototype', () => ({ ...built, acceptedCircleIds: Object.setPrototypeOf([circleId], null) as string[] })],
    ['an object made in another realm with no prototype', () => ({ ...built, metricPolicies: runInNewContext('const rank = Object.create(null); rank.min = 80; const map = Object.create(null); map.rank = rank; map') as object })],
    ['a null', () => ({ ...built, note: null })],
    ['negative zero', () => ({ ...built, note: -0 })],
    ['a value held twice', () => ({ ...built, metricPolicies: { rank: shared, downloads: shared } })],
    ['a value nested to the limit', () => ({ ...built, note: nest(99) })],
    ['a field left undefined', () => ({ ...built, expectedSubjectTagValue: undefined })],
    ['an entry of a map left undefined', () => ({ ...built, metricPolicies: { rank: undefined } })],
    ['names like numbers made out of order', () => ({ ...built, note: madeOutOfOrder({}) })],
    ['names like numbers made out of order, with no prototype', () => ({ ...built, note: madeOutOfOrder(Object.create(null) as object) })],
    ['a proxy answering a field it does not own', () => ({ ...built, metricPolicies: { rank: answering({}, 'min', 99) } })],
    ['a proxy listing a field it does not have', () => ({ ...built, metricPolicies: { rank: new Proxy({}, { ownKeys: () => ['min'], getOwnPropertyDescriptor: () => undefined }) } })],
    ['an object with a field named length', () => ({ ...built, metricPolicies: { length: { min: 1 } } })],
    ['a field named __proto__', () => ({ ...built, metricPolicies: JSON.parse('{"__proto__":{"min":99}}') as object })],
    // Answers as its field holds it until the policy has been signed
    ['a proxy that answers otherwise only after signing', () => {
      let reads = 0
      return { ...built, metricPolicies: { rank: new Proxy({ min: 80 }, { get: (target, name) => (name === 'min' ? (reads++ === 0 ? 80 : 1) : Reflect.get(target, name)) }) } }
    }],
    // Judged by the prototype and own fields it reports, as JSON judges it
    ['a map passed off as an object', () => ({ ...built, note: Object.setPrototypeOf(new Map([['min', 99]]), Object.prototype) as object })],
  ]

  it.each(refused)('refuses %s, naming where it is', (_given, make, place) => {
    expect(() => sign(make())).toThrow(`a signed policy must be plain data: ${place}`)
  })

  it.each(plain)('signs %s as JSON writes it, and holds what it signed', (_given, make) => {
    const signedBundle = sign(make())
    const options = { now: at, trustedPublishers: [signedBundle.signer] }
    const sent = JSON.parse(JSON.stringify(signedBundle)) as SignedDeploymentBundle

    expect(verifySignedDeploymentBundle(signedBundle, options).signatureValid).toBe(true)
    expect(verifySignedDeploymentBundle(sent, options).signatureValid).toBe(true)
    expect(JSON.stringify(signedBundle.policy)).toBe(JSON.stringify(ownFields(make())))
    expect(isDeepStrictEqual(sent, signedBundle), 'the bundle as read back from its JSON').toBe(true)
  })

  it('leaves to JSON a value it cannot write, which fails with its own error', () => {
    const box = Object.setPrototypeOf(Object(1n), Object.prototype) as object

    expect(() => sign({ ...built, note: box })).toThrow(TypeError)
  })

  it('hands back a frozen copy of what it signed, which later changes to the policy do not reach', () => {
    const rank = { min: 80 }
    const policy = { ...built, metricPolicies: { rank } }
    const signedBundle = sign(policy)
    const before = decided(signedBundle)
    // Read through, a maximum of 85 would turn the assertion's rank away
    Object.setPrototypeOf(rank, { max: 85 })

    expect(signedBundle.policy).not.toBe(policy)
    expect(parts(signedBundle.policy).some(part => Array.isArray(part))).toBe(true)
    expect(parts(signedBundle.policy).every(part => Object.isFrozen(part))).toBe(true)
    expect(decided(signedBundle)).toEqual(before)
    expect(before.asObject).toEqual(before.asJson)
  })

  it('keeps a field named __proto__ in the copy it signs', () => {
    const signedBundle = sign({ ...built, metricPolicies: JSON.parse('{"__proto__":{"min":99}}') as object })

    expect(Object.keys(signedBundle.policy.metricPolicies)).toEqual(['__proto__'])
    expect(JSON.stringify(signedBundle.policy.metricPolicies)).toBe('{"__proto__":{"min":99}}')
  })

  it('signs only what it holds: the policy\'s own fields, as JSON writes them', () => {
    let signedCount = 0
    for (const [given, make] of [...refused.map(([label, shape]) => [label, shape] as [string, () => unknown]), ...plain]) {
      let signedBundle: SignedDeploymentBundle
      try {
        signedBundle = sign(make())
      } catch (error) {
        // Only the refusal of what is not plain data is passed over
        if (error instanceof Error && error.message.startsWith('a signed policy must be plain data: ')) continue
        throw error
      }
      signedCount += 1
      expect(JSON.stringify(signedBundle.policy), given).toBe(JSON.stringify(ownFields(make())))
      expect(isDeepStrictEqual(JSON.parse(JSON.stringify(signedBundle)), signedBundle), given).toBe(true)
    }
    expect(signedCount).toBe(plain.length)
  })
})

// The signer reads each of its own options once, so what it checks is what it
// signs and holds, and it returns no bundle that its own verifier turns away
describe("the signer's own options", () => {
  const at = packageAssertion.created_at ?? 0
  const built = bundle().policy
  const otherKey = '66'.repeat(32)
  const pubOf = (key: string) => signEvent({ kind: 1, tags: [], content: '', created_at: 1 }, key).pubkey
  type Options = Parameters<typeof createSignedDeploymentBundle>[1]
  // Options read through getters, each giving its first answer on its first
  // read and its second, where there is one, on any read after
  const readCounted = (fields: Record<string, readonly unknown[]>) => {
    const reads: Record<string, number> = {}
    const options = {}
    for (const [name, answers] of Object.entries(fields)) {
      reads[name] = 0
      Object.defineProperty(options, name, {
        enumerable: true,
        get: () => {
          reads[name] += 1
          return reads[name] === 1 || answers.length === 1 ? answers[0] : answers[1]
        },
      })
    }
    return { options: options as Options, reads }
  }
  const sound = { id: ['gate'], issuedAt: [at], expiresAt: [at + 600], privateKey: [BUNDLE_PUBLISHER_KEY] }

  it('reads each option once', () => {
    const { options, reads } = readCounted(sound)
    createSignedDeploymentBundle(built, options)

    expect(reads).toEqual({ id: 1, issuedAt: 1, expiresAt: 1, privateKey: 1 })
  })

  it('signs and holds the options it checked, with the key it checked', () => {
    const { options } = readCounted({ id: ['gate', 'other'], issuedAt: [at, -5], expiresAt: [at + 600, undefined], privateKey: [BUNDLE_PUBLISHER_KEY, otherKey] })
    const signedBundle = createSignedDeploymentBundle(built, options)
    const verified = verifySignedDeploymentBundle(signedBundle, { now: at, trustedPublishers: [pubOf(BUNDLE_PUBLISHER_KEY)] })

    expect([signedBundle.id, signedBundle.issuedAt, signedBundle.expiresAt, signedBundle.signer]).toEqual(['gate', at, at + 600, pubOf(BUNDLE_PUBLISHER_KEY)])
    expect(verified.valid, verified.errors.join('; ')).toBe(true)
  })

  it('signs a bundle with no expiry, given none or an undefined one, and holds none', () => {
    const signed: SignedDeploymentBundle[] = []
    const sign = () => {
      signed.push(createSignedDeploymentBundle(built, { id: 'gate', issuedAt: at, privateKey: BUNDLE_PUBLISHER_KEY }))
      signed.push(createSignedDeploymentBundle(built, { id: 'gate', issuedAt: at, expiresAt: undefined, privateKey: BUNDLE_PUBLISHER_KEY }))
    }

    expect(sign).not.toThrow()
    expect(signed.map(signedBundle => Object.hasOwn(signedBundle, 'expiresAt'))).toEqual([false, false])
    expect(signed.map(signedBundle => verifySignedDeploymentBundle(signedBundle, { now: at, trustedPublishers: [signedBundle.signer] }).valid)).toEqual([true, true])
  })

  // Zero, the group order, one above it and all ff are hex, but no secret key:
  // each is found before the policy is read, in the curve library's own words
  it.each([
    ['zero', '00'.repeat(32)],
    ['the group order', 'fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141'],
    ['one above the group order', 'fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364142'],
    ['all ff', 'ff'.repeat(32)],
  ])('finds a key of %s, which is no secret key, before it reads the policy', (_given, privateKey) => {
    let policyReads = 0
    const counting = new Proxy({ ...built }, {
      get: (target, name) => {
        policyReads += 1
        return Reflect.get(target, name)
      },
      getOwnPropertyDescriptor: (target, name) => {
        policyReads += 1
        return Reflect.getOwnPropertyDescriptor(target, name)
      },
      ownKeys: target => {
        policyReads += 1
        return Reflect.ownKeys(target)
      },
    })
    let curveSays = ''
    try {
      schnorr.getPublicKey(hexToBytes(privateKey))
    } catch (error) {
      curveSays = (error as Error).message
    }

    expect(curveSays).not.toBe('')
    expect(() => createSignedDeploymentBundle(counting as UseCaseDeploymentPolicy, { id: 'gate', issuedAt: at, privateKey })).toThrow(curveSays)
    expect(policyReads).toBe(0)
  })

  const refused: Array<[string, Record<string, unknown>, string]> = [
    ['an id given as a String object', { id: new String('gate') }, 'id must be non-empty'],
    ['an id given as an object with a trim method', { id: { trim: () => 'gate' } }, 'id must be non-empty'],
    ['an id that is a number', { id: 5 }, 'id must be non-empty'],
    ['an id left out', { id: undefined }, 'id must be non-empty'],
    ['an issue time left out', { issuedAt: undefined }, 'issuedAt must be a non-negative Unix timestamp'],
    ['an expiry of null', { expiresAt: null }, 'expiresAt must be a non-negative Unix timestamp'],
    ['a key given as a String object', { privateKey: new String(BUNDLE_PUBLISHER_KEY) }, 'privateKey must be a 64-character lowercase hex string'],
  ]

  it.each(refused)('refuses %s', (_given, change, message) => {
    const options = { id: 'gate', issuedAt: at, expiresAt: at + 600, privateKey: BUNDLE_PUBLISHER_KEY, ...change } as Options

    expect(() => createSignedDeploymentBundle(built, options)).toThrow(message)
  })

  // A policy that is not plain data, so a fault in the options must be found first
  const notPlain = { ...built, note: () => 1 }
  const faults: Array<[string, Record<string, readonly unknown[]>, string, readonly string[]]> = [
    ['an id', { id: [''] }, 'id must be non-empty', ['issuedAt', 'expiresAt', 'privateKey']],
    ['an issue time', { issuedAt: [-1] }, 'issuedAt must be a non-negative Unix timestamp', ['expiresAt', 'privateKey']],
    ['an expiry', { expiresAt: [at] }, 'expiresAt must be greater than issuedAt', ['privateKey']],
    ['a key', { privateKey: ['zz'] }, 'privateKey must be a 64-character lowercase hex string', []],
  ]

  it.each(faults)('reads no option after %s found at fault, and finds it before the policy is read', (_given, change, message, unread) => {
    const { options, reads } = readCounted({ ...sound, ...change })

    expect(() => createSignedDeploymentBundle(notPlain as UseCaseDeploymentPolicy, options)).toThrow(message)
    expect(unread.map(name => reads[name])).toEqual(unread.map(() => 0))
  })

  // Each option over values a caller can pass: whether the signer signs, and
  // [first answer, answer after]. Where it signs, it holds what it read first,
  // and its own verifier accepts the bundle as given and as JSON.
  const kinds: Array<[string, string, 'signs' | 'refuses', readonly unknown[]]> = [
    ['id', 'a String object', 'refuses', [new String('gate')]],
    ['id', 'an object with a trim method', 'refuses', [{ trim: () => 'gate' }]],
    ['id', 'blank', 'refuses', ['   ']],
    ['id', 'a String object, then a string', 'refuses', [new String('gate'), 'gate']],
    ['id', 'a string, then another', 'signs', ['gate', 'other']],
    ['id', 'a string, then a number', 'signs', ['gate', 5]],
    ['issuedAt', 'left out', 'refuses', [undefined]],
    ['issuedAt', 'left out, then a time', 'refuses', [undefined, at]],
    ['issuedAt', 'null', 'refuses', [null]],
    ['issuedAt', 'a fraction', 'refuses', [at + 0.5]],
    ['issuedAt', 'an unsafe integer', 'refuses', [2 ** 53]],
    ['issuedAt', 'a Number object', 'refuses', [new Number(at)]],
    ['issuedAt', 'a time, then a negative one', 'signs', [at, -5]],
    ['expiresAt', 'left out', 'signs', [undefined]],
    ['expiresAt', 'a string', 'refuses', [String(at + 600)]],
    ['expiresAt', 'a fraction', 'refuses', [at + 600.5]],
    ['expiresAt', 'an unsafe integer', 'refuses', [2 ** 53 + 2]],
    ['expiresAt', 'a time, then none', 'signs', [at + 600, undefined]],
    ['expiresAt', 'a time, then one before the issue time', 'signs', [at + 600, at - 1]],
    ['privateKey', 'upper case', 'refuses', ['ab'.repeat(32).toUpperCase()]],
    ['privateKey', 'a String object, then the key', 'refuses', [new String(BUNDLE_PUBLISHER_KEY), BUNDLE_PUBLISHER_KEY]],
    ['privateKey', 'a key, then another', 'signs', [BUNDLE_PUBLISHER_KEY, otherKey]],
  ]

  it.each(kinds)('given %s as %s, %s', (name, _what, outcome, answers) => {
    const { options } = readCounted({ ...sound, [name]: answers })
    let signedBundle: SignedDeploymentBundle | undefined
    let refusal: unknown
    try {
      signedBundle = createSignedDeploymentBundle(built, options)
    } catch (error) {
      refusal = error
    }

    expect(signedBundle === undefined ? 'refuses' : 'signs', String(refusal)).toBe(outcome)
    if (signedBundle === undefined) return
    const held = signedBundle
    const checked = { id: 'gate', issuedAt: at, expiresAt: at + 600, privateKey: BUNDLE_PUBLISHER_KEY, [name]: answers[0] }
    const verify = (given: SignedDeploymentBundle) => verifySignedDeploymentBundle(given, { now: at, trustedPublishers: [held.signer] })
    const asObject = verify(held)
    const asJson = verify(JSON.parse(JSON.stringify(held)) as SignedDeploymentBundle)

    expect([asObject.valid, asJson.valid], asObject.errors.concat(asJson.errors).join('; ')).toEqual([true, true])
    expect([held.id, held.issuedAt, held.expiresAt, held.signer]).toEqual([checked.id, checked.issuedAt, checked.expiresAt, pubOf(checked.privateKey as string)])
  })
})
