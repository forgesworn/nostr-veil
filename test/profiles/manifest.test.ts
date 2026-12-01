import { describe, expect, it } from 'vitest'
import { assertion as packageAssertion } from '../../examples/use-cases/release-package-maintainer-reputation.js'
import {
  RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE,
  computeCircleId,
  createCircleManifest,
  createDeploymentPolicy,
  verifyCircleManifest,
  verifyDeploymentPolicy,
} from '../../src/index.js'
import type { CircleManifest, EventTemplate } from '../../src/index.js'

function ring(event: EventTemplate): string[] {
  const members = event.tags.find(tag => tag[0] === 'veil-ring')?.slice(1)
  if (members === undefined) throw new Error('missing veil-ring')
  return members
}

function tagValue(event: EventTemplate, name: string): string {
  const value = event.tags.find(tag => tag[0] === name)?.[1]
  if (value === undefined) throw new Error(`missing ${name}`)
  return value
}

function manifest(overrides: Partial<CircleManifest> = {}): CircleManifest {
  return {
    ...createCircleManifest({
      issuedAt: packageAssertion.created_at ?? 0,
      expiresAt: (packageAssertion.created_at ?? 0) + 600,
      members: ring(packageAssertion),
      name: 'Package reviewers',
      profileIds: [RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE.id],
      purpose: 'Review package releases',
    }),
    ...overrides,
  }
}

describe('circle manifests', () => {
  it('creates a canonical manifest from ring members', () => {
    const created = manifest()

    expect(created.version).toBe(1)
    expect(created.members).toEqual([...ring(packageAssertion)].sort())
    expect(created.circleId).toBe(computeCircleId(ring(packageAssertion)))
    expect(verifyCircleManifest(created, {
      now: packageAssertion.created_at,
      profileId: RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE.id,
    }).valid).toBe(true)
  })

  it('rejects altered members, wrong profiles, expiry, revocation, and supersession', () => {
    const base = manifest()
    const alteredMembers = {
      ...base,
      members: ['f'.repeat(64), ...base.members.slice(1)].sort(),
    }
    const wrongProfile = verifyCircleManifest(base, {
      now: packageAssertion.created_at,
      profileId: 'relay-service-reputation',
    })
    const expired = verifyCircleManifest(base, {
      now: (base.expiresAt ?? 0) + 1,
      profileId: RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE.id,
    })
    const revoked = verifyCircleManifest({ ...base, status: 'revoked' }, {
      now: packageAssertion.created_at,
      profileId: RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE.id,
    })
    const superseded = verifyCircleManifest({ ...base, status: 'superseded' }, {
      now: packageAssertion.created_at,
      profileId: RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE.id,
    })

    expect(verifyCircleManifest(alteredMembers, {
      now: packageAssertion.created_at,
      profileId: RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE.id,
    }).errors.join('; ')).toContain('circleId does not match')
    expect(wrongProfile.errors.join('; ')).toContain('does not allow profile')
    expect(expired.errors.join('; ')).toContain('expired')
    expect(revoked.errors.join('; ')).toContain('revoked')
    expect(superseded.errors.join('; ')).toContain('superseded')
  })

  it('rejects expired manifests when no now is supplied (fail closed)', () => {
    const result = verifyCircleManifest(manifest())

    expect(result.valid).toBe(false)
    expect(result.errors.join('; ')).toContain('manifest is expired')
  })

  it('lets deployment policies use manifests instead of raw circle ids', () => {
    const circleManifest = manifest()
    const policy = createDeploymentPolicy(RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE, {
      circleManifests: [circleManifest],
      expectedSubject: tagValue(packageAssertion, 'd'),
      metricPolicies: {
        rank: { required: true, min: 80, max: 100, integer: true },
      },
      now: packageAssertion.created_at,
      rejectUnknownMetrics: true,
    })

    const accepted = verifyDeploymentPolicy(packageAssertion, policy, { now: packageAssertion.created_at })
    const expired = verifyDeploymentPolicy(packageAssertion, policy, { now: (circleManifest.expiresAt ?? 0) + 1 })

    expect(accepted.valid, accepted.errors.join('; ')).toBe(true)
    expect(expired.valid).toBe(false)
    expect(expired.errors.join('; ')).toContain('manifest is expired')
    expect(expired.errors.join('; ')).toContain('no accepted circle IDs')
  })

  it('rejects superseded raw circle ids when a manifest names the replacement', () => {
    const oldCircleId = computeCircleId(ring(packageAssertion))
    const replacement = createCircleManifest({
      issuedAt: packageAssertion.created_at ?? 0,
      members: [...ring(packageAssertion).slice(0, -1), 'f'.repeat(64)],
      name: 'Replacement package reviewers',
      profileIds: [RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE.id],
      purpose: 'Replacement review circle',
      supersedes: [oldCircleId],
    })
    const policy = createDeploymentPolicy(RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE, {
      acceptedCircleIds: [oldCircleId],
      circleManifests: [replacement],
      expectedSubject: tagValue(packageAssertion, 'd'),
      now: packageAssertion.created_at,
    })
    const historicalPolicy = createDeploymentPolicy(RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE, {
      acceptedCircleIds: [oldCircleId],
      allowSupersededCircleIds: true,
      circleManifests: [replacement],
      expectedSubject: tagValue(packageAssertion, 'd'),
      now: packageAssertion.created_at,
    })

    const result = verifyDeploymentPolicy(packageAssertion, policy, { now: packageAssertion.created_at })
    const historical = verifyDeploymentPolicy(packageAssertion, historicalPolicy, { now: packageAssertion.created_at })

    expect(result.valid).toBe(false)
    expect(result.supersededCircleIds).toContain(oldCircleId)
    expect(result.errors.join('; ')).toContain('circle is not accepted')
    expect(historical.valid, historical.errors.join('; ')).toBe(true)
  })
})

