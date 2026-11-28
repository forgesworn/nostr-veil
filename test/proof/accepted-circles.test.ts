import { describe, expect, it } from 'vitest'
import { lsagSign } from '@forgesworn/ring-sig'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { canonicalMessageV2, createTrustCircle, electionIdV2 } from '../../src/proof/circle.js'
import { contributeAssertion, contributeIdentifierAssertion } from '../../src/proof/contribute.js'
import { aggregateContributions, aggregateIdentifierContributions } from '../../src/proof/aggregate.js'
import { verifyFederation } from '../../src/proof/federate.js'
import { verifyProof } from '../../src/proof/verify.js'
import { classifyVerificationError } from '../../src/profiles/issues.js'
import type { Contribution, TrustCircle } from '../../src/proof/types.js'

const pub = (byte: string) => bytesToHex(schnorr.getPublicKey(hexToBytes(byte.repeat(32))))
const keys = ['11', '22', '33'].map(byte => byte.repeat(32))
const members = keys.map(key => bytesToHex(schnorr.getPublicKey(hexToBytes(key))))
const subject = pub('77')

function proofFrom(circle: TrustCircle, about = subject) {
  const contributions = keys.map((key, i) =>
    contributeAssertion(circle, about, { rank: 80 + i }, key, circle.members.indexOf(members[i]), { proofVersion: 'v2' }))
  return aggregateContributions(circle, about, contributions, { proofVersion: 'v2' })
}

const circle = createTrustCircle(members)
const otherCircle = createTrustCircle([pub('44'), pub('55'), pub('66')])
const proof = proofFrom(circle)

// A proof that verifies says nothing about who is in the ring: anyone can make
// a circle. A caller who names the circles it accepts has every other proof
// turned away first, before a signature is checked.
describe('acceptedCircleIds', () => {
  it('verifies a proof from a circle on the list as before', () => {
    expect(verifyProof(proof).valid).toBe(true)
    expect(verifyProof(proof, { acceptedCircleIds: [circle.circleId] }).valid).toBe(true)
    expect(verifyProof(proof, { acceptedCircleIds: new Set([otherCircle.circleId, circle.circleId]) }).valid).toBe(true)
  })

  it('turns away a proof from a circle not on the list before checking any signature', () => {
    // Every signature is junk: checking them would fail the proof with other errors
    const junk = { ...proof, tags: proof.tags.map(tag => (tag[0] === 'veil-sig' ? ['veil-sig', 'not a signature'] : tag)) }

    expect(verifyProof(junk).errors).not.toEqual(['Circle is not accepted'])
    expect(verifyProof(junk, { acceptedCircleIds: [otherCircle.circleId] }).errors).toEqual(['Circle is not accepted'])
    expect(verifyProof(proof, { acceptedCircleIds: [otherCircle.circleId] }).valid).toBe(false)
  })

  it('accepts no circle from an empty list', () => {
    expect(verifyProof(proof, { acceptedCircleIds: [] }).errors).toEqual(['Circle is not accepted'])
  })

  it.each<[string, unknown]>([
    ['a circle id on its own', circle.circleId],
    ['a number', 5],
    ['null', null],
    ['an object', { id: circle.circleId }],
    ['a list that throws as it is read', { [Symbol.iterator]: () => { throw new Error('unreadable') } }],
  ])('fails every proof when the list is %s', (_name, value) => {
    const result = verifyProof(proof, { acceptedCircleIds: value as never })

    expect(result.valid).toBe(false)
    expect(result.errors).toEqual(['acceptedCircleIds must be a list of circle ids'])
  })

  it.each<[string, unknown]>([
    ['in upper case', circle.circleId.toUpperCase()],
    ['with a space after it', `${circle.circleId} `],
    ['63 characters', circle.circleId.slice(1)],
    ['a number', 5],
    ['null', null],
  ])('fails every proof for an entry %s', (_name, entry) => {
    const result = verifyProof(proof, { acceptedCircleIds: [circle.circleId, entry] as never })

    expect(result.valid).toBe(false)
    expect(result.errors).toEqual(['acceptedCircleIds[1] is not a 64-character lowercase hex circle id'])
  })

  it('names the first bad entry and counts the rest', () => {
    expect(verifyProof(proof, { acceptedCircleIds: [5, circle.circleId, 'x', null] as never }).errors)
      .toEqual(['acceptedCircleIds[0] is not a 64-character lowercase hex circle id (and 2 more)'])
  })

  it.each<[string, unknown]>([
    ['an object whose every field throws', new Proxy({}, { get() { throw new Error('unreadable') } })],
    ['an object whose iterator cannot be read', Object.defineProperty({}, Symbol.iterator, { get() { throw new Error('unreadable') } })],
    ['a revoked proxy', (() => { const { proxy, revoke } = Proxy.revocable([], {}); revoke(); return proxy })()],
  ])('fails every proof, without throwing, for a list that is %s', (_name, value) => {
    let result: ReturnType<typeof verifyProof> | undefined
    expect(() => { result = verifyProof(proof, { acceptedCircleIds: value as never }) }).not.toThrow()
    expect(result?.errors).toEqual(['acceptedCircleIds must be a list of circle ids'])

    let federation: ReturnType<typeof verifyFederation> | undefined
    expect(() => { federation = verifyFederation([proof], { acceptedCircleIds: value as never }) }).not.toThrow()
    expect(federation?.errors).toEqual(['acceptedCircleIds must be a list of circle ids'])
  })

  it('checks every event of a federation', () => {
    const scope = 'accepted-circles.example'
    const a = createTrustCircle(members, { scope })
    const b = createTrustCircle([pub('44'), pub('55'), pub('66')], { scope })
    const fromB = aggregateContributions(b, subject, ['44', '55', '66'].map((byte) => {
      const key = byte.repeat(32)
      return contributeAssertion(b, subject, { rank: 70 }, key, b.members.indexOf(pub(byte)), { proofVersion: 'v2' })
    }), { proofVersion: 'v2' })
    const events = [proofFrom(a), fromB]

    expect(verifyFederation(events, { acceptedCircleIds: [a.circleId, b.circleId] }).valid).toBe(true)
    const result = verifyFederation(events, { acceptedCircleIds: [a.circleId] })
    expect(result.valid).toBe(false)
    expect(result.errors).toContain('event[1]: Circle is not accepted')

    // A one-shot iterator is read once, for every event
    function* ids() { yield a.circleId; yield b.circleId }
    expect(verifyFederation(events, { acceptedCircleIds: new Set([a.circleId, b.circleId]).values() }).valid).toBe(true)
    expect(verifyFederation(events, { acceptedCircleIds: ids() }).valid).toBe(true)
    expect(verifyFederation(events, { acceptedCircleIds: [a.circleId, 'x'] }).errors).toEqual(['acceptedCircleIds[1] is not a 64-character lowercase hex circle id'])
  })
})

