import { describe, expect, it } from 'vitest'
import { lsagSign } from '@forgesworn/ring-sig'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { canonicalMessageV2, createTrustCircle, electionIdV2 } from '../../src/proof/circle.js'
import { contributeAssertion, contributeAssertionAsync, contributeIdentifierAssertion } from '../../src/proof/contribute.js'
import type { LsagSigner } from '../../src/proof/contribute.js'
import { aggregateContributions, aggregateIdentifierContributions } from '../../src/proof/aggregate.js'
import { verifyFederation } from '../../src/proof/federate.js'
import { verifyProof } from '../../src/proof/verify.js'
import type { Contribution, TrustCircle } from '../../src/proof/types.js'

// A pubkey is the same key in any case. Whether the subject is in the ring is
// a check that must find it however it is written: a check that misses it
// lets a member count their own signature about themselves.

const keys = ['11', '22', '33'].map(byte => byte.repeat(32))
const members = keys.map(key => bytesToHex(schnorr.getPublicKey(hexToBytes(key))))
const circle = createTrustCircle(members)
const index = (member: number) => circle.members.indexOf(members[member])
const spellings = [
  ['lower case', (key: string) => key],
  ['upper case', (key: string) => key.toUpperCase()],
  ['mixed case', (key: string) => key.slice(0, 32).toUpperCase() + key.slice(32)],
] as const

/** Contributions signed with ring-sig directly, as a client that skips the builder's guard signs them */
function signedDirectly(ring: TrustCircle, subject: string, signers: number[]): Contribution[] {
  const context = { kind: 30382, subjectTag: 'p' as const, subjectTagValue: subject }
  const scope = ring.scope ?? ring.circleId
  return signers.map((member) => {
    const metrics = { rank: 80 + member }
    const signature = lsagSign(
      canonicalMessageV2(ring.circleId, subject, metrics, context),
      ring.members,
      ring.members.indexOf(members[member]),
      keys[member],
      electionIdV2(scope, subject, context),
    )
    return { signature, keyImage: signature.keyImage, metrics }
  })
}

/** A kind 30385 proof about `identifier`, signed by the members named, through the builders */
function identifierProof(ring: TrustCircle, identifier: string, signers: number[]) {
  const contributions = signers.map(member =>
    contributeIdentifierAssertion(ring, identifier, 'isbn', { rank: 80 + member }, keys[member], ring.members.indexOf(members[member]), { proofVersion: 'v2' }))
  return aggregateIdentifierContributions(ring, identifier, 'isbn', contributions, { proofVersion: 'v2' })
}

