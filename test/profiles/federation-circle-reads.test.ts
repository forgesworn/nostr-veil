import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  FEDERATED_MODERATION_PROFILE,
  RELAY_COMMUNITY_ADMISSION_PROFILE,
  aggregateContributions,
  contributeAssertion,
  createAdmissionChallenge,
  createAdmissionPresentation,
  createDeploymentPolicy,
  createProductionDecisionReport,
  createSignedDeploymentBundle,
  createTrustCircle,
  signEvent,
  validateUseCaseProfileDefinition,
  verifyAdmissionRequest,
  verifyDeploymentPolicy,
  verifyProductionDeployment,
  verifySignedDeploymentBundle,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { EventTemplate, SignedDeploymentBundle, UseCaseDeploymentPolicy, UseCaseProfile } from '../../src/index.js'
import { outcome } from '../held.js'
import type { Outcome } from '../held.js'

// The two federation circle fields are read as every optional field is read:
// one left out reads as left out whatever Object.prototype holds, and the
// builder takes a list of circles as plain data, a proxy over one read through
// its descriptors. Every input is made before Object.prototype is given
// anything, and the call alone runs while it holds a field.

const NOW = 1_778_000_000
const key = (byte: string) => ({ priv: byte.repeat(32), pub: bytesToHex(schnorr.getPublicKey(hexToBytes(byte.repeat(32)))) })
const applicant = key('5a')
const PUBLISHER_KEY = '77'.repeat(32)
const PUBLISHER = key('77').pub
const OPERATOR = key('44')
const groups = [['61', '62', '63'], ['64', '65', '66']].map(bytes => bytes.map(key))
const circles = groups.map(group => createTrustCircle(group.map(member => member.pub), { scope: 'circle.reads' }))
const accepted = circles.map(circle => circle.circleId)
const OTHER = createTrustCircle([key('67').pub, key('68').pub], { scope: 'circle.reads' }).circleId

const events: EventTemplate[] = circles.map((circle, index) => {
  const contributions = groups[index].map(member => contributeAssertion(circle, applicant.pub, { rank: 95 }, member.priv, circle.members.indexOf(member.pub), { proofVersion: 'v2' }))
  return signEvent({ ...aggregateContributions(circle, applicant.pub, contributions, { proofVersion: 'v2' }), created_at: NOW }, PUBLISHER_KEY)
})

const FM = FEDERATED_MODERATION_PROFILE
const perCircle = (value: unknown, profile: UseCaseProfile = FM): UseCaseProfile => ({ ...profile, federation: { ...profile.federation!, minSignersPerCircle: value as number } })
const gate = { acceptedCircleIds: accepted, acceptedPublishers: [PUBLISHER], expectedSubject: applicant.pub, metricPolicies: { rank: { min: 0, max: 100 } }, now: NOW }
const plain = createDeploymentPolicy(FM, gate)
const fields = createDeploymentPolicy(perCircle(3), { ...gate, requiredCircleIds: accepted })
const signing = { expiresAt: NOW + 600, id: 'reads', issuedAt: NOW - 10, privateKey: OPERATOR.priv }
const v1 = createSignedDeploymentBundle(plain, signing)
const v2 = createSignedDeploymentBundle(fields, signing)
const trusted = { now: NOW + 1, trustedPublishers: [OPERATOR.pub] }
const challenge = createAdmissionChallenge({ applicantPubkey: applicant.pub, audience: 'relay.example', issuedAt: NOW, expiresAt: NOW + 60, nonce: 'ab'.repeat(32) })
const presentation = createAdmissionPresentation(challenge, applicant.priv, { createdAt: NOW + 1 })
/** A signature carries randomness, so a bundle is compared without it */
const unsigned = ({ signature: _signature, ...rest }: SignedDeploymentBundle) => rest
const admit = (bundle: SignedDeploymentBundle) => verifyAdmissionRequest(events, bundle, challenge, presentation, { ...trusted, expectedAudience: 'relay.example' })

