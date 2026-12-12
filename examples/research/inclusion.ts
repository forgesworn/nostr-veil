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
  complete: InclusionCheck
  omitted: InclusionCheck
  substituted: InclusionCheck
}

function digest(purpose: 'ballot' | 'receipt' | 'snapshot' | 'intake', ...fields: unknown[]) {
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
  function check(ballots: RecordedAdvisoryBallot[]) {
    const tally = signEvent(vote.buildTally(ballots, 20), organiser.secret)
    return reconcile(vote, collector.pubkey, receipts, tally, 20)
  }
  return {
    receipts: receipts.length, retryMatched, conflictRejected,
    collectors: { agreedAfterRestore, ...compare() },
    complete: check(records), omitted: check(records.slice(0, -1)), substituted: check(peer.records()),
  }
}
