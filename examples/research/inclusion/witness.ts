// Private receipt sets. The public event and encrypted ballot formats stay unchanged.
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  aggregateEventContributions, createTrustCircle, parseAssertion, validateAssertionStrict, verifyProof, verifySignedEvent,
  type Contribution, type SignedEvent, type TrustCircle,
} from 'nostr-veil'
import type { Receipt } from '../confidential.js'
import { checkHex, digest } from '../confidential/proofs.js'

export interface Plan {
  kind: 'rating' | 'encrypted'
  subject: string
  collector: string
  witnesses: string[]
  opensAt: number
  closesAt: number
  appealsUntil: number
  members: string[]
}

export interface Seal {
  witness: string
  commitment: string
  signature: string
}

function requireThat(condition: unknown): asserts condition {
  if (!condition) throw new Error('Unconfirmed inclusion')
}

const pub = (secret: string) => bytesToHex(schnorr.getPublicKey(hexToBytes(secret)))
const sign = (hash: string, secret: string) => bytesToHex(schnorr.sign(hexToBytes(hash), hexToBytes(secret)))
const bounds = { rank: { required: true, min: 0, max: 100, integer: true } }

export function planId(plan: Plan) {
  const { kind, subject, collector, witnesses, opensAt, closesAt, appealsUntil, members } = plan
  requireThat(Object.keys(plan).length === 8 && ['rating', 'encrypted'].includes(kind) &&
    [opensAt, closesAt, appealsUntil].every(t => Number.isSafeInteger(t) && t >= 0) &&
    opensAt < closesAt && closesAt < appealsUntil && Array.isArray(witnesses) && witnesses.length === 2 &&
    Array.isArray(members) && members.length >= 3 && members.length <= 16)
  checkHex(subject)
  const keys = [collector, ...witnesses, ...members]
  requireThat(new Set(keys).size === keys.length)
  for (const key of keys) {
    checkHex(key)
    schnorr.utils.lift_x(BigInt('0x' + key))
  }
  requireThat(members.every((m, i) => !i || m > members[i - 1]))
  return digest('private-receipts', kind, subject, collector, witnesses, opensAt, closesAt, appealsUntil, members)
}

export function ratingPlan(circle: TrustCircle, subject: string, collector: string, witnesses: string[],
  opensAt: number, closesAt: number, appealsUntil: number): Plan {
  requireThat(circle.scope === undefined && createTrustCircle(circle.members).circleId === circle.circleId)
  const plan: Plan = { kind: 'rating', subject, collector, witnesses, opensAt, closesAt, appealsUntil, members: [...circle.members] }
  planId(plan)
  return plan
}

function receiptHash(plan: Plan, id: string, receivedAt: number) {
  checkHex(id)
  requireThat(Number.isSafeInteger(receivedAt) && receivedAt >= plan.opensAt && receivedAt < plan.closesAt)
  return plan.kind === 'encrypted' ? digest('receipt', plan.subject, id, receivedAt)
    : digest('rating-receipt', planId(plan), id, receivedAt)
}

export function checkReceipt(plan: Plan, receipt: Receipt) {
  const { id, receivedAt, signature } = receipt
  requireThat(Object.keys(receipt).length === 3)
  const hash = receiptHash(plan, id, receivedAt)
  checkHex(signature, 128)
  requireThat(schnorr.verify(hexToBytes(signature), hexToBytes(hash), hexToBytes(plan.collector)))
  return hash
}

function commitment(plan: Plan, receipts: Receipt[], now: number) {
  const id = planId(plan)
  requireThat(Number.isSafeInteger(now) && now >= plan.appealsUntil && Array.isArray(receipts)
    && receipts.length >= 3 && receipts.length <= plan.members.length && new Set(receipts.map(r => r.id)).size === receipts.length)
  return digest('witnessed-close', id, receipts.map(r => checkReceipt(plan, r)).sort())
}

export function seal(plan: Plan, receipts: Receipt[], secret: string, now: number): Seal {
  const witness = pub(secret)
  requireThat(plan.witnesses.includes(witness))
  const hash = commitment(plan, receipts, now)
  return { witness, commitment: hash, signature: sign(hash, secret) }
}

export function agreement(plan: Plan, receipts: Receipt[], seals: Seal[], now: number) {
  const hash = commitment(plan, receipts, now)
  const expected = new Set(plan.witnesses)
  requireThat(Array.isArray(seals) && seals.length === expected.size)
  for (const record of seals) {
    checkHex(record.signature, 128)
    requireThat(Object.keys(record).length === 3 && expected.delete(record.witness) && record.commitment === hash &&
      schnorr.verify(hexToBytes(record.signature), hexToBytes(hash), hexToBytes(record.witness)))
  }
  return hash
}

function ratingId([, payload, image]: string[]) {
  const { c0, electionId, message, responses, domain } = JSON.parse(payload)
  return digest('rating-contribution', image, c0, electionId, message, responses, domain ?? null)
}

function contributionId(plan: Plan, rating: Contribution) {
  requireThat(plan.kind === 'rating' && Object.keys(rating).length === 3 &&
    ['keyImage', 'metrics', 'signature'].every(field => Object.hasOwn(rating, field)) &&
    Object.keys(rating.metrics).length === 1 && Object.hasOwn(rating.metrics, 'rank') &&
    Object.keys(rating.signature).every(k => ['keyImage', 'c0', 'responses', 'ring', 'message', 'electionId', 'domain'].includes(k)))
  const circle = createTrustCircle(plan.members)
  const template = aggregateEventContributions(circle, plan.subject, [rating], {
    proofVersion: 'v2', aggregate: 'median', contributionBounds: bounds,
  })
  return ratingId(template.tags.find(t => t[0] === 'veil-sig')!)
}

export function ratingReceiptMatches(plan: Plan, rating: Contribution, receipt: Receipt) {
  try {
    checkReceipt(plan, receipt)
    return contributionId(plan, rating) === receipt.id
  } catch { return false }
}

export function ratingReceipt(plan: Plan, secret: string, rating: Contribution, receivedAt: number): Receipt {
  requireThat(pub(secret) === plan.collector)
  const id = contributionId(plan, rating)
  return { id, receivedAt, signature: sign(receiptHash(plan, id, receivedAt), secret) }
}

export function readRating(plan: Plan, circle: TrustCircle, receipts: Receipt[], seals: Seal[], event: SignedEvent, now: number) {
  agreement(plan, receipts, seals, now)
  requireThat(plan.kind === 'rating' && circle.circleId === createTrustCircle(plan.members).circleId &&
    event.pubkey === plan.collector && event.created_at >= plan.closesAt && event.created_at <= now &&
    verifySignedEvent(event) && validateAssertionStrict(event).valid)
  const parsed = parseAssertion(event)
  requireThat(parsed.subject === plan.subject && Object.keys(parsed.metrics).length === 1)
  const result = verifyProof(event, {
    expectedKind: 30383, requireProofVersion: 'v2', acceptedCircleIds: [circle.circleId],
    requireAggregate: 'median', contributionBounds: bounds,
  })
  requireThat(result.valid && result.distinctSigners === receipts.length)
  const expected = new Set(receipts.map(r => r.id))
  for (const tag of event.tags) if (tag[0] === 'veil-sig') requireThat(expected.delete(ratingId(tag)))
  requireThat(!expected.size)
  return Number(parsed.metrics.rank)
}
