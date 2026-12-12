import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils.js'
import {
  applyMembershipDecision, createMembershipRegistry, createMembershipRequest,
  membershipManifest, membershipSigningDigest, signMembershipRequest, verifyMembershipInvitation, verifyMembershipSignature,
  type MembershipAction, type MembershipRegistry, type MembershipRequest, type MembershipSignature,
} from 'nostr-veil/membership'
import { verifyCircleManifest } from '../../src/profiles/manifest.js'

const token = () => bytesToHex(randomBytes(32))
function key() {
  const secret = schnorr.utils.randomSecretKey()
  return { pubkey: bytesToHex(schnorr.getPublicKey(secret)), secret: bytesToHex(secret) }
}
const registrar = key(), reviewer = key(), applicant = key()
const founders = [key(), key(), key()]
const candidate = { pubkey: applicant.pubkey, seatId: token() }
const options = {
  registrar: registrar.pubkey, reviewer: reviewer.pubkey, sponsorsRequired: 2,
  name: 'Press guild', purpose: 'Review claims', profileIds: ['event-claim-verification'],
  termSeconds: 100, requestSeconds: 15,
  founders: founders.map(({ pubkey }) => ({ pubkey, seatId: token() })),
}
const registry = createMembershipRegistry(options, 100)
const sign = signMembershipRequest
const request = (state: MembershipRegistry, action: MembershipAction = 'join', now = 110) =>
  createMembershipRequest(state, action, candidate, now)
const join = request(registry)
const consent = (r: MembershipRequest) => [sign(r, 'invite', registrar.secret), sign(r, 'accept', applicant.secret)]
const approvals = (r: MembershipRequest) => [
  ...consent(r), sign(r, 'eligible', registrar.secret),
  ...founders.slice(0, 2).map(m => sign(r, 'sponsor', m.secret)),
]
const apply = (state: MembershipRegistry, r: MembershipRequest, signatures = approvals(r), now = r.issuedAt) =>
  applyMembershipDecision(state, candidate.seatId, r, signatures, now)

