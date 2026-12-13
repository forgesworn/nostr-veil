import { describe, expect, it } from 'vitest'
import { bn254 } from '@noble/curves/bn254.js'
import { checkPresentation, runRoster, verifyMembershipProof } from '../../examples/research/roster.js'
import sample from '../../examples/research/roster/fixture.json'

describe('private admission against a jointly approved roster', () => {
  it('accepts the current member, refuses extra, removed and obsolete memberships', () => {
    expect(runRoster()).toMatchObject({
      accepted: true, extraRejected: true, revokedRejected: true, obsoleteRejected: true,
      replayRejected: true, members: 2048, validAlternatives: true,
    })
    for (const presentation of [sample.member, sample.extra, sample.revoked, sample.obsolete]) {
      expect(verifyMembershipProof(presentation)).toBe(true)
      expect(Object.keys(presentation).sort()).toEqual(['points', 'signals'])
    }
  })

  it('pins the challenge, room, expiry, both approvers and exact current record', () => {
    const { policy, roster, request, member, now } = sample
    const check = (overrides = {}) => checkPresentation({ policy, roster, request, now, ...overrides }, member, new Set())
    expect(check()).toBe(true)
    for (const value of [request.expiresAt, request.issuedAt - 1, NaN]) expect(check({ now: value })).toBe(false)
    expect(check({ request: { ...request, nonce: 'f'.repeat(64) } })).toBe(false)
    expect(check({ request: { ...request, room: 'studio' } })).toBe(false)
    expect(check({ policy: { ...policy, digest: '0'.repeat(64) } })).toBe(false)
    expect(check({ policy: { ...policy, approvers: Array(2).fill(policy.approvers[0]) } })).toBe(false)
    expect(check({ roster: { ...roster, signatures: roster.signatures.slice(0, 1) } })).toBe(false)
    expect(check({ roster: { ...roster, revision: roster.revision + 1 } })).toBe(false)
    expect(check({ roster: { ...roster, signatures: [...roster.signatures].reverse() } })).toBe(false)
    const spent = new Set<string>()
    const context = { policy, roster, request, now }
    expect(checkPresentation(context, sample.extra, spent)).toBe(false)
    expect(spent.size).toBe(0)
    expect(checkPresentation(context, member, spent)).toBe(true)
    expect(checkPresentation(context, member, spent)).toBe(false)
  })

  it('rejects changed public inputs, unbounded fields, malformed and non-canonical encodings', () => {
    const { points, signals } = sample.member
    expect(verifyMembershipProof({ points, signals, secret: 'not part of this proof' })).toBe(false)
    for (let index = 0; index < signals.length; index++) {
      expect(verifyMembershipProof({ points, signals: signals.map((s, i) => i === index ? String(BigInt(s) + 1n) : s) })).toBe(false)
    }
    for (const value of ['0' + points[0], '1'.repeat(9999), String(BigInt(points[0]) + bn254.fields.Fp.ORDER), '-1', null, 1]) {
      expect(verifyMembershipProof({ signals, points: [value, ...points.slice(1)] })).toBe(false)
    }
    for (const value of [null, {}, { points, signals: signals.slice(1) }, { points: points.slice(1), signals },
      { points: Array(8).fill('0'), signals }, { points, signals: [...signals, '0'] }]) expect(verifyMembershipProof(value)).toBe(false)
  })
})
