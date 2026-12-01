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
})
