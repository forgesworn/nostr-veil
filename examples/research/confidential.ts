// Local synthetic experiment. Neither a Veil profile nor a production election.
import { agreement, planId, seal, type Plan } from './inclusion/witness.js'
import { computeKeyImage, lsagSign, lsagVerify } from '@forgesworn/ring-sig'
import { schnorr, secp256k1 } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { createTrustCircle } from 'nostr-veil/proof'
import {
  checkBit, checkHex, checkShare, checkVector, digest, encryptBit, point, proveShare,
} from './confidential/proofs.js'
import type {
  Ciphertext, ConfidentialElection, ConfidentialReport, EncryptedBallot, Receipt, Share,
} from './confidential/types.js'
export type * from './confidential/types.js'

const { BASE, ZERO, Fn } = secp256k1.Point
const threshold = 2
const minTurnout = 3

function fields(record: object, ...names: string[]) {
  if (Object.keys(record).length !== names.length || !names.every(name => Object.hasOwn(record, name))) {
    throw new Error('Unexpected fields')
  }
}

function publicKey(secret: string) {
  checkHex(secret)
  return bytesToHex(schnorr.getPublicKey(hexToBytes(secret)))
}

function signed(secret: Uint8Array, hash: string) {
  return bytesToHex(schnorr.sign(hexToBytes(hash), secret))
}

function authentic(key: string, hash: string, signature: string) {
  checkHex(signature, 128)
  return schnorr.verify(hexToBytes(signature), hexToBytes(hash), hexToBytes(key))
}

// Each role starts with the same independently pinned brief. Never infer the
// roster, collector or trustee keys from an incoming ballot or tally.
function context(election: ConfidentialElection) {
  fields(election, 'round', 'question', 'opensAt', 'closesAt', 'voters', 'collector', 'trustees')
  const { round, question, opensAt, closesAt, voters, collector, trustees } = election
  if (![round, question].every(s => typeof s === 'string' && s.length <= 512 && s.trim().length > 0 &&
    !/[\ud800-\udfff]/u.test(s))
    || !Number.isSafeInteger(opensAt) || !Number.isSafeInteger(closesAt) || opensAt < 0 || opensAt >= closesAt) {
    throw new Error('Invalid round, question or voting window')
  }
  if (!Array.isArray(voters) || voters.length < minTurnout || voters.length > 16) throw new Error('Invalid roster size')
  if (!Array.isArray(trustees) || trustees.length !== threshold) throw new Error('Two trustees required')
  for (const key of [...voters, collector]) {
    checkHex(key)
    point('02' + key)
  }
  const { members, circleId } = createTrustCircle(voters)
  const roles = new Set([...members, collector])
  let joint = ZERO
  for (const key of trustees) {
    fields(key, 'point', 'possession')
    joint = joint.add(point(key.point))
    const x = key.point.slice(2)
    if (!authentic(x, digest('trustee', key.point), key.possession)) throw new Error('Invalid trustee possession')
    roles.add(x)
  }
  if (roles.size !== members.length + 1 + threshold || joint.is0()) throw new Error('Require distinct role keys')
  const keys = trustees.map(t => t.point)
  const id = digest('election', round, question, opensAt, closesAt, circleId, collector, keys)
  return { id, members, collector, opensAt, closesAt, keys, joint }
}

type Context = ReturnType<typeof context>

export function electionId(election: ConfidentialElection) {
  return context(election).id
}

export function votingPlan(election: ConfidentialElection, witnesses: string[], appealsUntil: number): Plan {
  const { collector, opensAt, closesAt, voters, trustees } = election
  const plan: Plan = { kind: 'encrypted', subject: electionId(election), collector, witnesses,
    opensAt, closesAt, appealsUntil, members: [...voters].sort() }
  planId(plan)
  if (trustees.some(t => witnesses.includes(t.point.slice(2)))) throw new Error('Trustee cannot witness')
  return plan
}

function message(id: string, image: string, { pad, data, proof }: Ciphertext) {
  return digest('eligible', id, image, pad, data, proof)
}

function signBallot(ctx: Context, secret: string, image: string, encrypted: Ciphertext): EncryptedBallot {
  const index = ctx.members.indexOf(publicKey(secret))
  const { c0, responses } = lsagSign(message(ctx.id, image, encrypted), ctx.members, index, secret, ctx.id)
  return { ...encrypted, image, c0, responses }
}

/** Voter. The choice proof binds the key image so another eligible voter
 * cannot copy a ciphertext and proof, then wrap them in a new LSAG. */
export function cast(election: ConfidentialElection, secret: string, choice: 0 | 1) {
  const ctx = context(election)
  const voter = publicKey(secret)
  if (!ctx.members.includes(voter)) throw new Error('Voter is not eligible')
  const image = computeKeyImage(secret, voter, ctx.id)
  return signBallot(ctx, secret, image, encryptBit(ctx.id, image, ctx.joint, choice))
}

