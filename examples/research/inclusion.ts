// Local experiment only. The receipt and collector snapshot are private side records.
// No new fields on the advisory motion, the NIP-85 assertion or its proof.
import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  NIP85_KINDS, buildAdvisoryMotion, contributeEventAssertion, createAdvisoryVote, createTrustCircle,
  parseAssertion, signEvent, validateAssertionStrict,
  type AdvisoryVote, type Contribution, type RecordedAdvisoryBallot, type SignedEvent,
} from 'nostr-veil'

export interface Receipt {
  motionId: string
  keyImage: string
  commitment: string
  receivedAt: number
  signature: string
}

interface Entry {
  record: RecordedAdvisoryBallot
  receipt: Receipt
}

export interface CollectorIntake {
  receipts: Receipt[]
  signature: string
}

interface CollectorDifference {
  shared: number
  onlyFirst: number
  onlySecond: number
}

export interface InclusionCheck {
  kind: typeof NIP85_KINDS.EVENT
  metric: 'rank'
  value: number
  turnout: number
  ayes: number
  noes: number
  matched: number
  missing: number
  unwitnessed: number
}

export interface InclusionReport {
  receipts: number
  retryMatched: boolean
  conflictRejected: boolean
  collectors: CollectorDifference & { agreedAfterRestore: boolean }
  decisions: Record<'complete' | 'omitted' | 'substituted' | 'split' | 'fork' | 'pending' | 'appealed', Decision>
  complete: InclusionCheck
  omitted: InclusionCheck
  substituted: InclusionCheck
}

function digest(purpose: 'ballot' | 'receipt' | 'snapshot' | 'intake' | 'close', ...fields: unknown[]) {
  const tuple = ['nostr-veil:research:inclusion:v1', purpose, ...fields]
  return sha256(new TextEncoder().encode(JSON.stringify(tuple)))
}

// Once Veil verifies the LSAG, these fields are available in both the submitted
// contribution and the published veil-sig. The signed message binds the circle,
// motion, NIP-85 kind, subject hint and vote. JSON object key order is immaterial.
type ProofFields = Omit<Contribution['signature'], 'keyImage' | 'ring'>
function commitment(image: string, proof: ProofFields) {
  return bytesToHex(digest('ballot', image, proof.c0, proof.electionId, proof.message, proof.responses, proof.domain ?? null))
}

function receiptDigest(collector: string, receipt: Omit<Receipt, 'signature'>) {
  return digest('receipt', collector, receipt.motionId, receipt.keyImage, receipt.commitment, receipt.receivedAt)
}

function authentic(vote: AdvisoryVote, collector: string, receipt: Receipt): boolean {
  try {
    return receipt.motionId === vote.motionId
      && Number.isSafeInteger(receipt.receivedAt) && receipt.receivedAt >= vote.opensAt && receipt.receivedAt < vote.closesAt
      && typeof receipt.keyImage === 'string' && /^[0-9a-f]{66}$/.test(receipt.keyImage)
      && typeof receipt.commitment === 'string' && /^[0-9a-f]{64}$/.test(receipt.commitment)
      && schnorr.verify(hexToBytes(receipt.signature), receiptDigest(collector, receipt), hexToBytes(collector))
  } catch {
    return false
  }
}

function verifiedReceipts(vote: AdvisoryVote, collector: string, receipts: readonly Receipt[]) {
  const witnessed = new Map<string, Receipt>()
  for (const receipt of receipts) {
    if (!authentic(vote, collector, receipt)) throw new Error('Invalid receipt')
    const prior = witnessed.get(receipt.keyImage)
    if (prior && (prior.commitment !== receipt.commitment || prior.receivedAt !== receipt.receivedAt)) {
      throw new Error('Conflicting receipts')
    }
    witnessed.set(receipt.keyImage, receipt)
  }
  return witnessed
}

