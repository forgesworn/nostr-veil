// Each witness has a separate local database. Only signed receipts reach it.
// Collector state never contains the witnesses' signing keys or trustee shares.
import type { DatabaseSync } from 'node:sqlite'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { aggregateEventContributions, createTrustCircle, signEvent, type Contribution } from 'nostr-veil'
import { openBox, receiptMatches, votingPlan, type ConfidentialElection, type EncryptedBallot, type Receipt } from '../confidential.js'
import { privateCommand } from '../private-command.js'
import { checkReceipt, planId, ratingReceipt, ratingReceiptMatches, seal, type Plan } from './witness.js'

type State = {
  role: string, secret: string, last: number, plan?: Plan, election?: ConfidentialElection, closed?: unknown
}
const clock = () => Math.floor(Date.now() / 1000)
const pub = (secret: string) => bytesToHex(schnorr.getPublicKey(hexToBytes(secret)))
function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid private record')
}

function command(db: DatabaseSync, state: State, action: string, input: any, now: number) {
  const key = pub(state.secret)
  if (action === 'init') return key
  if (action === 'pin') {
    const plan: Plan = state.role === 'witness' ? input : input.plan
    const id = planId(plan)
    check(now < plan.closesAt && (!state.plan || planId(state.plan) === id))
    if (state.role === 'collector') {
      check(key === plan.collector)
      if (plan.kind === 'encrypted') {
        check(id === planId(votingPlan(input.election, plan.witnesses, plan.appealsUntil)))
        state.election = input.election
      }
    } else check(plan.witnesses.includes(key))
    state.plan = plan
    return { id }
  }
  const { plan, election, secret } = state
  check(plan)
  const witness = state.role === 'witness'
  if (action === (witness ? 'seal' : 'close')) {
    check(now >= (witness ? plan.appealsUntil : plan.closesAt))
    if (state.closed) return state.closed
    const rows = db.prepare('SELECT receipt, contribution FROM accepted ORDER BY id').all()
    check(rows.length >= 3 && rows.length <= plan.members.length)
    const receipts = rows.map(r => JSON.parse(String(r.receipt)))
    const contributions = rows.map(r => JSON.parse(String(r.contribution)))
    if (witness) state.closed = seal(plan, receipts, secret, now)
    else if (election) state.closed = contributions
    else {
      const event = aggregateEventContributions(createTrustCircle(plan.members), plan.subject,
        contributions, { proofVersion: 'v2', aggregate: 'median' })
      state.closed = signEvent({ ...event, created_at: now }, secret)
    }
    return state.closed
  }

  if (witness) {
    check(action === 'record' && !state.closed && now >= input.receivedAt && now < plan.appealsUntil)
    const hash = checkReceipt(plan, input)
    const prior = db.prepare('SELECT receipt FROM accepted WHERE id = ?').get(input.id)
    if (prior) {
      if (checkReceipt(plan, JSON.parse(String(prior.receipt))) !== hash) {
        db.exec('UPDATE records SET held = 1')
        return { held: true }
      }
    } else {
      const count = db.prepare('SELECT count(*) AS n FROM accepted').get()
      if (Number(count?.n) >= plan.members.length) {
        // Preserve any evidence of overflow as a terminal disagreement.
        db.exec('UPDATE records SET held = 1')
        return { held: true }
      }
      db.prepare('INSERT INTO accepted VALUES (?, NULL, ?, NULL)').run(input.id, JSON.stringify(input))
    }
    return { recorded: hash }
  }

  check(action === 'recover' || (action === 'submit' && !state.closed && now >= plan.opensAt && now < plan.closesAt))
  const image = election ? (input as EncryptedBallot).image : (input as Contribution).keyImage
  check(typeof image === 'string')
  const existing = db.prepare('SELECT receipt FROM accepted WHERE image = ?').get(image)
  if (existing) {
    const receipt: Receipt = JSON.parse(String(existing.receipt))
    check(election ? receiptMatches(election, input, receipt)
      : ratingReceiptMatches(plan, input, receipt))
    return receipt
  }
  check(action === 'submit')
  const receipt = election ? openBox(election, secret).submit(input, now) : ratingReceipt(plan, secret, input, now)
  db.prepare('INSERT INTO accepted VALUES (?, ?, ?, ?)').run(receipt.id, image, JSON.stringify(receipt), JSON.stringify(input))
  return receipt
}

function run(db: DatabaseSync, role: string, action: string, input: Record<string, unknown>) {
  const now = clock()
  check(Number.isSafeInteger(now) && now >= 0)
  if (action === 'init') {
    db.exec(`
      CREATE TABLE records (data TEXT NOT NULL, held INTEGER NOT NULL);
      CREATE TABLE accepted (id TEXT PRIMARY KEY, image TEXT UNIQUE, receipt TEXT NOT NULL, contribution TEXT) WITHOUT ROWID;
    `)
    const state: State = { role, secret: bytesToHex(schnorr.utils.randomSecretKey()), last: now }
    db.prepare('INSERT INTO records VALUES (?, 0)').run(JSON.stringify(state))
  }
  const row = db.prepare('SELECT data, held FROM records').get()
  check(typeof row?.data === 'string')
  const state: State = JSON.parse(row.data)
  check(state.role === role && now >= state.last)
  if (action === 'purge') {
    check(state.plan && now >= state.plan.appealsUntil && (row.held === 0 || input.retireHeld === true))
    db.exec('DELETE FROM accepted; DELETE FROM records')
    return { purged: true }
  }
  check(row.held === 0)
  const result = command(db, state, action, input, now)
  state.last = clock()
  check(state.last >= now)
  if (action === 'submit' || action === 'pin') check(state.plan && state.last < state.plan.closesAt)
  if (action === 'record') check(state.plan && state.last < state.plan.appealsUntil)
  db.prepare('UPDATE records SET data = ?').run(JSON.stringify(state))
  return result
}

try {
  const [role, action, dir] = process.argv.slice(2)
  check(process.argv.length === 5 && dir && (role === 'witness' || role === 'collector'))
  const result = await privateCommand(action, dir, (db, input) => run(db, role, action, input))
  process.stdout.write(JSON.stringify(result) + '\n')
} catch {
  process.stderr.write('Observation refused\n')
  process.exitCode = 1
}