describe('a proof about a member of its ring', () => {
  it('finds a member subject in the ring', () => {
    const event = aggregateContributions(circle, members[0], signedDirectly(circle, members[0], [0, 1, 2]), { proofVersion: 'v2' })
    const proof = verifyProof(event)

    expect(proof.valid).toBe(true)
    expect(proof.subjectInRing).toBe(true)
    expect(proof.distinctSigners).toBe(3)
    expect(proof.independentSigners).toBe(2)
    expect(verifyProof(event, { rejectSubjectInRing: true }).errors).toContain('Subject is a veil-ring member')
  })

  // A kind 30382 subject is a pubkey in 64 lowercase hex, so a member's key
  // written another way is turned away before the ring is read
  it.each(spellings.slice(1))('turns away a kind 30382 proof whose member subject is written in %s', (_name, spell) => {
    // The builders refuse such a subject, so it is put in place of the key after building
    const event = aggregateContributions(circle, members[0], signedDirectly(circle, members[0], [0, 1, 2]), { proofVersion: 'v2' })
    const subject = spell(members[0])
    const proof = verifyProof({ ...event, tags: event.tags.map(tag => (tag[0] === 'd' || tag[0] === 'p' ? [tag[0], subject] : tag)) })

    expect(proof.valid).toBe(false)
    expect(proof.errors).toEqual(['Kind 30382 d tag must be a 64-character lowercase hex pubkey'])
  })

  // A kind 30385 subject is free text, so a member's key can stand there in
  // any case, and is still found in the ring
  it.each(spellings)('finds a member key written in %s as a kind 30385 subject', (_name, spell) => {
    const proof = verifyProof(identifierProof(circle, spell(members[0]), [1, 2]))

    expect(proof.valid).toBe(true)
    expect(proof.subjectInRing).toBe(true)
    expect(proof.distinctSigners).toBe(2)
    expect(proof.independentSigners).toBe(1)
  })

  it.each(spellings)('finds it in a federation when it is written in %s', (_name, spell) => {
    const scoped = createTrustCircle(members, { scope: 'subject-in-ring.example' })
    const federation = verifyFederation([identifierProof(scoped, spell(members[0]), [1, 2])])

    expect(federation.valid).toBe(true)
    expect(federation.subjectInRing).toBe(true)
    expect(federation.independentSigners).toBe(1)
  })

  // A member key is 64 characters, so only a subject that long is lower-cased
  it('never lower-cases a subject that cannot be a member key', () => {
    // Built before toLowerCase is watched: the builders lower-case on their own
    const proof = identifierProof(circle, 'isbn:9780141036144', [1, 2])
    const long = { ...proof, tags: proof.tags.map(tag => (tag[0] === 'd' ? ['d', 'İ'.repeat(70)] : tag)) }
    const lowerCase = String.prototype.toLowerCase
    const lowered: number[] = []
    String.prototype.toLowerCase = function (this: string) { lowered.push(this.length); return lowerCase.call(this) }
    try {
      verifyProof(proof, { limits: { maxSubjectLength: Number.POSITIVE_INFINITY } })
      verifyProof(long, { limits: { maxSubjectLength: Number.POSITIVE_INFINITY } })
    } finally {
      String.prototype.toLowerCase = lowerCase
    }

    expect(lowered.filter(length => length !== 64)).toEqual([])
  })

  it('does not find a subject that is no member, in any case', () => {
    const outsider = bytesToHex(schnorr.getPublicKey(hexToBytes('44'.repeat(32))))
    const proof = verifyProof(aggregateContributions(circle, outsider, signedDirectly(circle, outsider, [0, 1, 2]), { proofVersion: 'v2' }))
    expect(proof.subjectInRing).toBe(false)
    expect(proof.independentSigners).toBe(3)
    for (const [, spell] of spellings) {
      const identifier = verifyProof(identifierProof(circle, spell(outsider), [1, 2]))
      expect(identifier.subjectInRing).toBe(false)
      expect(identifier.independentSigners).toBe(2)
    }
  })
})

describe('the builders, asked to sign about the member themselves', () => {
  const signer = (key: string): LsagSigner => ({
    lsagSign: request => lsagSign(request.message, request.ring, request.signerIndex, key, request.electionId),
  })

  it.each(spellings)('refuse a subject that is the member written in %s', async (_name, spell) => {
    const subject = spell(members[0])

    expect(() => contributeAssertion(circle, subject, { rank: 80 }, keys[0], index(0)))
      .toThrow('A circle member cannot contribute to an assertion about themselves')
    await expect(contributeAssertionAsync(circle, subject, { rank: 80 }, signer(keys[0]), index(0)))
      .rejects.toThrow('A circle member cannot contribute to an assertion about themselves')
  })

  it('still sign about another member, in any case', async () => {
    for (const [, spell] of spellings) {
      const subject = spell(members[1])
      expect(contributeAssertion(circle, subject, { rank: 80 }, keys[0], index(0)).keyImage).toMatch(/^[0-9a-f]{66}$/)
      expect((await contributeAssertionAsync(circle, subject, { rank: 80 }, signer(keys[0]), index(0))).keyImage).toMatch(/^[0-9a-f]{66}$/)
    }
  })

  // The external helper signs over its own copy of the ring, so the copy is
  // what it checks: a list that shows one member to the first read and the
  // subject to the copy is refused
  it('refuse, in the external helper, a subject the ring it signs over holds at the index', async () => {
    let reads = 0
    const shifting = new Proxy([...circle.members], {
      get(target, key, receiver) {
        if (key === String(index(0))) return reads++ === 0 ? members[1] : members[0]
        return Reflect.get(target, key, receiver)
      },
    })
    const asked: unknown[] = []
    const watching: LsagSigner = { lsagSign: (request) => { asked.push(request); return signer(keys[0]).lsagSign(request) } }

    await expect(contributeAssertionAsync({ ...circle, members: shifting }, members[0], { rank: 80 }, watching, index(0)))
      .rejects.toThrow('A circle member cannot contribute to an assertion about themselves')
    expect(asked).toHaveLength(0)
  })
})