// Sign the set too. Otherwise dropping a valid receipt in transit would look
// exactly like a disagreement between the two collectors.
function intakeDigest(vote: AdvisoryVote, collector: string, receipts: Iterable<Receipt>) {
  const pairs = Array.from(receipts, receipt => receipt.keyImage + ':' + receipt.commitment).sort()
  return digest('intake', collector, vote.motionId, pairs)
}

function verifiedIntake(vote: AdvisoryVote, collector: string, intake: CollectorIntake) {
  const byImage = verifiedReceipts(vote, collector, intake.receipts)
  const hash = intakeDigest(vote, collector, byImage.values())
  if (!schnorr.verify(hexToBytes(intake.signature), hash, hexToBytes(collector))) throw new Error('Invalid intake')
  return byImage
}

/** The witness pins both keys independently. A difference authorises no merge. */
export function compareCollectors(
  vote: AdvisoryVote, firstKey: string, secondKey: string, first: CollectorIntake, second: CollectorIntake,
): CollectorDifference {
  if (firstKey === secondKey || ![firstKey, secondKey].every(key => typeof key === 'string' && /^[0-9a-f]{64}$/.test(key))) {
    throw new Error('Two distinct collector keys required')
  }
  const a = verifiedIntake(vote, firstKey, first)
  const b = verifiedIntake(vote, secondKey, second)
  let shared = 0
  for (const [image, receipt] of a) {
    if (b.get(image)?.commitment === receipt.commitment) shared++
  }
  return { shared, onlyFirst: a.size - shared, onlySecond: b.size - shared }
}

/** A voter with the original contribution can check what the collector acknowledged. */
export async function receiptMatches(vote: AdvisoryVote, collector: string, receipt: Receipt, ballot: Contribution) {
  if (!authentic(vote, collector, receipt)) return false
  const result = await vote.acceptBallot(ballot, ({ contribution }) =>
    receipt.keyImage === contribution.keyImage
      && receipt.commitment === commitment(contribution.keyImage, contribution.signature), receipt.receivedAt)
  return result.accepted
}

/** Single-process simulation. An authenticated JSON snapshot can still be rolled back. */
export async function openCollector(vote: AdvisoryVote, secret: string, snapshot?: string) {
  const key = hexToBytes(secret)
  const collector = bytesToHex(schnorr.getPublicKey(key))
  const byImage = new Map<string, Entry>()
  const snapshotDigest = (entries: Entry[]) => digest('snapshot', collector, vote.motionId, entries)

  if (snapshot !== undefined) {
    if (snapshot.length > 4_000_000) throw new Error('Oversized snapshot')
    const { entries, signature } = JSON.parse(snapshot) as { entries: Entry[], signature: string }
    if (!Array.isArray(entries) || entries.length > 100
      || !schnorr.verify(hexToBytes(signature), snapshotDigest(entries), hexToBytes(collector))) {
      throw new Error('Invalid snapshot')
    }
    for (const { record, receipt } of entries) {
      if (record.motionId !== vote.motionId || record.receivedAt !== receipt.receivedAt || byImage.has(receipt.keyImage)
        || !await receiptMatches(vote, collector, receipt, record.contribution)) {
        throw new Error('Invalid snapshot entry')
      }
      byImage.set(receipt.keyImage, { record, receipt })
    }
  }

  return {
    records: () => structuredClone([...byImage.values()].map(entry => entry.record)),
    intake(): CollectorIntake {
      const receipts = Array.from(byImage.values(), entry => ({ ...entry.receipt }))
      const signature = bytesToHex(schnorr.sign(intakeDigest(vote, collector, receipts), key))
      return { receipts, signature }
    },
    snapshot() {
      const entries = [...byImage.values()]
      const signature = bytesToHex(schnorr.sign(snapshotDigest(entries), key))
      return JSON.stringify({ entries, signature })
    },
    async submit(input: Contribution, now: number): Promise<Receipt> {
      // No await between lookup and insertion. An identical retry gets the original
      // receipt, including the original time and signature, while voting is open.
      const result = await vote.acceptBallot(input, record => {
        const { keyImage, signature } = record.contribution
        const hash = commitment(keyImage, signature)
        const prior = byImage.get(keyImage)
        if (prior) return prior.receipt.commitment === hash
        const fields = { motionId: record.motionId, keyImage, commitment: hash, receivedAt: record.receivedAt }
        const receipt = { ...fields, signature: bytesToHex(schnorr.sign(receiptDigest(collector, fields), key)) }
        byImage.set(keyImage, { record, receipt })
        return true
      }, now)
      if (!result.accepted) {
        throw new Error(result.reason === 'ballot-not-recorded' ? 'Conflicting ballot' : result.reason)
      }
      return { ...byImage.get(result.keyImage)!.receipt }
    },
  }
}

