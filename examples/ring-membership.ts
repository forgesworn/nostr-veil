/**
 * Run after npm run build with node --import tsx examples/ring-membership.ts.
 * Each role signs on its own device in a real group. All keys here are disposable.
 */
import assert from 'node:assert/strict'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js'
import {
  applyMembershipDecision, createMembershipRegistry, createMembershipRequest,
  membershipManifest, signMembershipRequest as sign, verifyMembershipInvitation, verifyMembershipSignature,
  type MembershipRegistry,
} from 'nostr-veil/membership'
import { verifyCircleManifest } from 'nostr-veil/profiles'

function practiceKey() {
  const key = schnorr.utils.randomSecretKey()
  return { pubkey: bytesToHex(schnorr.getPublicKey(key)), secret: bytesToHex(key) }
}

const seatId = () => bytesToHex(randomBytes(32))
const registrar = practiceKey(), reviewer = practiceKey(), reporter = practiceKey()
const founders = Array.from({ length: 5 }, practiceKey)
const start = Math.floor(Date.now() / 1000)
const original = createMembershipRegistry({
  name: 'Local paper', purpose: 'Review submitted claims', profileIds: ['event-claim-verification'],
  registrar: registrar.pubkey, reviewer: reviewer.pubkey, sponsorsRequired: 2,
  termSeconds: 90 * 86_400, requestSeconds: 600,
  founders: founders.map(f => ({ pubkey: f.pubkey, seatId: seatId() })),
}, start)
const first = membershipManifest(original, start)!
assert(verifyCircleManifest(first, { now: start }).valid)

// The group shares this context independently of the invitation.
const context = {
  registryId: original.id, registrar: registrar.pubkey, rosterHash: first.circleId,
  pubkey: reporter.pubkey, action: 'join' as const,
}

// The editor looks up one stable random seat for this staff record. Keep both private.
const staff = new Map([['practice reporter', seatId()]])
const seat = { pubkey: reporter.pubkey, seatId: staff.get('practice reporter')! }
const request = createMembershipRequest(original, 'join', seat, start)
const invite = sign(request, 'invite', registrar.secret)

// Only the request and signed invitation go to the reporter.
assert(verifyMembershipInvitation(request, invite, context, start))
const consent = sign(request, 'accept', reporter.secret)
assert(verifyMembershipSignature(request, consent, 'accept', seat.pubkey))

// The editor rechecks the staff record. Two other members vouch for the reporter.
assert.equal(staff.get('practice reporter'), seat.seatId)
const approved = sign(request, 'eligible', registrar.secret)
const sponsors = founders.slice(0, 2).map(person => sign(request, 'sponsor', person.secret))
const signatures = [invite, consent, approved, ...sponsors]
const admitted = applyMembershipDecision(original, seat.seatId, request, signatures, start)

// Simulate a private store that accepts only one writer at a given revision.
// A real service needs one atomic conditional write in its database.
let stored = original
function commit(previous: MembershipRegistry, next: MembershipRegistry): boolean {
  if (stored.id !== previous.id || stored.revision !== previous.revision) return false
  stored = next
  return true
}
assert(commit(original, admitted))
assert.equal(commit(original, admitted), false)
assert.throws(() => applyMembershipDecision(stored, seat.seatId, request, signatures, start))
const second = membershipManifest(stored, start)!
assert(second.members.includes(reporter.pubkey))
assert.deepEqual(second.supersedes, [first.circleId])
console.log('Five founders admitted a sixth key. The same application cannot be used twice.')

// A removal changes the trusted roster. A successful appeal permits a fresh application.
const removal = createMembershipRequest(stored, 'revoke', seat, start + 1)
const revoked = applyMembershipDecision(stored, seat.seatId, removal, [
  sign(removal, 'revoke', registrar.secret),
], start + 1)
assert(commit(admitted, revoked))
const appeal = createMembershipRequest(stored, 'appeal', seat, start + 2)
const cleared = applyMembershipDecision(stored, seat.seatId, appeal, [
  sign(appeal, 'appeal', reporter.secret), sign(appeal, 'overturn', reviewer.secret),
], start + 2)
assert(commit(revoked, cleared))
const third = membershipManifest(stored, start + 2)!
assert.deepEqual(third, membershipManifest(revoked, start + 2))
assert.equal(third.circleId, first.circleId)
assert(!third.members.includes(reporter.pubkey))
assert.doesNotThrow(() => createMembershipRequest(stored, 'join', seat, start + 3))
console.log('The reviewer allowed another application. The roster still has five keys.')