/** Calls that leave both fields out */
const leftOut: Array<[string, () => unknown]> = [
  ['verifyUseCaseProfile', () => verifyUseCaseProfile(events, FM, { acceptedCircleIds: accepted, now: NOW + 1 })],
  ['validateUseCaseProfileDefinition', () => validateUseCaseProfileDefinition(FM)],
  ['createDeploymentPolicy', () => createDeploymentPolicy(FM, gate)],
  ['createSignedDeploymentBundle', () => unsigned(createSignedDeploymentBundle(plain, signing))],
  ['verifySignedDeploymentBundle', () => verifySignedDeploymentBundle(v1, trusted)],
  ['verifyDeploymentPolicy', () => verifyDeploymentPolicy(events, plain, { now: NOW + 1 })],
  ['verifyProductionDeployment', () => createProductionDecisionReport(verifyProductionDeployment(events, v1, trusted))],
  ['verifyAdmissionRequest', () => admit(v1)],
  ['verifyUseCaseProfile on an event without the required circle', () => verifyUseCaseProfile([events[0]], perCircle(3, { ...FM, federation: { minCircles: 1, requireScope: true } }), { acceptedCircleIds: accepted, now: NOW + 1 })],
]
/** Calls that give both fields */
const given: Array<[string, () => unknown]> = [
  ['verifyUseCaseProfile', () => verifyUseCaseProfile(events, perCircle(3), { acceptedCircleIds: accepted, now: NOW + 1, requiredCircleIds: accepted })],
  ['validateUseCaseProfileDefinition', () => validateUseCaseProfileDefinition(perCircle(3))],
  ['createDeploymentPolicy', () => createDeploymentPolicy(perCircle(3), { ...gate, requiredCircleIds: accepted })],
  ['createSignedDeploymentBundle', () => unsigned(createSignedDeploymentBundle(fields, signing))],
  ['verifySignedDeploymentBundle', () => verifySignedDeploymentBundle(v2, trusted)],
  ['verifyDeploymentPolicy', () => verifyDeploymentPolicy(events, fields, { now: NOW + 1 })],
  ['verifyDeploymentPolicy without a required circle', () => verifyDeploymentPolicy([events[0]], fields, { now: NOW + 1 })],
  ['verifyProductionDeployment', () => createProductionDecisionReport(verifyProductionDeployment(events, v2, trusted))],
  ['verifyAdmissionRequest', () => admit(v2)],
]

function described(name: string, descriptor: PropertyDescriptor, holder: object, run: () => unknown): Outcome {
  if (Object.hasOwn(holder, name)) throw new Error(`already holds ${name}`)
  Object.defineProperty(holder, name, { ...descriptor, configurable: true })
  let result: Outcome
  try {
    result = outcome(run)
  } finally {
    delete (holder as Record<string, unknown>)[name]
  }
  if (Object.hasOwn(holder, name)) throw new Error(`still holds ${name}`)
  return result
}

const names = ['requiredCircleIds', 'minSignersPerCircle']
const kinds: Array<[string, (value: unknown) => PropertyDescriptor]> = [
  ['a field', value => ({ value, enumerable: true, writable: true })],
  ['a field that is not enumerable', value => ({ value, enumerable: false, writable: true })],
  ['a field that cannot be written', value => ({ value, enumerable: true, writable: false })],
  ['an accessor', value => ({ get: () => value, set: () => undefined, enumerable: true })],
]
const values: Array<[string, unknown]> = [
  ['true', true], ['a number', 3], ['another circle', OTHER], ['a list of another circle', [OTHER]], ['an object', { 0: OTHER }], ['a function', () => 3],
]
/** A sweep verifies proofs once for each field it holds, so its time limit grows with the calls it makes, as the use-case loops' do */
const sweepTimeout = (calls: number, held: number) => Math.max(60_000, calls * held * 500)

function differences(calls: Array<[string, () => unknown]>, name: string, holder: object = Object.prototype): string[] {
  const found: string[] = []
  for (const [call, run] of calls) {
    const expected = JSON.stringify(outcome(run))
    for (const [kind, describe] of kinds) {
      for (const [what, value] of values) {
        const held = JSON.stringify(described(name, describe(value), holder, run))
        if (held !== expected) found.push(`${call}, holding ${name} as ${kind} of ${what}: ${held.slice(0, 160)}`)
      }
    }
  }
  return found
}