/** Witness with pinned public information and separately retained receipts. */
export function reconcile(
  vote: AdvisoryVote, collector: string, receipts: readonly Receipt[], tally: SignedEvent, now: number,
): InclusionCheck {
  const verified = vote.verifyTally(tally, now)
  if (!verified.valid || tally.kind !== NIP85_KINDS.EVENT || !validateAssertionStrict(tally).valid) {
    throw new Error('Invalid advisory tally')
  }
  const { subject, metrics } = parseAssertion(tally)
  const hints = tally.tags.filter(tag => tag[0] === 'e')
  if (subject !== vote.motionId || hints.length !== 1 || hints[0][1] !== subject
    || Number(metrics.rank) !== verified.ayes) throw new Error('Invalid NIP-85 assertion')

  const witnessed = verifiedReceipts(vote, collector, receipts)
  let matched = 0
  for (const [name, payload, image] of tally.tags) {
    if (name !== 'veil-sig') continue
    const expected = witnessed.get(image)
    if (expected && expected.commitment === commitment(image, JSON.parse(payload))) matched++
  }
  const { turnout, ayes, noes } = verified
  return {
    kind: tally.kind, metric: 'rank', value: Number(metrics.rank), turnout, ayes, noes,
    matched, missing: witnessed.size - matched, unwitnessed: turnout - matched,
  }
}

export interface ClosePolicy {
  collectors: [string, string]
  appealUntil: number
}

export interface Seal {
  collector: string
  intake: CollectorIntake
  signature: string
}

export type Observation = { seenAt: number } & (
  | { type: 'seal', value: Seal }
  | { type: 'tally', value: SignedEvent }
  | { type: 'appeal', value: Receipt }
)

type Decision = 'accepted' | 'appeals-open' | 'incomplete' | 'collector-disagreement'
  | 'forked-close' | 'receipt-conflict' | 'ballot-mismatch'

export function validateClosePolicy(vote: AdvisoryVote, policy: ClosePolicy) {
  const { collectors, appealUntil } = policy
  if (!Array.isArray(collectors) || collectors.length !== 2 || collectors[0] === collectors[1]
    || !collectors.every(key => typeof key === 'string' && /^[0-9a-f]{64}$/.test(key))
    || !Number.isSafeInteger(appealUntil) || appealUntil <= vote.closesAt) throw new Error('Invalid close policy')
}

// Bind a final set to the motion, both appointments and the appeal deadline.
// Include each original acceptance time so even a different valid receipt for
// the same contribution cannot be substituted under the seal.
function sealDigest(vote: AdvisoryVote, policy: ClosePolicy, collector: string, receipts: Iterable<Receipt>) {
  const entries = Array.from(receipts, r => [r.keyImage, r.commitment, r.receivedAt]).sort()
  return digest('close', vote.motionId, policy.collectors, policy.appealUntil, collector, entries)
}

export function sealIntake(vote: AdvisoryVote, policy: ClosePolicy, secret: string, intake: CollectorIntake, now: number): Seal {
  validateClosePolicy(vote, policy)
  const key = hexToBytes(secret)
  const collector = bytesToHex(schnorr.getPublicKey(key))
  if (!policy.collectors.includes(collector) || !Number.isSafeInteger(now) || now < vote.closesAt
    || now >= policy.appealUntil) throw new Error('Cannot seal intake')
  const set = verifiedIntake(vote, collector, intake)
  const signature = bytesToHex(schnorr.sign(sealDigest(vote, policy, collector, set.values()), key))
  return { collector, intake, signature }
}

