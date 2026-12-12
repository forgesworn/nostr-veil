import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js'
import {
  aggregateEventContributions, contributeEventAssertion, createTrustCircle,
  verifyCircleManifest, verifyProof, type EventTemplate,
} from '../../../src/index.js'
import {
  applyMembershipDecision, createMembershipRegistry, createMembershipRequest,
  membershipManifest, signMembershipRequest as sign, verifyMembershipInvitation, verifyMembershipSignature,
  type MembershipRequest, type MembershipSignature,
} from 'nostr-veil/membership'

export type Policy = 'newsroom' | 'conference' | 'community'

const day = 86_400
const token = () => bytesToHex(randomBytes(32))
function practiceKey() {
  const secret = schnorr.utils.randomSecretKey()
  return { pub: bytesToHex(schnorr.getPublicKey(secret)), priv: bytesToHex(secret) }
}

// Closed role-play with a simulated clock. Only the exercise holds all parties' secrets.
export function createExercise(policy: Policy) {
  const current = Array.from({ length: 5 }, practiceKey)
  const applicant = practiceKey(), registrar = practiceKey(), reviewer = practiceKey()
  const sponsors = policy === 'community' ? current.slice(0, 2) : []
  const seat = { pubkey: applicant.pub, seatId: token() }
  let now = Math.floor(Date.now() / 1000)
  let registry = createMembershipRegistry({
    name: 'Practice circle', purpose: 'Score a sample note', profileIds: ['event-claim-verification'],
    termSeconds: 30 * day, requestSeconds: 600, registrar: registrar.pub, reviewer: reviewer.pub,
    founders: current.map(m => ({ pubkey: m.pub, seatId: token() })), sponsorsRequired: sponsors.length,
  }, now)
  function manifest() {
    const value = membershipManifest(registry, now)
    if (!value || !verifyCircleManifest(value, { now }).valid) throw new Error('No active practice roster')
    return value
  }
  function consent(r: MembershipRequest, action: 'join' | 'renew') {
    const invite = sign(r, 'invite', registrar.priv)
    const context = {
      registryId: registry.id, registrar: registrar.pub, rosterHash: manifest().circleId, pubkey: seat.pubkey, action,
    }
    if (!verifyMembershipInvitation(r, invite, context, now)) throw new Error('Invalid invitation')
    return [invite, sign(r, 'accept', applicant.priv)]
  }
  function apply(r: MembershipRequest, signatures: MembershipSignature[]) {
    registry = applyMembershipDecision(registry, seat.seatId, r, signatures, now)
    return manifest()
  }
  let pending: MembershipRequest | undefined
  let signatures: MembershipSignature[] = []
  const approvals = new Map<number, MembershipSignature>()
  let example: EventTemplate | undefined
  const required = sponsors.length || 1

  return {
    before: manifest(), applicant: seat.pubkey, required,
    prove() {
      if (pending || example) return false
      pending = createMembershipRequest(registry, 'join', seat, now)
      signatures = consent(pending, 'join')
      return verifyMembershipSignature(pending, signatures[1], 'accept', seat.pubkey)
    },
    authorise(index: number, eligible: boolean) {
      if (pending?.action !== 'join' || !eligible || approvals.has(index)) return false
      const person = sponsors.length ? sponsors[index] : index === 0 ? registrar : undefined
      if (!person) return false
      const intent = sponsors.length ? 'sponsor' : 'eligible'
      const signature = sign(pending, intent, person.priv)
      if (!verifyMembershipSignature(pending, signature, intent, person.pub)) return false
      approvals.set(index, signature)
      return true
    },
    admit() {
      if (pending?.action !== 'join' || approvals.size !== required) return
      // In the community exercise the registrar checks the sponsorship rule.
      if (sponsors.length) signatures.push(sign(pending, 'eligible', registrar.priv))
      const after = apply(pending, [...signatures, ...approvals.values()])
      pending = undefined
      approvals.clear()
      const circle = createTrustCircle([...after.members])
      const subject = token()
      const options = { proofVersion: 'v2' } as const
      const scores = [applicant, ...current.slice(0, 2)].map(({ pub, priv }, index) =>
        contributeEventAssertion(circle, subject, { rank: 75 + index }, priv, circle.members.indexOf(pub), options))
      example = aggregateEventContributions(circle, subject, scores, options)
      return after
    },
    check(acceptedCircleId: string) {
      if (!example) return false
      const proof = verifyProof(example, {
        acceptedCircleIds: [acceptedCircleId], requireProofVersion: 'v2', expectedKind: 30383, requireAggregate: 'median',
      })
      return proof.valid && proof.distinctSigners >= 3
    },
    termEndsAt() {
      return registry.records.find(r => r.pubkey === seat.pubkey)?.expiresAt
    },
    renew() {
      now += 7 * day
      const r = createMembershipRequest(registry, 'renew', seat, now)
      return apply(r, [...consent(r, 'renew'), sign(r, 'eligible', registrar.priv),
        ...sponsors.map(s => sign(r, 'sponsor', s.priv))])
    },
    revoke() {
      const r = createMembershipRequest(registry, 'revoke', seat, now)
      return apply(r, [sign(r, 'revoke', registrar.priv)])
    },
    appeal() {
      pending = createMembershipRequest(registry, 'appeal', seat, now)
      signatures = [sign(pending, 'appeal', applicant.priv)]
    },
    resolve(outcome: 'uphold' | 'overturn') {
      if (pending?.action !== 'appeal') throw new Error('No pending appeal')
      const result = apply(pending, [...signatures, sign(pending, outcome, reviewer.priv)])
      pending = undefined
      if (outcome === 'overturn') example = undefined
      return result
    },
  }
}
