// Node only. The operator owns a local directory and a single SQLite file.
// No private key is accepted on the command line or returned to the caller.
import { lstatSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { secp256k1 } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  electionId, votingPlan, trusteeKey, verifiedClose, witnessCommitment,
  type ConfidentialElection, type EncryptedBallot, type Receipt, type Share,
} from '../confidential.js'
import { checkShare, proveShare } from './proofs.js'

import { agreement, planId, type Plan, type Seal } from '../inclusion/witness.js'

interface State {
  time: number
  pin?: { election: ConfidentialElection, id: string, plan?: Plan }
  witness?: { receipts: Receipt[], commitment: string, seals?: Seal[] }
}

export const clock = () => Math.floor(Date.now() / 1000)
const file = (dir: string) => join(dir, 'trustee.sqlite')

export function initialise(dir: string) {
  mkdirSync(dir, { mode: 0o700 })
  writeFileSync(file(dir), '', { flag: 'wx', mode: 0o600 })
  const secret = secp256k1.utils.randomSecretKey()
  const db = new DatabaseSync(file(dir))
  try {
    db.exec('PRAGMA synchronous = FULL; BEGIN IMMEDIATE')
    db.exec(`CREATE TABLE trustee (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      secret TEXT NOT NULL, state TEXT NOT NULL, share TEXT
    ) STRICT`)
    db.prepare('INSERT INTO trustee VALUES (1, ?, ?, NULL)').run(bytesToHex(secret), JSON.stringify({ time: clock() }))
    db.exec('COMMIT')
    return trusteeKey(secret)
  } finally {
    db.close()
  }
}

function checkPrivate(dir: string) {
  const folder = lstatSync(dir)
  const store = lstatSync(file(dir))
  if (!folder.isDirectory() || !store.isFile() || store.nlink !== 1 || [folder, store].some(entry =>
    (entry.mode & 0o077) !== 0 || (process.getuid && entry.uid !== process.getuid()))) {
    throw new Error('Expected private trustee state')
  }
}

type Request =
  | { action: 'pin', election: ConfidentialElection }
  | { action: 'pin-observed', election: ConfidentialElection, plan: Plan }
  | { action: 'agree', receipts: Receipt[], seals: Seal[] }
  | { action: 'witness', receipts: Receipt[] }
  | { action: 'release', ballots: EncryptedBallot[] }

function apply(request: Request, state: State, secret: Uint8Array, saved: string | null, now: number) {
  const key = bytesToHex(secp256k1.getPublicKey(secret))
  if (request.action === 'pin' || request.action === 'pin-observed') {
    const { election } = request
    const id = electionId(election)
    if (now >= election.closesAt) throw new Error('Poll already closed')
    if (!election.trustees.some(t => t.point === key)) throw new Error('Trustee is not appointed')
    if (state.pin && state.pin.id !== id) throw new Error('Another election is pinned')
    const plan = request.action === 'pin-observed' ? request.plan : undefined
    if (request.action === 'pin-observed' && (!plan ||
      planId(plan) !== planId(votingPlan(election, plan.witnesses, plan.appealsUntil)))) {
      throw new Error('Wrong witness plan')
    }
    if (state.pin && (state.pin.plan && planId(state.pin.plan)) !== (plan && planId(plan))) {
      throw new Error('Witness requirement changed')
    }
    state.pin ??= { election, id, plan }
    return { electionId: id, closesAt: election.closesAt }
  }
  if (!state.pin || electionId(state.pin.election) !== state.pin.id) throw new Error('Missing pinned election')
  const { election, plan } = state.pin
  if (request.action === 'witness' || request.action === 'agree') {
    const { receipts } = request
    const seals = request.action === 'agree' ? request.seals : undefined
    if (plan) agreement(plan, receipts, seals ?? [], now)
    else if (request.action === 'agree') throw new Error('Missing witness plan')
    const commitment = witnessCommitment(election, receipts, now)
    if (state.witness && state.witness.commitment !== commitment) throw new Error('Different witness set pinned')
    state.witness ??= { receipts, commitment, seals }
    return { count: receipts.length, commitment }
  }
  if (!state.witness || witnessCommitment(election, state.witness.receipts, now) !== state.witness.commitment) {
    throw new Error('Missing verified witness set')
  }
  if (plan) agreement(plan, state.witness.receipts, state.witness.seals ?? [], now)
  const { close, R, keys } = verifiedClose(election, request.ballots, state.witness.receipts, now)
  if (!keys.includes(key)) throw new Error('Unappointed trustee')
  if (saved !== null) {
    const share: Share = JSON.parse(saved)
    if (share.trustee !== key) throw new Error('Wrong stored share')
    checkShare(close, R, share)
    return share
  }
  return proveShare(close, R, key, secp256k1.Point.Fn.fromBytes(secret))
}

export function transact(dir: string, request: Request) {
  checkPrivate(dir)
  const db = new DatabaseSync(file(dir))
  try {
    // Acquire the writer lock before reading the clock, pins or saved reply.
    // A crash before commit leaves the previous state. Never output a share
    // until its complete proof is durable alongside the agreement that bound it.
    db.exec('PRAGMA busy_timeout = 10000; PRAGMA synchronous = FULL; BEGIN IMMEDIATE')
    const row = db.prepare('SELECT secret, state, share FROM trustee WHERE id = 1').get()
    if (!row || typeof row.secret !== 'string' || typeof row.state !== 'string'
      || !(row.share === null || typeof row.share === 'string')) throw new Error('Invalid trustee database')
    const state: State = JSON.parse(row.state)
    const now = clock()
    if (!Number.isSafeInteger(state.time) || now < state.time) throw new Error('Clock moved backwards')
    const result = apply(request, state, hexToBytes(row.secret), row.share, now)
    state.time = clock()
    if (state.time < now) throw new Error('Clock moved backwards')
    if ((request.action === 'pin' || request.action === 'pin-observed') && state.time >= request.election.closesAt) throw new Error('Poll already closed')
    const share = request.action === 'release' ? JSON.stringify(result) : null
    db.prepare('UPDATE trustee SET state = ?, share = COALESCE(share, ?) WHERE id = 1')
      .run(JSON.stringify(state), share)
    db.exec('COMMIT')
    return result
  } finally {
    db.close()
  }
}