function checkedBallot(ctx: Context, ballot: EncryptedBallot) {
  fields(ballot, 'pad', 'data', 'proof', 'image', 'c0', 'responses')
  const { image, c0, responses } = ballot
  checkHex(image, 66)
  checkHex(c0)
  checkVector(responses, ctx.members.length)
  const { R, C } = checkBit(ctx.id, image, ctx.joint, ballot)
  const hash = message(ctx.id, image, ballot)
  if (!lsagVerify({ electionId: ctx.id, ring: ctx.members, keyImage: image, message: hash, c0, responses })) {
    throw new Error('Invalid eligibility signature')
  }
  return { id: digest('ballot', hash, c0, responses), R, C }
}

function open(ctx: Context, now: number) {
  return Number.isSafeInteger(now) && now >= ctx.opensAt && now < ctx.closesAt
}

function receiptHash(ctx: Context, id: string, receivedAt: number) {
  return digest('receipt', ctx.id, id, receivedAt)
}

function checkReceipt(ctx: Context, receipt: Receipt) {
  fields(receipt, 'id', 'receivedAt', 'signature')
  const { id, receivedAt, signature } = receipt
  checkHex(id)
  if (!open(ctx, receivedAt)) throw new Error('Invalid receipt time')
  const hash = receiptHash(ctx, id, receivedAt)
  if (!authentic(ctx.collector, hash, signature)) throw new Error('Invalid receipt signature')
  return hash
}

export function receiptMatches(election: ConfidentialElection, ballot: EncryptedBallot, receipt: Receipt) {
  try {
    const ctx = context(election)
    checkReceipt(ctx, receipt)
    return checkedBallot(ctx, ballot).id === receipt.id
  } catch {
    return false
  }
}

/** Collector. In-memory only. Share receipts separately with voters and witnesses. */
export function openBox(election: ConfidentialElection, secret: string) {
  const ctx = context(election)
  if (publicKey(secret) !== ctx.collector) throw new Error('Wrong collector')
  const entries = new Map<string, { ballot: EncryptedBallot, receipt: Receipt }>()
  return {
    submit(ballot: EncryptedBallot, now: number): Receipt {
      if (!open(ctx, now)) throw new Error('Outside voting window')
      const { id } = checkedBallot(ctx, ballot)
      const prior = entries.get(ballot.image)
      if (prior) {
        if (prior.receipt.id !== id) throw new Error('Ballot replay')
        return { ...prior.receipt }
      }
      const signature = signed(hexToBytes(secret), receiptHash(ctx, id, now))
      const receipt = { id, receivedAt: now, signature }
      entries.set(ballot.image, { ballot: structuredClone(ballot), receipt })
      return { ...receipt }
    },
    ballots: () => structuredClone(Array.from(entries.values(), entry => entry.ballot)),
  }
}

function witnessedReceipts(ctx: Context, receipts: Receipt[], now: number) {
  if (!Number.isSafeInteger(now) || now < ctx.closesAt) throw new Error('Poll has not closed')
  if (!Array.isArray(receipts) || receipts.length < minTurnout || receipts.length > ctx.members.length) {
    throw new Error('Invalid turnout')
  }
  const witnessed = Array.from(receipts, receipt => checkReceipt(ctx, receipt))
  if (new Set(receipts.map(r => r.id)).size !== receipts.length) throw new Error('Duplicate inclusion receipt')
  return witnessed.sort()
}

/** Commit to an independently obtained set of acknowledgements before
 * processing the collector's list. Inclusion still requires the ballots. */
export function witnessCommitment(election: ConfidentialElection, receipts: Receipt[], now: number) {
  const ctx = context(election)
  return digest('witness', ctx.id, witnessedReceipts(ctx, receipts, now))
}

// Rebuild both components from scratch. Nobody supplies a point for a trustee
// to decrypt. The separate witnesses' intake must match exactly, in either order.
export function verifiedClose(
  election: ConfidentialElection, ballots: EncryptedBallot[], receipts: Receipt[], now: number,
) {
  const ctx = context(election)
  if (!Array.isArray(ballots) || !Array.isArray(receipts) || ballots.length !== receipts.length) {
    throw new Error('Incomplete inclusion evidence')
  }
  const witnessed = witnessedReceipts(ctx, receipts, now)
  const images = new Set<string>()
  const ids = new Set<string>()
  let R = ZERO
  let C = ZERO
  for (const ballot of ballots) {
    const checked = checkedBallot(ctx, ballot)
    if (images.has(ballot.image)) throw new Error('Ballot replay')
    images.add(ballot.image)
    ids.add(checked.id)
    R = R.add(checked.R)
    C = C.add(checked.C)
  }
  for (const receipt of receipts) {
    if (!ids.delete(receipt.id)) throw new Error('Ballot inclusion mismatch')
  }
  if (R.is0() || C.is0()) throw new Error('Degenerate aggregate')
  const close = digest('close', ctx.id, witnessed, R.toHex(), C.toHex())
  return { R, C, close, keys: ctx.keys }
}

/** The local worker and the isolated trustee processes use the same proof of possession. */
export function trusteeKey(secret: Uint8Array) {
  const point = bytesToHex(secp256k1.getPublicKey(secret))
  return { point, possession: signed(secret, digest('trustee', point)) }
}