/** Replay the witness's private log. Keep the first delivery of each verified
 * statement, including any conflicting ones. seenAt comes from the witness. */
export function reviewClose(vote: AdvisoryVote, policy: ClosePolicy, log: Observation[], now: number) {
  validateClosePolicy(vote, policy)
  if (!Number.isSafeInteger(now)) throw new Error('Invalid witness time')
  const retained = new Map<string, Observation>()
  const sets = new Map<string, Map<string, Receipt>>()
  const appeals: [string, Receipt][] = []
  const tallies: { event: SignedEvent, seenAt: number }[] = []
  let fork = false
  for (const item of log) {
    if (!Number.isSafeInteger(item.seenAt) || item.seenAt < vote.closesAt || item.seenAt >= policy.appealUntil
      || item.seenAt > now) throw new Error('Outside appeal window')
    let id: string
    if (item.type === 'tally') {
      tallies.push({ event: item.value, seenAt: item.seenAt })
      id = 'tally:' + item.value.id
    } else if (item.type === 'seal') {
      const { collector, intake, signature } = item.value
      if (!policy.collectors.includes(collector)) throw new Error('Unappointed collector')
      const set = verifiedIntake(vote, collector, intake)
      const hash = sealDigest(vote, policy, collector, set.values())
      if (!schnorr.verify(hexToBytes(signature), hash, hexToBytes(collector))) throw new Error('Invalid seal')
      id = 'seal:' + bytesToHex(hash)
      if (sets.has(collector) && !retained.has(id)) fork = true
      sets.set(collector, set)
    } else if (item.type === 'appeal') {
      const collector = policy.collectors.find(key => authentic(vote, key, item.value))
      if (!collector) throw new Error('Invalid receipt')
      id = 'appeal:' + bytesToHex(receiptDigest(collector, item.value))
      appeals.push([collector, item.value])
    } else throw new Error('Unknown observation')
    if (!retained.has(id)) retained.set(id, item)
  }

  const [first, second] = policy.collectors
  const a = sets.get(first)
  const b = sets.get(second)
  // Verify every delivery before diagnosing a fork, even a repeated event ID.
  let check: InclusionCheck | undefined
  for (const { event, seenAt } of tallies) {
    check = reconcile(vote, first, a ? [...a.values()] : [], event, seenAt)
    if (event.id !== tallies[0].event.id) fork = true
  }
  function decide(): Decision {
    if (fork) return 'forked-close'
    if (!a || !b || !check) return 'incomplete'
    if (a.size !== b.size || [...a].some(([image, receipt]) =>
      b.get(image)?.commitment !== receipt.commitment)) return 'collector-disagreement'
    for (const [key, receipt] of appeals) {
      const found = sets.get(key)?.get(receipt.keyImage)
      if (found?.commitment !== receipt.commitment || found.receivedAt !== receipt.receivedAt) return 'receipt-conflict'
    }
    if (check.missing || check.unwitnessed) return 'ballot-mismatch'
    return now < policy.appealUntil ? 'appeals-open' : 'accepted'
  }
  return { decision: decide(), log: [...retained.values()] }
}

function keyPair() {
  const key = schnorr.utils.randomSecretKey()
  return { secret: bytesToHex(key), pubkey: bytesToHex(schnorr.getPublicKey(key)) }
}

