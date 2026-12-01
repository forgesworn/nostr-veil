import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { lsagSign, ValidationError } from '@forgesworn/ring-sig'
import { canonicalMessage, canonicalMessageV2, createTrustCircle, electionId, electionIdV2 } from '../../src/proof/circle.js'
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
import type { Contribution, ProofContext } from '../../src/proof/types.js'

const privKeys = ['11', '22', '33', '66'].map(byte => byte.repeat(32))
const pubKeys = privKeys.map(key => bytesToHex(schnorr.getPublicKey(hexToBytes(key))))
const circle = createTrustCircle(pubKeys)
const subject = 'dd'.repeat(32)
const eventId = 'e1'.repeat(32)
const address = `30023:${'aa'.repeat(32)}:paper-1`
const identifier = 'https://example.com'
const at = (member: number): number => circle.members.indexOf(pubKeys[member])
const metrics = { rank: 50 }
const REFUSED = 'proofVersion must be v1 or v2'

/** A signer that holds the first member's key, recording what it is asked to sign. */
function signer(seen: LsagSignRequest[] = []): LsagSigner {
  return {
    lsagSign(request) {
      seen.push(request)
      return lsagSign(request.message, request.ring, request.signerIndex, privKeys[0], request.electionId)
    },
  }
}

type Context = Required<Pick<ProofContext, 'kind' | 'subjectTag' | 'subjectTagValue'>>
interface Point {
  name: string
  /** The version each helper signs when none is given */
  byDefault: 'v1' | 'v2'
  /** What a v2 signature from it binds */
  context: Context
  /** The d-tag subject it signs */
  signs: string
  contribute: (options: object) => Contribution | Promise<Contribution>
}

const points: Point[] = [
  { name: 'contributeAssertion', byDefault: 'v1', context: { kind: 30382, subjectTag: 'p', subjectTagValue: subject }, signs: subject, contribute: options => contributeAssertion(circle, subject, metrics, privKeys[0], at(0), options) },
  { name: 'contributeAssertionAsync', byDefault: 'v1', context: { kind: 30382, subjectTag: 'p', subjectTagValue: subject }, signs: subject, contribute: options => contributeAssertionAsync(circle, subject, metrics, signer(), at(0), options) },
  { name: 'contributeEventAssertion', byDefault: 'v2', context: { kind: 30383, subjectTag: 'e', subjectTagValue: eventId }, signs: eventId, contribute: options => contributeEventAssertion(circle, eventId, metrics, privKeys[0], at(0), options) },
  { name: 'contributeEventAssertionAsync', byDefault: 'v2', context: { kind: 30383, subjectTag: 'e', subjectTagValue: eventId }, signs: eventId, contribute: options => contributeEventAssertionAsync(circle, eventId, metrics, signer(), at(0), options) },
  { name: 'contributeAddressableAssertion', byDefault: 'v2', context: { kind: 30384, subjectTag: 'a', subjectTagValue: address }, signs: address, contribute: options => contributeAddressableAssertion(circle, address, metrics, privKeys[0], at(0), options) },
  { name: 'contributeAddressableAssertionAsync', byDefault: 'v2', context: { kind: 30384, subjectTag: 'a', subjectTagValue: address }, signs: address, contribute: options => contributeAddressableAssertionAsync(circle, address, metrics, signer(), at(0), options) },
  { name: 'contributeIdentifierAssertion', byDefault: 'v2', context: { kind: 30385, subjectTag: 'k', subjectTagValue: 'web' }, signs: identifier, contribute: options => contributeIdentifierAssertion(circle, identifier, 'web', metrics, privKeys[0], at(0), options) },
  { name: 'contributeIdentifierAssertionAsync', byDefault: 'v2', context: { kind: 30385, subjectTag: 'k', subjectTagValue: 'web' }, signs: identifier, contribute: options => contributeIdentifierAssertionAsync(circle, identifier, 'web', metrics, signer(), at(0), options) },
]

/** The proofVersion options each helper reads as a version, and the version each signs */
const read: Array<[string, () => object, 'v1' | 'v2' | 'default']> = [
  ['left out', () => ({}), 'default'],
  ['an own undefined', () => ({ proofVersion: undefined }), 'default'],
  ['null', () => ({ proofVersion: null }), 'default'],
  ["'v1'", () => ({ proofVersion: 'v1' }), 'v1'],
  ["'v2'", () => ({ proofVersion: 'v2' }), 'v2'],
]

/** Every other value: 0.44.3 signed the helper's default for each, whatever it named */
const refused: Array<[string, unknown]> = [
  ["'V2'", 'V2'], ["'V1'", 'V1'], ["'v3'", 'v3'], ["''", ''], ["' v2'", ' v2'], ['2', 2], ["'2'", '2'], ['1', 1], ["'1'", '1'],
  ["a String object 'v2'", new String('v2')], ["a String object 'v1'", new String('v1')], ['true', true], ['{}', {}], ["['v2']", ['v2']],
]

/** How a contribution ends: what it signed, or the message it was refused with */
async function outcome(contribute: () => Contribution | Promise<Contribution>): Promise<Contribution | string> {
  try {
    return await contribute()
  } catch (error) {
    return (error as Error).message
  }
}