/** One fresh key per trustee and per round. A successful release locks this
 * instance to one verified set. Loss of either trustee stops the tally. */
export function createTrustee() {
  const secret = secp256k1.utils.randomSecretKey()
  const { point: key, possession } = trusteeKey(secret)
  let released: { close: string, share: Share } | undefined
  return {
    key: { point: key, possession },
    release(election: ConfidentialElection, ballots: EncryptedBallot[], receipts: Receipt[], now: number) {
      const { R, close, keys } = verifiedClose(election, ballots, receipts, now)
      if (!keys.includes(key)) throw new Error('Unknown trustee')
      if (released && released.close !== close) throw new Error('Trustee has already released another tally')
      released ??= { close, share: proveShare(close, R, key, Fn.fromBytes(secret)) }
      return structuredClone(released.share)
    },
  }
}

/** Independent reader. Derive the only accepted count from JSON records and a
 * separately agreed brief and receipt set. Any failure throws before a count. */
export function readTally(
  election: ConfidentialElection, ballots: EncryptedBallot[], receipts: Receipt[], shares: Share[], now: number,
) {
  if (!Array.isArray(shares) || shares.length !== threshold) throw new Error('Two shares required')
  const { R, C, close, keys } = verifiedClose(election, ballots, receipts, now)
  const outstanding = new Set(keys)
  let result = C
  for (const share of shares) {
    fields(share, 'trustee', 'factor', 'proof')
    if (!outstanding.delete(share.trustee)) throw new Error('Unknown or repeated share')
    result = result.subtract(checkShare(close, R, share))
  }
  const turnout = ballots.length
  let candidate = ZERO
  for (let ayes = 0; ayes <= turnout; ayes++) {
    if (result.equals(candidate)) return { turnout, ayes, noes: turnout - ayes }
    candidate = candidate.add(BASE)
  }
  throw new Error('Tally outside binary range')
}

function rejected(expected: string, attempt: () => unknown) {
  try {
    attempt()
    return false
  } catch (error) {
    if (error instanceof Error && error.message === expected) return true
    throw error
  }
}

/** Local lab only. One worker simulates independent roles and a synthetic clock.
 * The UI gets counts and check outcomes, never the private audit records. */
export function runConfidential(): ConfidentialReport {
  const fresh = () => bytesToHex(schnorr.utils.randomSecretKey())
  const voters = Array.from({ length: 4 }, fresh)
  const collector = fresh()
  const trustees = [createTrustee(), createTrustee()]
  const election = {
    round: 'reading-room', question: 'Open the reading room on Sunday?', opensAt: 10, closesAt: 20,
    voters: voters.map(publicKey), collector: publicKey(collector), trustees: trustees.map(t => t.key),
  }
  const box = openBox(election, collector)
  const votes = [1, 0, 1] as const
  const submissions = votes.map((bit, i) => cast(election, voters[i], bit))
  const receipts = submissions.map((ballot, i) => box.submit(ballot, 10 + i))

  // Add one more G to an encrypted yes and sign the new ciphertext as the
  // eligible voter. Its old proof no longer establishes a binary choice.
  const { image, pad, data, proof } = submissions[0]
  const two = signBallot(context(election), voters[0], image, { pad, data: point(data).add(BASE).toHex(), proof })
  const invalidChoiceRejected = rejected('Invalid choice proof', () => box.submit(two, 14))
  const replayRejected = rejected('Ballot replay', () => box.submit(cast(election, voters[0], 0), 15))
  const ballots = box.ballots()
  const earlyReleaseRejected = rejected('Poll has not closed', () => trustees[0].release(election, ballots, receipts, 19))
  const witnesses = [fresh(), fresh()]
  const plan = votingPlan(election, witnesses.map(publicKey), 30)
  const seals = witnesses.map(k => seal(plan, receipts, k, 30))
  const different = box.submit(cast(election, voters[3], 1), 16)
  const fork = seal(plan, [...receipts.slice(1), different], witnesses[1], 30)
  const splitRejected = rejected('Unconfirmed inclusion', () => agreement(plan, receipts, [seals[0], fork], 30))
  agreement(plan, receipts, seals, 30)
  const shares = trustees.map(t => t.release(election, ballots, receipts, 30))
  const singleShareRejected = rejected('Two shares required', () => readTally(election, ballots, receipts, shares.slice(0, 1), 30))
  const omissionRejected = rejected('Incomplete inclusion evidence', () => readTally(election, ballots.slice(1), receipts, shares, 30))
  const count = readTally(election, ballots, receipts, shares, 30)
  const verified = count.ayes === votes.filter(Boolean).length && count.turnout === votes.length
    && submissions.every((ballot, i) => receiptMatches(election, ballot, receipts[i]))
  return {
    eligible: voters.length, ...count, splitRejected, witnesses: witnesses.length, threshold, trustees: trustees.length, verified,
    singleShareRejected, earlyReleaseRejected, replayRejected, omissionRejected, invalidChoiceRejected,
  }
}
