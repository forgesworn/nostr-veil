import { createHash } from 'node:crypto'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { describe, expect, it, vi } from 'vitest'
import { createAdmissionPresentation, createAnonymousAdmissionGate, prepareAdmissionPresentation } from '../../src/profiles/index.js'
import type { AnonymousAdmissionRequest, CommitAnonymousAdmission } from '../../src/profiles/index.js'

const now = 1_800_000_000
const audience = 'community:https://example.com'
const privateKey = (byte: string) => byte.repeat(32)
const pubkey = (key: string) => bytesToHex(schnorr.getPublicKey(hexToBytes(key)))
const memberKey = privateKey('a1')
const members = [memberKey, privateKey('a2'), privateKey('a3')].map(pubkey)
const sessionKey = privateKey('b1')
const otherSessionKey = privateKey('b2')
const period = { audience, members, startsAt: now, endsAt: now + 300 }

function requestFor(gate = createAnonymousAdmissionGate(period), session = sessionKey, time = now) {
  const challenge = gate.createChallenge(pubkey(session), time)
  return gate.createRequest(challenge, session, memberKey, time)
}

describe('anonymous admission', () => {
  it('binds an approved member to an independent session key and commits before admitting', async () => {
    const gate = createAnonymousAdmissionGate(period)
    const request = requestFor(gate)
    const commit = vi.fn<CommitAnonymousAdmission>(() => 'admitted')
    const decision = await gate.admit(request, commit, now)
    const grant = {
      gateId: gate.id,
      periodId: gate.periodId,
      sessionPubkey: pubkey(sessionKey),
      admittedAt: now,
      expiresAt: period.endsAt,
      keyImage: request.proof.keyImage,
    }
    expect(decision).toEqual({ admitted: true, grant })
    expect(commit).toHaveBeenCalledExactlyOnceWith(request.challenge, grant)
    expect(JSON.stringify(request)).not.toContain(pubkey(memberKey))
    expect(JSON.stringify(grant)).not.toContain(pubkey(memberKey))
    expect(() => gate.createChallenge(pubkey(memberKey), now)).toThrow(/session key/i)
  })

  it('accepts a presentation signed separately by the session device', async () => {
    const gate = createAnonymousAdmissionGate(period)
    const sessionPubkey = pubkey(sessionKey)
    const challenge = gate.createChallenge(sessionPubkey, now)
    const { payload, digest } = prepareAdmissionPresentation(challenge, {
      expectedApplicantPubkey: sessionPubkey, expectedAudience: audience, createdAt: now,
    })
    const canonical = JSON.stringify({
      applicantPubkey: sessionPubkey, audience, challengeId: challenge.id, createdAt: now,
      type: 'nostr-veil-admission-presentation', version: 1,
    })
    expect(digest).toBe(createHash('sha256').update(`nostr-veil-admission-presentation:v1\n${canonical}`).digest('hex'))
    const signature = bytesToHex(schnorr.sign(hexToBytes(digest), hexToBytes(sessionKey)))
    const request = gate.createRequestFromPresentation(challenge, { ...payload, signature }, memberKey, now)
    const commit = vi.fn<CommitAnonymousAdmission>(() => 'admitted')

    expect(await gate.admit(JSON.parse(JSON.stringify(request)), commit, now)).toMatchObject({
      admitted: true, grant: { sessionPubkey, expiresAt: period.endsAt },
    })
    expect(commit).toHaveBeenCalledExactlyOnceWith(challenge, expect.objectContaining({ sessionPubkey }))
    expect(request.proof.keyImage).toBe(gate.createRequest(challenge, sessionKey, memberKey, now).proof.keyImage)
  })

  it('prepares only a current challenge for the expected device and audience', () => {
    const gate = createAnonymousAdmissionGate(period)
    const challenge = gate.createChallenge(pubkey(sessionKey), now)
    const signer = { expectedApplicantPubkey: pubkey(sessionKey), expectedAudience: audience, createdAt: now }
    expect(() => prepareAdmissionPresentation(challenge, { ...signer, expectedApplicantPubkey: pubkey(otherSessionKey) }))
      .toThrow(/applicant/i)
    expect(() => prepareAdmissionPresentation(challenge, { ...signer, expectedAudience: 'community:elsewhere' }))
      .toThrow(/audience/i)
    expect(() => prepareAdmissionPresentation({ ...challenge, id: '00'.repeat(32) }, signer)).toThrow(/challenge id/i)
    expect(() => prepareAdmissionPresentation(challenge, { ...signer, createdAt: now - 1 })).toThrow(/issuedAt/i)
    expect(() => prepareAdmissionPresentation(challenge, { ...signer, createdAt: challenge.expiresAt + 1 }))
      .toThrow(/expiry/i)
  })

  it('refuses to use a roster key for an invalid session presentation', () => {
    const gate = createAnonymousAdmissionGate(period)
    const { challenge, presentation } = requestFor(gate)
    const { digest } = prepareAdmissionPresentation(challenge, {
      expectedApplicantPubkey: pubkey(sessionKey), expectedAudience: audience, createdAt: now,
    })
    const otherSignature = bytesToHex(schnorr.sign(hexToBytes(digest), hexToBytes(otherSessionKey)))
    const getSignature = vi.fn(() => presentation.signature)
    const accessor = { ...presentation, get signature() { return getSignature() } }
    for (const invalid of [
      { ...presentation, signature: otherSignature },
      requestFor(gate).presentation,
      { ...presentation, audience: 'community:elsewhere' },
      createAdmissionPresentation(challenge, sessionKey, { createdAt: now + 1 }),
      accessor,
    ]) {
      expect(() => gate.createRequestFromPresentation(challenge, invalid, memberKey, now)).toThrow(/session proof/i)
    }
    expect(getSignature).not.toHaveBeenCalled()
    expect(() => gate.createRequestFromPresentation(challenge, presentation, memberKey, challenge.expiresAt))
      .toThrow(/challenge is invalid or expired/i)
  })

  it('keeps one key image per member within a community and period', () => {
    const gate = createAnonymousAdmissionGate(period)
    const first = requestFor(gate)
    const second = requestFor(gate, otherSessionKey)
    const anotherCommunity = requestFor(createAnonymousAdmissionGate({ ...period, audience: 'community:https://other.example' }))
    const anotherPeriod = createAnonymousAdmissionGate({ ...period, startsAt: now + 300, endsAt: now + 600 })
    const replacedRoster = createAnonymousAdmissionGate({ ...period, members: [members[0], members[1], pubkey(privateKey('a4'))] })
    expect(createAnonymousAdmissionGate({ ...period, members: [...members].reverse() }).id).toBe(gate.id)
    expect(replacedRoster.id).not.toBe(gate.id)
    expect(replacedRoster.periodId).toBe(gate.periodId)
    expect(second.proof.keyImage).toBe(first.proof.keyImage)
    expect(requestFor(replacedRoster).proof.keyImage).toBe(first.proof.keyImage)
    expect(anotherCommunity.proof.keyImage).not.toBe(first.proof.keyImage)
    expect(requestFor(anotherPeriod, sessionKey, now + 300).proof.keyImage).not.toBe(first.proof.keyImage)
  })

  it('rejects a copied proof for a fresh challenge, a different session or a different approved roster', async () => {
    const gate = createAnonymousAdmissionGate(period)
    const request = requestFor(gate)
    const fresh = requestFor(gate)
    const other = requestFor(gate, otherSessionKey)
    const otherRoster = createAnonymousAdmissionGate({ ...period, members: [members[0], members[1], pubkey(privateKey('a4'))] })
    const commit = vi.fn<CommitAnonymousAdmission>(() => 'admitted')
    for (const attempt of [fresh, other]) {
      expect(await gate.admit({ ...attempt, proof: request.proof }, commit, now))
        .toEqual({ admitted: false, reason: 'invalid-membership-proof' })
    }
    expect(await otherRoster.admit(request, commit, now)).toEqual({ admitted: false, reason: 'invalid-membership-proof' })
    expect(await gate.admit({ ...request, presentation: other.presentation }, commit, now))
      .toEqual({ admitted: false, reason: 'invalid-session-proof' })
    expect(() => gate.createRequest({ ...request.challenge, id: other.challenge.id }, sessionKey, memberKey, now))
      .toThrow(/challenge/i)
    expect(commit).not.toHaveBeenCalled()
  })

  it('pins the audience and closes the challenge and period at their exact deadlines', async () => {
    const gate = createAnonymousAdmissionGate(period)
    const request = requestFor(gate)
    const late = requestFor(gate, sessionKey, period.endsAt - 1)
    const wrongAudience = requestFor(createAnonymousAdmissionGate({ ...period, audience: 'community:https://other.example' }))
    const commit = vi.fn<CommitAnonymousAdmission>(() => 'admitted')
    expect(late.challenge.expiresAt).toBe(period.endsAt)
    for (const [attempt, time] of [
      [request, now - 1],
      [request, request.challenge.expiresAt],
      [late, period.endsAt],
      [wrongAudience, now],
    ] as const) {
      expect(await gate.admit(attempt, commit, time)).toEqual({ admitted: false, reason: 'invalid-challenge' })
    }
    const futurePresentation = createAdmissionPresentation(request.challenge, sessionKey, { createdAt: now + 1 })
    expect(await gate.admit({ ...request, presentation: futurePresentation }, commit, now))
      .toEqual({ admitted: false, reason: 'invalid-session-proof' })
    expect(commit).not.toHaveBeenCalled()
    expect(() => gate.createChallenge(pubkey(sessionKey), period.endsAt)).toThrow(/admission period/i)
  })

  it('requires the store to accept an issued challenge and enforces its decision', async () => {
    const gate = createAnonymousAdmissionGate(period)
    const request = requestFor(gate)
    for (const reason of ['challenge-unavailable', 'already-admitted', 'revoked'] as const) {
      expect(await gate.admit(request, () => reason, now)).toEqual({ admitted: false, reason })
    }
    expect(await gate.admit(request, async () => { throw new Error('database offline') }, now))
      .toEqual({ admitted: false, reason: 'store-unavailable' })
  })

  it('fails closed on malformed wire fields and refuses an unapproved member', async () => {
    const gate = createAnonymousAdmissionGate(period)
    const request = requestFor(gate)
    const commit = vi.fn<CommitAnonymousAdmission>(() => 'admitted')
    expect(await gate.admit(null as unknown as AnonymousAdmissionRequest, commit, now))
      .toEqual({ admitted: false, reason: 'invalid-challenge' })
    expect(await gate.admit({ ...request, proof: { ...request.proof, keyImage: request.proof.keyImage.toUpperCase() } }, commit, now))
      .toEqual({ admitted: false, reason: 'invalid-membership-proof' })
    expect(await gate.admit({ ...request, proof: { ...request.proof, responses: new Array(1_000_000) } }, commit, now))
      .toEqual({ admitted: false, reason: 'invalid-membership-proof' })
    expect(() => gate.createRequest(request.challenge, sessionKey, privateKey('aa'), now)).toThrow(/approved roster/i)
    expect(() => gate.createRequest(request.challenge, otherSessionKey, memberKey, now)).toThrow(/session key/i)
    expect(commit).not.toHaveBeenCalled()
  })
})