/** Four synthetic voters and one local worker simulating all roles and times. */
export async function runInclusion(): Promise<InclusionReport> {
  const organiser = keyPair()
  const collector = keyPair()
  const secondCollector = keyPair()
  const voters = Array.from({ length: 4 }, keyPair)
  const circle = createTrustCircle(voters.map(voter => voter.pubkey))
  const motion = signEvent(buildAdvisoryMotion({
    roundId: 'inclusion', question: 'Open the meeting an hour earlier?',
    circleId: circle.circleId, quorum: 2, opensAt: 10, closesAt: 20,
  }), organiser.secret)
  const vote = createAdvisoryVote(motion, circle, organiser.pubkey)
  function cast(index: number, rank: number) {
    const voter = voters[index]
    return contributeEventAssertion(circle, motion.id, { rank }, voter.secret,
      circle.members.indexOf(voter.pubkey), { proofVersion: 'v2' })
  }

  const box = await openCollector(vote, collector.secret)
  const other = await openCollector(vote, secondCollector.secret)
  const first = cast(0, 1)
  const second = cast(1, 0)
  const receipts = [await box.submit(first, 11), await box.submit(second, 12)]
  await other.submit(second, 11)
  await other.submit(first, 13)
  const restored = await openCollector(vote, collector.secret, box.snapshot())
  const peer = await openCollector(vote, secondCollector.secret, other.snapshot())
  const retry = await restored.submit(first, 14)
  const retryMatched = retry.signature === receipts[0].signature && await receiptMatches(vote, collector.pubkey, retry, first)
  const compare = () => compareCollectors(vote, collector.pubkey, secondCollector.pubkey, restored.intake(), peer.intake())
  const initial = compare()
  const agreedAfterRestore = initial.shared === receipts.length && initial.onlyFirst === 0 && initial.onlySecond === 0
  let conflictRejected = false
  try {
    await restored.submit(cast(0, 0), 15)
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'Conflicting ballot') throw error
    conflictRejected = true
  }

  // Each collector now accepts a different third aye. Keep the first collector's
  // receipts for the separate witness checks against organiser-signed results.
  receipts.push(await restored.submit(cast(2, 1), 16))
  await peer.submit(cast(3, 1), 17)
  const records = restored.records()
  const publish = (ballots: RecordedAdvisoryBallot[], time = 20) =>
    signEvent(vote.buildTally(ballots, time), organiser.secret)
  const complete = publish(records)
  const omitted = publish(records.slice(0, -1))
  const substituted = publish(peer.records())
  const check = (tally: SignedEvent) => reconcile(vote, collector.pubkey, receipts, tally, 20)

  // Independent alternatives. In the agreement branch the second collector
  // accepted the same third ballot. In the appeal branch both rolled back.
  const agreed = await openCollector(vote, secondCollector.secret, other.snapshot())
  await agreed.submit(records[2].contribution, 17)
  const policy: ClosePolicy = { collectors: [collector.pubkey, secondCollector.pubkey], appealUntil: 30 }
  const seal = (secret: string, box: typeof restored): Observation =>
    ({ type: 'seal', value: sealIntake(vote, policy, secret, box.intake(), 20), seenAt: 21 })
  const firstSeal = seal(collector.secret, restored)
  const secondSeal = seal(secondCollector.secret, agreed)
  const decide = (events: SignedEvent[], now = 30) => reviewClose(vote, policy, [
    firstSeal, secondSeal, ...events.map(value => ({ type: 'tally' as const, value, seenAt: 22 })),
  ], now).decision
  return {
    receipts: receipts.length, retryMatched, conflictRejected,
    collectors: { agreedAfterRestore, ...compare() },
    complete: check(complete), omitted: check(omitted), substituted: check(substituted),
    decisions: {
      complete: decide([complete]), omitted: decide([omitted]), substituted: decide([substituted]),
      pending: decide([complete], 29), fork: decide([complete, publish(records, 21)]),
      split: reviewClose(vote, policy, [
        firstSeal, seal(secondCollector.secret, peer), { type: 'tally', value: complete, seenAt: 22 },
      ], 30).decision,
      appealed: reviewClose(vote, policy, [
        seal(collector.secret, box), seal(secondCollector.secret, other), { type: 'tally', value: omitted, seenAt: 22 },
        { type: 'appeal', value: receipts[2], seenAt: 29 },
      ], 30).decision,
    },
  }
}
