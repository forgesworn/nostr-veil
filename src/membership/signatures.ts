import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'
import { isProblem, plainCopy, plainRules } from '../profiles/plain-data.js'
import type { MembershipIntent, MembershipInvitationContext, MembershipRequest, MembershipSignature } from './types.js'

const rules = plainRules({ root: 'membership', nullPrototype: true, keepUndefinedFields: true })

export function readData<T>(value: T): T {
  const data = plainCopy(value, 'membership', new Set(), 0, rules)
  if (isProblem(data)) throw new Error(data.problem)
  return data.copy as T
}

export function checkHex(value: string): void {
  if (typeof value !== 'string' || !/^[0-9a-f]{64}$/.test(value)) {
    throw new Error('Expected 64 lowercase hex characters')
  }
}

export function checkPubkey(value: string): void {
  checkHex(value)
  schnorr.utils.lift_x(BigInt('0x' + value))
}

export function checkNumber(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Expected a non-negative safe integer')
}

export function commitment(nonce: string, seatId: string): string {
  checkHex(seatId)
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify(['nostr-veil/seat/v1', nonce, seatId]))))
}

export function readRequest(input: MembershipRequest): MembershipRequest {
  const r = readData(input)
  if (r.version !== 1 || Object.keys(r).length !== 12 || !['join', 'renew', 'revoke', 'appeal'].includes(r.action)) {
    throw new Error('Unknown membership request')
  }
  for (const value of [r.registryId, r.rosterHash, r.seatCommitment, r.nonce]) checkHex(value)
  checkPubkey(r.pubkey)
  for (const value of [r.revision, r.issuedAt, r.expiresAt, r.sponsorsRequired]) checkNumber(value)
  if (r.expiresAt <= r.issuedAt) throw new Error('Invalid request window')
  if (r.action === 'join' || r.action === 'renew') {
    if (r.termEndsAt === null || r.termEndsAt <= r.expiresAt) throw new Error('Invalid membership term')
    checkNumber(r.termEndsAt)
  } else if (r.termEndsAt !== null) throw new Error('Unexpected membership term')
  return r
}

const intents: readonly MembershipIntent[] = [
  'invite', 'accept', 'eligible', 'refuse', 'sponsor', 'revoke', 'appeal', 'uphold', 'overturn',
]

// Fixed field order, independent of the order in which JSON properties arrive.
// These signatures are private messages, never relay events.
function digest(r: MembershipRequest, intent: MembershipIntent): Uint8Array {
  if (!intents.includes(intent)) throw new Error('Unknown membership intent')
  return sha256(utf8ToBytes(JSON.stringify([
    'nostr-veil/membership/v1', intent, r.registryId, r.revision, r.rosterHash, r.action,
    r.pubkey, r.seatCommitment, r.nonce, r.issuedAt, r.expiresAt, r.termEndsAt, r.sponsorsRequired,
  ])))
}

/** Bytes for a BIP-340 signer. Review the request and intent locally before signing. */
export function membershipSigningDigest(request: MembershipRequest, intent: MembershipIntent): Uint8Array {
  return digest(readRequest(request), intent)
}

export function signMembershipRequest(
  request: MembershipRequest, intent: MembershipIntent, privateKey: string,
): MembershipSignature {
  checkHex(privateKey)
  const secret = hexToBytes(privateKey)
  const sig = schnorr.sign(membershipSigningDigest(request, intent), secret)
  return Object.freeze({ intent, pubkey: bytesToHex(schnorr.getPublicKey(secret)), sig: bytesToHex(sig) })
}

export function validSignature(request: MembershipRequest, signature: MembershipSignature): boolean {
  const { sig, pubkey, intent } = signature
  checkHex(pubkey)
  return Object.keys(signature).length === 3 && typeof sig === 'string' && /^[0-9a-f]{128}$/.test(sig)
    && schnorr.verify(hexToBytes(sig), digest(request, intent), hexToBytes(pubkey))
}

/** Checks a detached signature only. applyMembershipDecision checks live eligibility and time. */
export function verifyMembershipSignature(
  request: MembershipRequest, signature: MembershipSignature, intent: MembershipIntent, pubkey: string,
): boolean {
  try {
    const signed = readData(signature)
    return signed.intent === intent && signed.pubkey === pubkey && validSignature(readRequest(request), signed)
  } catch {
    return false
  }
}

/** Check the registrar's invitation before consenting. Pin the context through a trusted channel. */
export function verifyMembershipInvitation(
  request: MembershipRequest, invitation: MembershipSignature, context: MembershipInvitationContext,
  now = Math.floor(Date.now() / 1000),
): boolean {
  try {
    checkNumber(now)
    const r = readRequest(request)
    const expected = readData(context)
    return (r.action === 'join' || r.action === 'renew') && r.action === expected.action
      && r.pubkey === expected.pubkey && r.registryId === expected.registryId && r.rosterHash === expected.rosterHash
      && r.issuedAt <= now && now <= r.expiresAt
      && verifyMembershipSignature(r, invitation, 'invite', expected.registrar)
  } catch {
    return false
  }
}