/** Contributions signed with ring-sig directly, as a client that skips the builders signs them */
function signedDirectly(ring: TrustCircle, about: string): Contribution[] {
  const context = { kind: 30382, subjectTag: 'p' as const, subjectTagValue: about }
  return keys.map((key, i) => {
    const metrics = { rank: 80 + i }
    const signature = lsagSign(
      canonicalMessageV2(ring.circleId, about, metrics, context),
      ring.members,
      ring.members.indexOf(members[i]),
      key,
      electionIdV2(ring.circleId, about, context),
    )
    return { signature, keyImage: signature.keyImage, metrics }
  })
}

// On kind 30382 the subject is a pubkey, which NIP-85 writes as 64
// lowercase hex. The profiles have always required it; now verifyProof does.
describe('the subject of a kind 30382 proof', () => {
  it('verifies a subject written as a lowercase hex key, as before', () => {
    expect(verifyProof(aggregateContributions(circle, subject, signedDirectly(circle, subject), { proofVersion: 'v2' })).valid).toBe(true)
  })

  const variants: Array<[string, string]> = [
    ['upper case', subject.toUpperCase()],
    ['mixed case', subject.slice(0, 32).toUpperCase() + subject.slice(32)],
    ['a space after it', `${subject} `],
    ['an npub', `npub1${'q'.repeat(58)}`],
    ['a nostr: prefix', `nostr:${subject}`],
    ['63 characters', subject.slice(1)],
    ['full-width digits', subject.replace(/[0-9]/gu, digit => String.fromCodePoint(0xff10 + Number(digit)))],
  ]

  // The builders refuse these subjects, so the event is built about the key
  // as it should be written and published with another subject in its place
  it.each(variants)('turns away a subject written with %s', (_name, about) => {
    const event = aggregateContributions(circle, subject, signedDirectly(circle, subject), { proofVersion: 'v2' })
    const published = { ...event, tags: event.tags.map(tag => (tag[0] === 'd' || tag[0] === 'p' ? [tag[0], about] : tag)) }
    const result = verifyProof(published)

    expect(result.valid).toBe(false)
    expect(result.errors).toEqual(['Kind 30382 d tag must be a 64-character lowercase hex pubkey'])
    expect(classifyVerificationError(result.errors[0]).code).toBe('proof.invalid')
  })

  it.each(variants)('refuses to build a kind 30382 proof about a subject written with %s', (_name, about) => {
    expect(() => aggregateContributions(circle, about, signedDirectly(circle, subject), { proofVersion: 'v2' }))
      .toThrow('subject must be a 64-character lowercase hex string')
    expect(() => contributeAssertion(circle, about, { rank: 80 }, keys[1], circle.members.indexOf(members[1]), { proofVersion: 'v2' }))
      .toThrow('subject must be a 64-character lowercase hex string')
  })

  it('still signs a v1 contribution about any subject, as v1 is bound to no kind', () => {
    expect(contributeAssertion(circle, 'isbn:9780141036144', { rank: 80 }, keys[1], circle.members.indexOf(members[1])).keyImage)
      .toMatch(/^[0-9a-f]{66}$/)
  })

  it('leaves the subjects of the other kinds as they were', () => {
    const identifier = 'isbn:9780141036144'
    const contributions = keys.map((key, i) =>
      contributeIdentifierAssertion(circle, identifier, 'isbn', { rank: 80 + i }, key, circle.members.indexOf(members[i]), { proofVersion: 'v2' }))

    expect(verifyProof(aggregateIdentifierContributions(circle, identifier, 'isbn', contributions, { proofVersion: 'v2' })).valid).toBe(true)
  })
})