describe('the federation circle fields while Object.prototype holds one', () => {
  it.each(names)('reads %s left out as left out, in every call that leaves it out', name => {
    expect(differences(leftOut, name)).toEqual([])
  }, sweepTimeout(leftOut.length, kinds.length * values.length))

  it.each(names)('reads %s as given, in every call that gives it', name => {
    expect(differences(given, name)).toEqual([])
  }, sweepTimeout(given.length, kinds.length * values.length))
})

// A profile with no federation: a federation held on Object.prototype, one
// that carries a per-circle number, is not read as the profile's
const ADMISSION = RELAY_COMMUNITY_ADMISSION_PROFILE
const lone = events[0]
const lonePolicy = createDeploymentPolicy(ADMISSION, { ...gate, acceptedCircleIds: [accepted[0]] })
const loneBundle = createSignedDeploymentBundle(lonePolicy, signing)
const noFederation: Array<[string, () => unknown]> = [
  ['the bundle signer', () => unsigned(createSignedDeploymentBundle(lonePolicy, signing))],
  ['the bundle verifier', () => verifySignedDeploymentBundle(loneBundle, trusted)],
  ['the profile verifier', () => verifyUseCaseProfile(lone, ADMISSION, { acceptedCircleIds: [accepted[0]], now: NOW + 1 })],
  ['the policy verifier', () => verifyDeploymentPolicy(lone, lonePolicy, { now: NOW + 1 })],
  ['the production verifier', () => createProductionDecisionReport(verifyProductionDeployment(lone, loneBundle, trusted))],
  ['the definition check', () => validateUseCaseProfileDefinition(ADMISSION)],
]

describe('a profile with no federation, while Object.prototype holds one', () => {
  const federations: Array<[string, unknown]> = [
    ['with a per-circle number', { minCircles: 1, requireScope: true, minSignersPerCircle: 5 }],
    ['with only a per-circle number', { minSignersPerCircle: 5 }],
    ['with a per-circle number that is not one', { minCircles: 2, minSignersPerCircle: 'five' }],
  ]

  it.each(federations)('reads the profile\'s federation left out as left out, holding one %s', (_label, federation) => {
    const found: string[] = []
    for (const [call, run] of noFederation) {
      const expected = JSON.stringify(outcome(run))
      for (const [kind, describe] of kinds) {
        const held = JSON.stringify(described('federation', describe(federation), Object.prototype, run))
        if (held !== expected) found.push(`${call}, holding ${kind}: ${held.slice(0, 160)}`)
      }
    }
    expect(found).toEqual([])
  }, sweepTimeout(noFederation.length, kinds.length))
})

describe('the builder\'s read of the circles a policy requires, while Object.prototype holds a name the plain-data walk reads', () => {
  // Every name the walk, its rules and a property descriptor read by name
  const walkNames = ['value', 'get', 'set', 'writable', 'enumerable', 'configurable', 'problem', 'copy', 'root', 'anyNumber', 'keepUndefinedFields', 'nullPrototype', 'order']
  const heldValues: Array<[string, unknown]> = [['true', true], ['a number', 0], ['a string', 'held'], ['an object', { root: 'held' }], ['a function', () => 1]]
  const plainGate = { ...gate, metricPolicies: {} }
  const inputs: Array<[string, () => unknown]> = [
    ['a plain list', () => [...accepted]],
    ['a proxy over a plain list', () => new Proxy([...accepted], {})],
    ['a list with a gap', () => { const list: string[] = []; list[1] = accepted[1]; return list }],
    ['an entry given through a getter', () => Object.defineProperty([accepted[0]], 0, { enumerable: true, get: () => accepted[1] })],
    ['a Set', () => new Set(accepted)],
    ['a list holding an object', () => [{ id: accepted[0] }]],
  ]
  const build = (requiredCircleIds: unknown) => createDeploymentPolicy(FM, { ...plainGate, requiredCircleIds: requiredCircleIds as string[] })

  it.each(walkNames)('builds or refuses the list as it does otherwise while it holds %s', name => {
    const found: string[] = []
    for (const [what, make] of inputs) {
      const expected = JSON.stringify(outcome(() => build(make())))
      for (const [kind, value] of heldValues) {
        const given = make()
        const held = JSON.stringify(described(name, kinds[0][1](value), Object.prototype, () => build(given)))
        if (held !== expected) found.push(`${what}, holding ${kind}: ${held.slice(0, 160)} where otherwise ${expected.slice(0, 160)}`)
      }
    }
    expect(found).toEqual([])
  }, sweepTimeout(inputs.length, heldValues.length))
})