describe('a private registry and its public circle', () => {
  it('starts with independently agreed, distinct founders and separate authorities', () => {
    const manifest = membershipManifest(registry, 100)!
    expect(manifest.members).toEqual(founders.map(f => f.pubkey).sort())
    expect(manifest.expiresAt).toBe(200)
    expect(verifyCircleManifest(manifest, { now: 100 }).valid).toBe(true)
    for (const override of [
      { reviewer: options.registrar }, { sponsorsRequired: -1 }, { sponsorsRequired: 3 },
      { sponsorsRequired: 0.5 }, { termSeconds: 0 }, { requestSeconds: 100 },
      { founders: options.founders.slice(0, 1) }, { founders: [...options.founders, options.founders[0]] },
      { founders: [...options.founders, { ...candidate, seatId: options.founders[0].seatId }] },
      { founders: [...options.founders, { ...candidate, pubkey: 'f'.repeat(64) }] },
      { founders: [...options.founders, { ...candidate, pubkey: options.reviewer }] },
    ]) expect(() => createMembershipRegistry({ ...options, ...override }, 100)).toThrow()
  })

  it('issues a private invitation and verifies applicant consent to this exact request', () => {
    const [invitation, acceptance] = consent(join)
    expect(verifyMembershipSignature(join, invitation, 'invite', registrar.pubkey)).toBe(true)
    expect(verifyMembershipSignature(join, acceptance, 'accept', candidate.pubkey)).toBe(true)
    expect(verifyMembershipSignature(join, invitation, 'eligible', registrar.pubkey)).toBe(false)
    expect(verifyMembershipSignature(join, invitation, 'invite', applicant.pubkey)).toBe(false)
    expect(verifyMembershipSignature(join, null as never, 'invite', registrar.pubkey)).toBe(false)
    expect(JSON.stringify(join)).not.toContain(candidate.seatId)
    for (const change of [
      request(registry), { ...join, action: 'renew' }, { ...join, expiresAt: 126 },
      { ...join, pubkey: founders[1].pubkey }, { ...join, extra: 'ignored?' },
    ]) expect(verifyMembershipSignature(change as MembershipRequest, acceptance, 'accept', candidate.pubkey)).toBe(false)
  })

  it('lets an applicant check the intended action, registry, roster, key, deadline and registrar locally', () => {
    const context = {
      registryId: registry.id, rosterHash: membershipManifest(registry, 110)!.circleId,
      registrar: registrar.pubkey, pubkey: applicant.pubkey, action: 'join' as const,
    }
    const invite = consent(join)[0]
    expect(verifyMembershipInvitation(join, invite, context, 125)).toBe(true)
    for (const override of [
      { registryId: token() }, { rosterHash: token() }, { pubkey: reviewer.pubkey },
      { registrar: key().pubkey }, { action: 'renew' as const },
    ]) expect(verifyMembershipInvitation(join, invite, { ...context, ...override }, 110)).toBe(false)
    for (const now of [109, 126, NaN]) expect(verifyMembershipInvitation(join, invite, context, now)).toBe(false)
    const digest = membershipSigningDigest(join, 'invite')
    const external = { ...invite, sig: bytesToHex(schnorr.sign(digest, hexToBytes(registrar.secret))) }
    expect(verifyMembershipInvitation(join, external, context, 111)).toBe(true)
  })

  it('requires the registrar, applicant and distinct current sponsors to sign their own roles', () => {
    const all = approvals(join)
    for (let i = 0; i < all.length; i++) {
      const missing = all.filter((_, k) => k !== i)
      expect(() => apply(registry, join, missing)).toThrow()
      expect(() => apply(registry, join, [...missing, sign(join, all[i].intent, key().secret)])).toThrow()
    }
    for (const invalid of [
      all[3], sign(join, 'sponsor', applicant.secret), { ...all[4], sig: '0'.repeat(128) },
      { ...all[4], intent: 'eligible' }, sign(request(registry), 'sponsor', founders[1].secret),
    ]) expect(() => apply(registry, join, [...all.slice(0, 4), invalid] as MembershipSignature[])).toThrow()
    expect(() => apply(registry, join, [...all, sign(join, 'refuse', registrar.secret)])).toThrow()
    expect(() => apply(registry, join, new Array(5))).toThrow()
  })

  it('keeps private records out of the manifest and changes the accepted roster once', () => {
    const old = membershipManifest(registry, 110)!
    const next = apply(registry, join)
    const manifest = membershipManifest(next, 110)!
    expect(manifest.members).toEqual([...old.members, candidate.pubkey].sort())
    expect(manifest.supersedes).toEqual([old.circleId])
    expect(verifyCircleManifest(manifest, { now: 110 }).valid).toBe(true)
    for (const value of [join.nonce, candidate.seatId, options.registrar, options.reviewer, registry.id, join.seatCommitment]) {
      expect(JSON.stringify(manifest)).not.toContain(value)
    }
    expect(next.revision).toBe(1)
    expect(membershipManifest(registry, 110)).toEqual(old)
    expect(() => apply(JSON.parse(JSON.stringify(next)), join)).toThrow()
    expect(() => request(next)).toThrow()
    expect(() => createMembershipRequest(next, 'join', { ...candidate, pubkey: key().pubkey }, 110)).toThrow()
    expect(() => createMembershipRequest(next, 'join', { ...candidate, seatId: token() }, 110)).toThrow()
  })

  it('rejects cross-registry, cross-seat, stale, future and malformed requests', () => {
    const signed = approvals(join)
    expect(() => apply(createMembershipRegistry(options, 100), join, signed)).toThrow()
    expect(() => applyMembershipDecision(registry, token(), join, signed, 111)).toThrow()
    for (const time of [NaN, null, Infinity, '111', 111.5, 109, 126]) {
      expect(() => apply(registry, join, signed, time as number)).toThrow()
    }
    expect(() => membershipManifest(registry, 99)).toThrow()
    expect(() => apply(registry, { ...join, expiresAt: 9999 })).toThrow()
    expect(() => apply(registry, { ...join, sponsorsRequired: 0 })).toThrow()
    expect(() => apply(registry, Object.create(join), signed)).toThrow()
    expect(() => apply(registry, { ...join, get nonce() { return join.nonce } }, signed)).toThrow()
    expect(() => apply(registry, join, [null as never])).toThrow()
    expect(apply(registry, join, signed, 125).revision).toBe(1)
  })

  it('renews with fresh consent and checks, then pauses when fewer than two keys remain', () => {
    const joined = apply(registry, join)
    const renew = request(joined, 'renew', 150)
    expect(() => apply(joined, renew, consent(renew))).toThrow()
    const renewed = apply(joined, renew)
    expect(renewed.revision).toBe(2)
    expect(() => apply(renewed, renew)).toThrow()
    expect(membershipManifest(renewed, 200)?.circleId).toBe(membershipManifest(joined, 150)?.circleId)
    expect(membershipManifest(renewed, 201)).toBeUndefined()
    expect(() => request(renewed, 'renew', 251)).toThrow()
    const founder = options.founders[0]
    const self = createMembershipRequest(joined, 'renew', founder, 160)
    expect(() => applyMembershipDecision(joined, founder.seatId, self, [
      sign(self, 'invite', registrar.secret), sign(self, 'accept', founders[0].secret),
      sign(self, 'eligible', registrar.secret), ...approvals(self).slice(3),
    ], 160)).toThrow()
  })

  it('invalidates pending sponsorships after a founder leaves', () => {
    const approved = approvals(join)
    const founder = options.founders[0]
    const r = createMembershipRequest(registry, 'revoke', founder, 111)
    const after = applyMembershipDecision(registry, founder.seatId, r, [sign(r, 'revoke', registrar.secret)], 111)
    expect(() => apply(after, join, approved, 112)).toThrow()
    const fresh = request(after, 'join', 112)
    expect(() => apply(after, fresh)).toThrow()
    const next = [...approvals(fresh).slice(0, 3), ...founders.slice(1).map(f => sign(fresh, 'sponsor', f.secret))]
    expect(membershipManifest(apply(after, fresh, next), 112)?.members).toContain(candidate.pubkey)
  })

  it('retires expired keys even without a separate write', () => {
    const state = createMembershipRegistry({ ...options, sponsorsRequired: 0 }, 100)
    const first = request(state)
    const joined = apply(state, first, approvals(first).slice(0, 3))
    const pending = request(joined, 'renew', 195)
    expect(() => apply(joined, pending, approvals(pending).slice(0, 3), 201)).toThrow()
    const previous = membershipManifest(joined, 195)!
    const member = key()
    const other = { pubkey: member.pubkey, seatId: token() }
    const later = createMembershipRequest(joined, 'join', other, 201)
    const recovered = applyMembershipDecision(joined, other.seatId, later, [
      sign(later, 'invite', registrar.secret), sign(later, 'accept', member.secret), sign(later, 'eligible', registrar.secret),
    ], 201)
    const active = membershipManifest(recovered, 201)!
    expect(active.members).toEqual([candidate.pubkey, member.pubkey].sort())
    expect(active.supersedes).toEqual([previous.circleId])
    expect(active.expiresAt).toBe(210)
    expect(membershipManifest(recovered, 211)).toBeUndefined()
  })

  it('remembers the last usable circle across staggered expiries and an empty registry', () => {
    const start = createMembershipRegistry({ ...options, sponsorsRequired: 0 }, 100)
    function enrol(state: MembershipRegistry, at: number) {
      const person = key()
      const seat = { pubkey: person.pubkey, seatId: token() }
      const req = createMembershipRequest(state, 'join', seat, at)
      return applyMembershipDecision(state, seat.seatId, req, [
        sign(req, 'invite', registrar.secret), sign(req, 'accept', person.secret), sign(req, 'eligible', registrar.secret),
      ], at)
    }
    const state = enrol(enrol(start, 110), 120)
    const last = membershipManifest(state, 205)!
    expect(last.members).toHaveLength(2)
    expect(last.supersedes).toEqual([membershipManifest(state, 200)?.circleId])
    expect(membershipManifest(state, 221)).toBeUndefined()
    const resumed = enrol(enrol(state, 230), 240)
    expect(membershipManifest(resumed, 240)?.supersedes).toEqual([last.circleId])
  })

  it('leaves the public manifest unchanged after a private refusal or appeal', () => {
    const refused = apply(registry, join, [...consent(join), sign(join, 'refuse', registrar.secret)])
    const r = request(refused, 'appeal', 121)
    const result = apply(refused, r, [sign(r, 'appeal', applicant.secret), sign(r, 'overturn', reviewer.secret)])
    expect(membershipManifest(refused, 121)).toEqual(membershipManifest(registry, 121))
    expect(membershipManifest(result, 121)).toEqual(membershipManifest(registry, 121))
  })

  it('preserves the last expiry when refusing a former member a new term', () => {
    let state = createMembershipRegistry({ ...options, sponsorsRequired: 0 }, 100)
    for (const index of [1, 2]) {
      const seat = options.founders[index]
      const renewal = createMembershipRequest(state, 'renew', seat, 150)
      state = applyMembershipDecision(state, seat.seatId, renewal, [
        sign(renewal, 'invite', registrar.secret), sign(renewal, 'accept', founders[index].secret),
        sign(renewal, 'eligible', registrar.secret),
      ], 150)
    }
    const afterExpiry = membershipManifest(state, 205)!
    expect(afterExpiry.members).toHaveLength(2)
    const seat = options.founders[0]
    const reapply = createMembershipRequest(state, 'join', seat, 205)
    const refused = applyMembershipDecision(state, seat.seatId, reapply, [
      sign(reapply, 'invite', registrar.secret), sign(reapply, 'accept', founders[0].secret),
      sign(reapply, 'refuse', registrar.secret),
    ], 205)
    expect(membershipManifest(refused, 205)).toEqual(afterExpiry)
  })
})

