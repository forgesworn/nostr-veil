// In-memory private register. All roles are synthetic and run in one worker.
// The separate door transcript is a replay of the multi-process walkthrough.
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  applyMembershipDecision, createMembershipRegistry, createMembershipRequest, membershipManifest,
  signMembershipRequest as sign, verifyMembershipInvitation,
} from 'nostr-veil/membership'
import { issuer, registrar } from './blind.js'
import { freshSecret, issuerKeyPair, prepare, present, randomId, unblind } from './blind/protocol.js'

export async function practiceClub() {
  let now = 1_800_000_000
  const pub = (secret: string) => bytesToHex(schnorr.getPublicKey(hexToBytes(secret)))
  const organiser = freshSecret(), reviewer = freshSecret(), ticket = randomId()
  const cohort = { scope: 'reading-room', expiresAt: now + 120 }
  const { privateKey, publicKey } = await issuerKeyPair()
  const desk = issuer(privateKey, new Set([ticket]), cohort)
  const register = registrar(publicKey, cohort)
  const applicant = await prepare(publicKey, cohort)
  const response = await desk.issue({ ticket, blinded: applicant.blinded }, now)
  if (!response.signed) throw new Error('Missing pass')
  const second = await prepare(publicKey, cohort)
  const usedRefused = (await desk.issue({ ticket, blinded: second.blinded }, now)).error === 'ticket used'
  const pass = await unblind(publicKey, cohort, applicant, response.signed)
  const claim = present(applicant.secret, pass, register.challenge)
  if (await register.redeem(claim, now) !== 'enrolled') throw new Error('Ticket refused')
  const seat = { pubkey: claim.pubkey, seatId: randomId() }
  let club = createMembershipRegistry({
    name: 'Fictional reading room', purpose: 'Review the club newsletter', profileIds: ['event-claim-verification'],
    termSeconds: 86400, requestSeconds: 600, registrar: pub(organiser), reviewer: pub(reviewer), sponsorsRequired: 0,
    founders: Array.from({ length: 3 }, () => ({ pubkey: pub(freshSecret()), seatId: randomId() })),
  }, now)
  const member = () => club.records.find(r => r.pubkey === seat.pubkey)
  const active = () => membershipManifest(club, now)?.members.includes(seat.pubkey) === true
  function apply(action: 'join' | 'renew') {
    const request = createMembershipRequest(club, action, seat, ++now)
    const invite = sign(request, 'invite', organiser)
    const valid = verifyMembershipInvitation(request, invite, {
      action, registryId: club.id, registrar: pub(organiser), rosterHash: club.lastCircleId, pubkey: seat.pubkey,
    }, now)
    if (!valid || !register.roster().includes(seat.pubkey)) throw new Error('Invalid invitation')
    club = applyMembershipDecision(club, seat.seatId, request, [
      invite, sign(request, 'accept', applicant.secret), sign(request, 'eligible', organiser),
    ], now)
    return valid
  }
  const invitation = apply('join')
  const enrolled = active()
  const firstExpiry = member()!.expiresAt!
  apply('renew')
  const renewed = active() && member()!.expiresAt! > firstExpiry
  const revoke = createMembershipRequest(club, 'revoke', seat, ++now)
  club = applyMembershipDecision(club, seat.seatId, revoke, [sign(revoke, 'revoke', organiser)], now)
  const withdrawn = !active() && member()?.status === 'revoked'
  const appeal = createMembershipRequest(club, 'appeal', seat, ++now)
  club = applyMembershipDecision(club, seat.seatId, appeal, [
    sign(appeal, 'appeal', applicant.secret), sign(appeal, 'overturn', reviewer),
  ], now)
  const cleared = !active() && member()?.status === 'cleared'
  apply('join')
  return { invitation, usedRefused, enrolled, renewed, withdrawn, cleared, readmitted: active() }
}