describe('the circles a policy requires, while a prototype holds an entry at index 0', () => {
  const sparse = (): string[] => {
    const list: string[] = []
    list[1] = accepted[1]
    return list
  }
  const holders = [['Object.prototype', Object.prototype], ['Array.prototype', Array.prototype]] as const

  it.each(holders)('builds no policy from a list with a gap, whatever %s holds at index 0', (_where, holder) => {
    const run = () => createDeploymentPolicy(FM, { ...gate, requiredCircleIds: sparse() })
    const expected = outcome(run)
    expect(expected).toEqual({ throws: 'Error: requiredCircleIds must be plain data: requiredCircleIds has a gap' })
    for (const [, describe] of kinds) expect(described('0', describe(accepted[0]), holder, run)).toEqual(expected)
  })

  // An index field reaches every list a call makes, and JSON writes a gap
  // through it, so what is compared here is what the reads of the required
  // circles decide. The field is held as an ordinary assignment makes it: one
  // that is an accessor, or cannot be written, changes what pushing onto any
  // list does, which is the platform's behaviour.
  const decided = (result: { issues?: ReadonlyArray<{ code: string, path?: string }> }) =>
    (result.issues ?? []).map(issue => `${issue.code} ${issue.path ?? ''}`).filter(line => line.includes('requiredCircleIds'))
  const reads: Array<[string, () => unknown]> = [
    ['the policy verifier, given a list with a gap', () => decided(verifyDeploymentPolicy(events, { ...fields, requiredCircleIds: sparse() }, { now: NOW + 1 }))],
    ['the profile verifier, given a list with a gap', () => decided(verifyUseCaseProfile(events, FM, { acceptedCircleIds: accepted, now: NOW + 1, requiredCircleIds: sparse() }))],
    ['the bundle verifier, on a version 1 bundle', () => verifySignedDeploymentBundle(v1, trusted).valid],
    ['the bundle verifier, on a version 2 bundle', () => verifySignedDeploymentBundle(v2, trusted).valid],
  ]

  it.each(holders)('reads no entry a list does not hold through %s', (_where, holder) => {
    const found: string[] = []
    for (const [call, run] of reads) {
      const expected = JSON.stringify(outcome(run))
      const held = JSON.stringify(described('0', kinds[0][1](accepted[0]), holder, run))
      if (held !== expected) found.push(`${call}: ${held} where otherwise ${expected}`)
    }
    expect(found).toEqual([])
  }, sweepTimeout(reads.length, 1))

  it('reads an entry a list does not hold as naming no circle, in the profile verifier', () => {
    const result = verifyUseCaseProfile(events, FM, { acceptedCircleIds: accepted, now: NOW + 1, requiredCircleIds: sparse() })
    expect(result.issues?.map(issue => `${issue.code} ${issue.path}`)).toStrictEqual(['federation.circle_missing requiredCircleIds[0]'])
  })

  it('refuses a list with a gap in a policy, as a malformed field', () => {
    const result = verifyDeploymentPolicy(events, { ...fields, requiredCircleIds: sparse() }, { now: NOW + 1 })
    expect(result.issues?.map(issue => `${issue.code} ${issue.path}`)).toStrictEqual(['policy.field_invalid requiredCircleIds'])
  })
})