describe.each(['refuse', 'revoke'] as const)('an independent appeal after a %s decision', decision => {
  function block() {
    if (decision === 'refuse') return apply(registry, join, [...consent(join), sign(join, 'refuse', registrar.secret)])
    const joined = apply(registry, join)
    const removal = request(joined, 'revoke', 120)
    expect(() => apply(joined, removal, [sign(removal, 'revoke', applicant.secret)])).toThrow()
    return apply(joined, removal, [sign(removal, 'revoke', registrar.secret)])
  }

  it('blocks both aliases and requires the affected key and appointed reviewer', () => {
    const blocked = block()
    expect(membershipManifest(blocked, 121)?.members).not.toContain(candidate.pubkey)
    expect(() => request(blocked, 'join', 121)).toThrow()
    expect(() => createMembershipRequest(blocked, 'join', { ...candidate, seatId: token() }, 121)).toThrow()
    expect(() => createMembershipRequest(blocked, 'join', { ...candidate, pubkey: key().pubkey }, 121)).toThrow()
    const appeal = request(blocked, 'appeal', 121)
    const file = sign(appeal, 'appeal', applicant.secret)
    const keep = sign(appeal, 'uphold', reviewer.secret)
    for (const endorsements of [[file], [keep], [file, sign(appeal, 'overturn', registrar.secret)]]) {
      expect(() => apply(blocked, appeal, endorsements)).toThrow()
    }
    const upheld = apply(blocked, appeal, [file, keep])
    expect(() => request(upheld, 'join', 122)).toThrow()
    expect(() => request(upheld, 'appeal', 122)).toThrow()
  })

  it('overturning allows a fresh application without automatically adding the key', () => {
    const blocked = block()
    const appeal = request(blocked, 'appeal', 121)
    const cleared = apply(blocked, appeal, [
      sign(appeal, 'appeal', applicant.secret), sign(appeal, 'overturn', reviewer.secret),
    ])
    expect(membershipManifest(cleared, 121)?.members).not.toContain(candidate.pubkey)
    expect(() => apply(cleared, join, approvals(join), 122)).toThrow()
    const fresh = request(cleared, 'join', 122)
    expect(membershipManifest(apply(cleared, fresh), 122)?.members).toContain(candidate.pubkey)
  })
})