describe('the proofVersion a contribute helper reads', () => {
  it.each(points.flatMap(point => read.map(([what, options, version]) => [point.name, what, point, options, version] as const)))(
    '%s signs %s as before',
    async (_name, _what, point, options, version) => {
      const signs = version === 'default' ? point.byDefault : version
      const scope = circle.scope ?? circle.circleId
      const result = await outcome(() => point.contribute(options()))

      expect(typeof result === 'string' ? result : 'signed').toBe('signed')
      const signature = (result as Contribution).signature
      expect(signature.message).toBe(signs === 'v2'
        ? canonicalMessageV2(circle.circleId, point.signs, metrics, point.context)
        : canonicalMessage(circle.circleId, point.signs, metrics))
      expect(signature.electionId).toBe(signs === 'v2'
        ? electionIdV2(scope, point.signs, point.context)
        : electionId(scope, point.signs))
    },
  )

  it.each(points.flatMap(point => refused.map(([what, value]) => [point.name, what, point, value] as const)))(
    '%s refuses %s',
    async (_name, _what, point, value) => {
      expect(await outcome(() => point.contribute({ proofVersion: value }))).toBe(REFUSED)
    },
  )

  it.each([
    ['contributeAssertionAsync', (seen: LsagSignRequest[]) => contributeAssertionAsync(circle, subject, metrics, signer(seen), at(0), { proofVersion: 'V2' as 'v2' })],
    ['contributeEventAssertionAsync', (seen: LsagSignRequest[]) => contributeEventAssertionAsync(circle, eventId, metrics, signer(seen), at(0), { proofVersion: 'V1' as 'v1' })],
    ['contributeAddressableAssertionAsync', (seen: LsagSignRequest[]) => contributeAddressableAssertionAsync(circle, address, metrics, signer(seen), at(0), { proofVersion: 2 as unknown as 'v2' })],
    ['contributeIdentifierAssertionAsync', (seen: LsagSignRequest[]) => contributeIdentifierAssertionAsync(circle, identifier, 'web', metrics, signer(seen), at(0), { proofVersion: 'v3' as 'v2' })],
  ])('%s refuses it before asking the signer', async (_name, contribute) => {
    const seen: LsagSignRequest[] = []

    expect(await outcome(() => contribute(seen))).toBe(REFUSED)
    expect(seen).toEqual([])
  })

  // The version decides what is checked next, so it is checked where it is read
  it('names the version before a reserved metric name, which it read first', () => {
    expect(() => contributeAssertion(circle, subject, { d: 1 }, privKeys[0], at(0), { proofVersion: 'V2' as 'v2' })).toThrow(REFUSED)
    expect(() => contributeEventAssertion(circle, eventId, { d: 1 }, privKeys[0], at(0), { proofVersion: 'V1' as 'v1' })).toThrow(REFUSED)
  })

  it('still names a member contributing about themselves first', () => {
    expect(() => contributeAssertion(circle, pubKeys[0], metrics, privKeys[0], at(0), { proofVersion: 'V2' as 'v2' }))
      .toThrow('A circle member cannot contribute to an assertion about themselves')
  })

  it('refuses it with the error the other contribute checks throw', () => {
    expect(() => contributeAssertion(circle, subject, metrics, privKeys[0], at(0), { proofVersion: 'V2' as 'v2' })).toThrow(ValidationError)
  })

  it('still names a metrics value that is not an object first, in contributeAssertion', () => {
    expect(() => contributeAssertion(circle, subject, null as unknown as Record<string, number>, privKeys[0], at(0), { proofVersion: 'V2' as 'v2' }))
      .toThrow('metrics must be an object')
  })

  it('names the version first in the typed helpers, before the metrics', () => {
    expect(() => contributeEventAssertion(circle, eventId, null as unknown as Record<string, number>, privKeys[0], at(0), { proofVersion: 'V1' as 'v1' }))
      .toThrow(REFUSED)
  })

  it('still names a member contributing about themselves first, in contributeAssertionAsync', async () => {
    expect(await outcome(() => contributeAssertionAsync(circle, pubKeys[0], metrics, signer(), at(0), { proofVersion: 'V2' as 'v2' })))
      .toBe('A circle member cannot contribute to an assertion about themselves')
  })

  it('reads a version it inherits, as before', () => {
    const contribution = contributeAssertion(circle, subject, metrics, privKeys[0], at(0), Object.create({ proofVersion: 'v2' }) as object)

    expect(contribution.signature.message).toBe(canonicalMessageV2(circle.circleId, subject, metrics, points[0].context))
  })

  it.each([
    ['contributeAssertion', (options: object) => contributeAssertion(circle, subject, metrics, privKeys[0], at(0), options)],
    ['contributeAssertionAsync', (options: object) => contributeAssertionAsync(circle, subject, metrics, signer(), at(0), options)],
    ['contributeEventAssertion', (options: object) => contributeEventAssertion(circle, eventId, metrics, privKeys[0], at(0), options)],
  ] as Array<[string, (options: object) => Contribution | Promise<Contribution>]>)('%s reads v2 once and signs what it read', async (_name, contribute) => {
    let reads = 0
    const options = Object.defineProperty({}, 'proofVersion', {
      enumerable: true,
      get: () => {
        reads += 1
        return reads === 1 ? 'v2' : 'V2'
      },
    })
    const result = await outcome(() => contribute(options))

    expect(reads).toBe(1)
    expect(typeof result === 'string' ? result : JSON.parse((result as Contribution).signature.message).proofVersion).toBe('v2')
  })

  it('reads the version once', () => {
    let reads = 0
    const options = Object.defineProperty({}, 'proofVersion', {
      enumerable: true,
      get: () => {
        reads += 1
        return reads === 1 ? 'v1' : 'v2'
      },
    })
    const contribution = contributeEventAssertion(circle, eventId, metrics, privKeys[0], at(0), options)

    expect(reads).toBe(1)
    expect(contribution.signature.message).toBe(canonicalMessage(circle.circleId, eventId, metrics))
  })
})
