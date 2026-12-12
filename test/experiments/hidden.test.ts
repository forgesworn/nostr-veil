import { describe, expect, it } from 'vitest'
import { createExampleIssuer, requestProof, runHidden } from '../../examples/research/hidden.js'

const terms = { group: 'example-club', expiresAt: 2_000 }
const audience = 'example-reading-room'

describe('private eligibility with a BBS credential', () => {
  it('returns measurements and decisions without sending credentials or presentations to the UI', async () => {
    expect(await runHidden()).toEqual({
      proofBytes: 304,
      disclosedMessages: 2,
      hiddenMessages: 1,
      accepted: true,
      peerAccepted: true,
      replayRejected: true,
      wrongAudienceRejected: true,
      wrongIssuerRejected: true,
      wrongChallengeRejected: true,
      expiredRejected: true,
      tamperRejected: true,
      freshProofAccepted: true,
      proofsDiffer: true,
    })
  })

  it('accepts two different members on equal public terms without giving the verifier their identifiers', async () => {
    const issuer = await createExampleIssuer()
    const holder = await issuer.issue(terms)
    const peer = await issuer.issue(terms)
    expect(holder.memberId).toHaveLength(32)
    expect(holder.memberId).not.toEqual(peer.memberId)
    const policy = { ...terms, audience, publicKey: issuer.publicKey }
    for (const member of [holder, peer]) {
      const request = requestProof(policy, () => 1_900)
      const proof = await member.present(request.challenge)
      expect(await request.verify(proof)).toBe(true)
    }
  })

  it('accepts one of two simultaneous presentations for one challenge, even with different proof bytes', async () => {
    const issuer = await createExampleIssuer()
    const holder = await issuer.issue(terms)
    const request = requestProof({ ...terms, audience, publicKey: issuer.publicKey }, () => 1_900)
    const first = await holder.present(request.challenge)
    const second = await holder.present(request.challenge)
    expect(first).toBeInstanceOf(Uint8Array)
    expect(first).not.toEqual(second)
    const results = await Promise.all([request.verify(first), request.verify(second)])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(await request.verify(first)).toBe(false)
    expect(await request.verify(second)).toBe(false)
  })

  it('binds the exact public membership terms to the issuer signature', async () => {
    const issuer = await createExampleIssuer()
    const holder = await issuer.issue(terms)
    for (const change of [{ group: 'another-club' }, { expiresAt: terms.expiresAt + 1 }]) {
      const request = requestProof({ ...terms, ...change, audience, publicKey: issuer.publicKey }, () => 1_900)
      expect(await request.verify(await holder.present(request.challenge))).toBe(false)
    }
  })

  it('checks the challenge window separately from the credential term and fails closed on invalid time', async () => {
    let now = 1_900
    const issuer = await createExampleIssuer()
    const holder = await issuer.issue(terms)
    const request = requestProof({ ...terms, audience, publicKey: issuer.publicKey }, () => now)
    const proof = await holder.present(request.challenge)
    expect(request.challenge.expiresAt).toBeLessThan(terms.expiresAt)
    for (now of [NaN, request.challenge.issuedAt - 1, request.challenge.expiresAt]) {
      expect(await request.verify(proof)).toBe(false)
    }
  })

  it('refuses malformed proofs and another audience without consuming the pending challenge', async () => {
    const issuer = await createExampleIssuer()
    const holder = await issuer.issue(terms)
    const request = requestProof({ ...terms, audience, publicKey: issuer.publicKey }, () => 1_900)
    const proof = await holder.present(request.challenge)
    expect(await request.verify(proof.slice(1))).toBe(false)
    expect(await request.verify(new Uint8Array(proof.length))).toBe(false)
    expect(await request.verify(new Uint8Array(proof.length + 32))).toBe(false)
    expect(await request.verify(await holder.present({ ...request.challenge, audience: 'elsewhere' }))).toBe(false)
    expect(await request.verify(proof)).toBe(true)
  })
})