// The manifest builder returns no manifest that its own verifier turns away:
// what it reads of each option is of the type the verifier reads
describe("the manifest builder's own options", () => {
  const at = packageAssertion.created_at ?? 0
  const members = ring(packageAssertion)
  const profileId = RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE.id
  const revoked = 'cd'.repeat(32)
  const superseded = 'ef'.repeat(32)
  const sound = {
    issuedAt: at,
    expiresAt: at + 600,
    members,
    name: 'Package reviewers',
    profileIds: [profileId],
    purpose: 'Review package releases',
    revokedCircleIds: [revoked],
    supersedes: [superseded],
  }
  type Options = Parameters<typeof createCircleManifest>[0]
  // Left out of the options altogether, where undefined is an own undefined
  const leftOut = Symbol('left out')
  const withOption = (name: string, value: unknown): Options => {
    const options: Record<string, unknown> = { ...sound, [name]: value }
    if (value === leftOut) delete options[name]
    return options as Options
  }
  function* none(): Generator<string> {}
  const spent = (): Generator<string> => {
    const generator = none()
    ;[...generator]
    return generator
  }
  const holed = (list: readonly string[], index: number): string[] => {
    const copy = [...list]
    delete copy[index]
    return copy
  }

  // Each option over values a caller can pass, and whether the builder builds
  const kinds: Array<[string, string, 'builds' | 'refuses', unknown]> = [
    ['name', 'a String object', 'refuses', new String('Package reviewers')],
    ['name', 'an object with a trim method', 'refuses', { trim: () => 'Package reviewers' }],
    ['name', 'blank', 'refuses', '   '],
    ['name', 'null', 'refuses', null],
    ['name', 'left out', 'refuses', leftOut],
    ['name', 'an own undefined', 'refuses', undefined],
    ['name', 'a number', 'refuses', 5],
    ['purpose', 'a String object', 'refuses', new String('Review package releases')],
    ['purpose', 'an object with a trim method', 'refuses', { trim: () => 'Review package releases' }],
    ['profileIds', 'an entry as a String object', 'refuses', [new String(profileId)]],
    ['profileIds', 'an entry as an object with a trim method', 'refuses', [{ trim: () => profileId }]],
    ['profileIds', 'a list with a hole', 'refuses', holed([profileId, 'other-profile'], 1)],
    ['profileIds', 'a blank entry', 'refuses', ['  ']],
    ['profileIds', 'a duplicate entry', 'refuses', [profileId, profileId]],
    ['profileIds', 'a list whose length reads otherwise the second time', 'builds', (() => {
      let reads = 0
      return new Proxy([profileId], { get: (target, name) => (name === 'length' ? (reads++ === 0 ? 1 : 0) : Reflect.get(target, name)) })
    })()],
    ['profileIds', 'a Set', 'refuses', new Set([profileId])],
    // 0.44.1 read this through its own map; it is not a list
    ['profileIds', 'a list-like object with a map of its own', 'refuses', { 0: profileId, length: 1, map: Array.prototype.map }],
    ['profileIds', 'left out', 'refuses', leftOut],
    ['members', 'an entry as a String object', 'refuses', [new String(members[0]), ...members.slice(1)]],
    ['members', 'an entry whose toString gives hex', 'refuses', [{ toString: () => members[0] }, ...members.slice(1)]],
    ['members', 'a list with a hole', 'refuses', holed(members, 1)],
    ['members', 'a Set', 'builds', new Set(members)],
    ['members', 'an empty Set', 'refuses', new Set<string>()],
    ['members', 'an empty Map', 'refuses', new Map()],
    ['members', 'a spent generator', 'refuses', spent()],
    ['revokedCircleIds', 'an entry as a String object', 'refuses', [new String(revoked)]],
    ['revokedCircleIds', 'an entry whose toString gives hex', 'refuses', [{ toString: () => revoked }]],
    ['revokedCircleIds', 'left out', 'builds', leftOut],
    ['revokedCircleIds', 'a Set of one', 'builds', new Set([revoked])],
    ['revokedCircleIds', 'an empty Set', 'builds', new Set<string>()],
    ['revokedCircleIds', 'a spent generator', 'builds', spent()],
    ['revokedCircleIds', 'a generator', 'builds', (function* () { yield revoked })()],
    ['supersedes', 'an entry as a String object', 'refuses', [new String(superseded)]],
    ['supersedes', 'a Set of one', 'builds', new Set([superseded])],
    ['supersedes', 'an empty Set', 'builds', new Set<string>()],
    ['issuedAt', 'left out', 'refuses', leftOut],
    ['issuedAt', 'an own undefined', 'refuses', undefined],
    ['issuedAt', 'null', 'refuses', null],
    ['issuedAt', 'a fraction', 'refuses', at + 0.5],
    ['issuedAt', 'an unsafe integer', 'refuses', 2 ** 53],
    ['issuedAt', 'a Number object', 'refuses', new Number(at)],
    ['expiresAt', 'left out', 'builds', leftOut],
    ['expiresAt', 'an own undefined', 'builds', undefined],
    ['expiresAt', 'null', 'refuses', null],
    ['expiresAt', 'a fraction', 'refuses', at + 600.5],
    ['expiresAt', 'an unsafe integer', 'refuses', 2 ** 53 + 2],
  ]

  it.each(kinds)('given %s as %s, %s', (name, _what, outcome, value) => {
    let created: CircleManifest | undefined
    let refusal: unknown
    try {
      created = createCircleManifest(withOption(name, value))
    } catch (error) {
      refusal = error
    }

    expect(created === undefined ? 'refuses' : 'builds', String(refusal)).toBe(outcome)
    if (created === undefined) return
    const held = created
    const verified = [held, JSON.parse(JSON.stringify(held)) as CircleManifest].map(given => verifyCircleManifest(given, { now: at }))

    expect(verified.map(result => result.valid), verified.flatMap(result => result.errors).join('; ')).toEqual([true, true])
    expect(() => createDeploymentPolicy(RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE, {
      circleManifests: [held],
      expectedSubject: tagValue(packageAssertion, 'd'),
      now: at,
    })).not.toThrow()
  })

  it('reads no expiry once the issue time is found missing', () => {
    let expiryReads = 0
    const options: Record<string, unknown> = { ...sound }
    delete options.issuedAt
    Object.defineProperty(options, 'expiresAt', {
      enumerable: true,
      get: () => {
        expiryReads += 1
        return at + 600
      },
    })

    expect(() => createCircleManifest(options as Options)).toThrow('issuedAt must be a non-negative Unix timestamp')
    expect(expiryReads).toBe(0)
  })

  const refused: Array<[string, string, unknown, string | RegExp]> = [
    ['a name given as a String object', 'name', new String('Package reviewers'), 'name must be a string'],
    ['a purpose given as an object with a trim method', 'purpose', { trim: () => 'Review package releases' }, 'purpose must be a string'],
    ['a profile id given as a String object', 'profileIds', [new String(profileId)], 'profileIds[0] must be a string'],
    ['a list of profile ids with a hole', 'profileIds', holed([profileId, 'other-profile'], 1), 'profileIds[1] must be a string'],
    ['profile ids given as a Set', 'profileIds', new Set([profileId]), 'profileIds must be a list'],
    ['a member given as a String object', 'members', [new String(members[0]), ...members.slice(1)], /^members\[\d+\] must be a 64-character lowercase hex string$/u],
    ['a revoked circle given as a String object', 'revokedCircleIds', [new String(revoked)], 'revokedCircleIds[0] must be a 64-character lowercase hex string'],
    ['an issue time left out', 'issuedAt', leftOut, 'issuedAt must be a non-negative Unix timestamp'],
    ['a name given as a number', 'name', 5, 'name must be a string'],
    ['members given as an empty Set', 'members', new Set<string>(), 'members must contain at least one value'],
  ]

  it.each(refused)('refuses %s', (_given, name, value, message) => {
    expect(() => createCircleManifest(withOption(name, value))).toThrow(message)
  })

  // 0.44.2 copied each list by spreading it, so one with no iterator method to
  // call threw "values is not iterable". 0.44.1 read one whose length was 0 as
  // empty, and so it is read again. A list that can be iterated is copied as
  // 0.44.2 copied it, and every other error is 0.44.2's.
  const readAsEmpty: Array<[string, () => unknown]> = [
    ['{ length: 0 }', () => ({ length: 0 })],
    ['a frozen { length: 0 }', () => Object.freeze({ length: 0 })],
    ['{ length: -0 }', () => ({ length: -0 })],
    ['{ length: 0 } with an element beyond its length', () => ({ length: 0, 0: revoked })],
    ['a proxy over { length: 0 }', () => new Proxy({ length: 0 }, {})],
    ['an object whose length is a getter of 0', () => ({ get length() { return 0 } })],
    ['an object inheriting a length of 0', () => Object.create({ length: 0 }) as object],
    ['a class instance whose length is a getter of 0', () => new (class { get length() { return 0 } })()],
    ['a function of no arguments', () => function none() { /* no arguments */ }],
    ['{ length: 0 } whose iterator method is null', () => ({ length: 0, [Symbol.iterator]: null })],
    ['{ length: 0 } whose iterator method is not a function', () => ({ length: 0, [Symbol.iterator]: 5 })],
  ]

  it.each(readAsEmpty)('leaves revoked and superseded circles given as %s out, as 0.44.1 did', (_what, make) => {
    let created: CircleManifest | undefined
    expect(() => { created = createCircleManifest({ ...sound, revokedCircleIds: make(), supersedes: make() } as Options) }).not.toThrow()

    expect(created?.revokedCircleIds).toBeUndefined()
    expect(created?.supersedes).toBeUndefined()
    expect(verifyCircleManifest(created as CircleManifest, { now: at }).valid).toBe(true)
  })

  it.each(readAsEmpty)('refuses members given as %s as empty, as 0.44.1 did', (_what, make) => {
    expect(() => createCircleManifest(withOption('members', make()))).toThrow(/^members must contain at least one value$/)
  })

  const yields = (values: readonly string[]): Array<[string, () => unknown]> => [
    ['an object with an own length of 0 and an iterator', () => ({ length: 0, *[Symbol.iterator]() { yield* values } })],
    ['an empty list with an iterator of its own', () => Object.assign([] as string[], { *[Symbol.iterator]() { yield* values } })],
    ['a proxy over a list whose length descriptor says 0', () => new Proxy([...values], {
      getOwnPropertyDescriptor: (target, name) => (name === 'length'
        ? { value: 0, writable: true, enumerable: false, configurable: false }
        : Reflect.getOwnPropertyDescriptor(target, name)),
    })],
    ['a proxy over { length: 0 } iterable only through its get trap', () => new Proxy({ length: 0 }, {
      get: (target, name, receiver) => (name === Symbol.iterator ? function* () { yield* values } : Reflect.get(target, name, receiver)),
    })],
    ['a proxy over a list whose has trap throws', () => new Proxy([...values], { has: () => { throw new Error('has trap') } })],
  ]

  it.each([
    ...yields([revoked]).map(([what, make]) => ['revokedCircleIds', what, make, [revoked]] as const),
    ...yields([superseded]).map(([what, make]) => ['supersedes', what, make, [superseded]] as const),
    ...yields(members).map(([what, make]) => ['members', what, make, [...members].sort()] as const),
  ])('copies %s given as %s by iterating it, as 0.44.2 did', (name, _what, make, held) => {
    let created: CircleManifest | undefined
    expect(() => { created = createCircleManifest(withOption(name, make())) }).not.toThrow()

    expect((created as unknown as Record<string, unknown>)[name]).toEqual(held)
  })

  it.each([
    ['revokedCircleIds', '{ length: 1 }', () => ({ length: 1 }), 'values is not iterable'],
    ['revokedCircleIds', '{ length: -1 }', () => ({ length: -1 }), 'values is not iterable'],
    ['revokedCircleIds', "{ length: '' }", () => ({ length: '' }), 'values is not iterable'],
    ['revokedCircleIds', "{ length: '0' }", () => ({ length: '0' }), 'values is not iterable'],
    ['supersedes', 'a number', () => 5, 'values is not iterable'],
    ['members', 'a function of one argument', () => (value: unknown) => value, 'values is not iterable'],
    ['members', 'undefined', () => undefined, 'values is not iterable'],
    ['members', 'null', () => null, 'values is not iterable'],
    ['revokedCircleIds', 'an iterator method giving 5', () => ({ [Symbol.iterator]: () => 5 }), 'Result of the Symbol.iterator method is not an object'],
    ['revokedCircleIds', '{ length: 0 } whose iterator has no next', () => ({ length: 0, [Symbol.iterator]: () => ({}) }), 'values is not iterable'],
    ['revokedCircleIds', 'an iterator whose next gives 5', () => ({ [Symbol.iterator]: () => ({ next: () => 5 }) }), 'Iterator result 5 is not an object'],
    ['revokedCircleIds', 'a revoked proxy', () => {
      const { proxy, revoke } = Proxy.revocable([revoked], {})
      revoke()
      return proxy
    }, "Cannot perform 'get' on a proxy that has been revoked"],
    ['revokedCircleIds', 'an object whose length getter throws', () => ({ get length() { throw new RangeError('length getter') } }), 'values is not iterable'],
    ['members', 'an object whose length getter throws', () => ({ get length() { throw new RangeError('length getter') } }), 'values is not iterable'],
    ['supersedes', 'a proxy whose get trap for length throws', () => new Proxy({}, {
      get: (target, name, receiver) => {
        if (name === 'length') throw new Error('length trap')
        return Reflect.get(target, name, receiver)
      },
    }), 'values is not iterable'],
  ] as Array<[string, string, () => unknown, string]>)('refuses %s given as %s with the error 0.44.2 gave', (name, _what, make, message) => {
    let thrown: unknown
    try {
      createCircleManifest(withOption(name, make()))
    } catch (error) {
      thrown = error
    }

    expect(thrown).toBeInstanceOf(message === 'values is not iterable' || message.startsWith('Result of') || message.startsWith('Iterator result') || message.startsWith('Cannot perform') ? TypeError : Error)
    expect((thrown as Error).message).toBe(message)
  })

  it.each([
    ['an iterator method whose own call, apply and bind throw', (values: readonly string[]) => {
      const method = function* () { yield* values }
      for (const name of ['call', 'apply', 'bind']) Object.defineProperty(method, name, { value: () => { throw new Error(`own ${name} read`) } })
      return { [Symbol.iterator]: method }
    }],
    ['an iterator method that takes no arguments', (values: readonly string[]) => ({
      *[Symbol.iterator](...given: unknown[]) {
        if (given.length > 0) throw new Error('given arguments')
        yield* values
      },
    })],
  ] as Array<[string, (values: readonly string[]) => unknown]>)('copies a list with %s, calling it as 0.44.2 did', (_what, make) => {
    let created: CircleManifest | undefined
    expect(() => { created = createCircleManifest({ ...sound, revokedCircleIds: make([revoked]) } as Options) }).not.toThrow()

    expect(created?.revokedCircleIds).toEqual([revoked])
  })

  it('reads the iterator method of a list once', () => {
    const reads: PropertyKey[] = []
    const revokedCircleIds = new Proxy([revoked], { get: (target, name, receiver) => { reads.push(name); return Reflect.get(target, name, receiver) } })
    createCircleManifest({ ...sound, revokedCircleIds } as Options)

    expect(reads.filter(name => name === Symbol.iterator)).toHaveLength(1)
  })

  it('refuses a list whose iterator method appears only when read again, as 0.44.2 read it once', () => {
    let reads = 0
    const revokedCircleIds = {
      length: 1,
      get [Symbol.iterator]() {
        reads += 1
        return reads === 1 ? undefined : function* () { yield revoked }
      },
    }

    expect(() => createCircleManifest({ ...sound, revokedCircleIds } as unknown as Options)).toThrow('values is not iterable')
    expect(reads).toBe(1)
  })

  it('reads the length of a list it cannot iterate once', () => {
    let reads = 0
    const revokedCircleIds = { get length() { reads += 1; return 0 } }
    expect(() => createCircleManifest({ ...sound, revokedCircleIds } as Options)).not.toThrow()

    expect(reads).toBe(1)
  })
})