describe('the federation circle fields given through a proxy', () => {
  const outcomes = (make: () => unknown, run: (value: unknown) => unknown) => JSON.stringify(outcome(() => run(make())))

  it('builds the same policy from a proxy over a plain list of circles', () => {
    const run = (requiredCircleIds: unknown) => createDeploymentPolicy(FM, { ...gate, requiredCircleIds: requiredCircleIds as string[] })
    expect(outcomes(() => new Proxy([...accepted], {}), run)).toBe(outcomes(() => [...accepted], run))
  })

  it('reads a proxy\'s list through its descriptors, not through what its get trap answers', () => {
    const answering = new Proxy([] as string[], { get: (target, name) => (name === '0' ? accepted[0] : name === 'length' ? 1 : Reflect.get(target, name)) })
    expect(() => createDeploymentPolicy(FM, { ...gate, requiredCircleIds: answering })).toThrow('requiredCircleIds must be a list of at least one circle id')
  })

  it('signs the same version and policy from a proxy over a plain policy', () => {
    const run = (policy: unknown) => unsigned(createSignedDeploymentBundle(policy as UseCaseDeploymentPolicy, signing))
    expect(outcomes(() => new Proxy(JSON.parse(JSON.stringify(fields)), {}), run)).toBe(outcomes(() => JSON.parse(JSON.stringify(fields)), run))
  })

  it('chooses the bundle version from the fields on the signed copy', () => {
    const plain = createDeploymentPolicy(FM, gate)
    const policy = new Proxy(plain, {
      get(target, name, receiver) {
        return name === 'requiredCircleIds' ? accepted : Reflect.get(target, name, receiver)
      },
    })
    const bundle = createSignedDeploymentBundle(policy, signing)
    expect(bundle.version).toBe(1)
    expect(bundle.policy).not.toHaveProperty('requiredCircleIds')
  })

  it('verifies the same from a proxy over a plain policy, and over a plain profile', () => {
    const viaPolicy = (policy: unknown) => verifyDeploymentPolicy([events[0]], policy as UseCaseDeploymentPolicy, { now: NOW + 1 })
    expect(outcomes(() => new Proxy(JSON.parse(JSON.stringify(fields)), {}), viaPolicy)).toBe(outcomes(() => JSON.parse(JSON.stringify(fields)), viaPolicy))
    const viaProfile = (profile: unknown) => verifyUseCaseProfile(events, profile as UseCaseProfile, { acceptedCircleIds: accepted, now: NOW + 1 })
    const profile = () => perCircle(4)
    expect(outcomes(() => new Proxy(profile(), {}), viaProfile)).toBe(outcomes(profile, viaProfile))
  })

  it('reads a required list given to the profile verifier as a Set as given', () => {
    const result = verifyUseCaseProfile([events[0]], { ...FM, minDistinctSigners: 3, federation: { minCircles: 1, requireScope: true } }, { acceptedCircleIds: accepted, now: NOW + 1, requiredCircleIds: new Set(accepted) })
    expect(result.issues?.map(issue => `${issue.code} ${issue.path}`)).toStrictEqual(['federation.circle_missing requiredCircleIds[1]'])
  })

  it('holds to its check a per-circle number that a getter answers differently each time it is read', () => {
    const answers = [3, 'three']
    const federation = Object.defineProperty({ ...FM.federation! }, 'minSignersPerCircle', { enumerable: true, get: () => answers.shift() ?? 'three' })
    const result = verifyUseCaseProfile(events, { ...FM, federation } as UseCaseProfile, { acceptedCircleIds: accepted, now: NOW + 1 })
    expect(result.issues?.map(issue => `${issue.code} ${issue.path}`)).toStrictEqual(['profile.field_invalid profile.federation.minSignersPerCircle'])
  })

  it.each<[string, unknown]>([
    ['a Map', new Map([[0, 3]])], ['a Set', new Set([3])], ['a class instance', new (class Count { valueOf() { return 3 } })()], ['a boxed number', Object(3)],
  ])('refuses a per-circle number given as %s, as the policy builder refuses a field of the wrong type', (_label, value) => {
    expect(() => createDeploymentPolicy(perCircle(value), gate)).toThrow('profile.federation.minSignersPerCircle must be a positive integer')
  })
})
