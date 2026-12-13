// One operator, one local database, one cohort. Each invocation runs inside
// its own SQLite transaction and only the return value leaves the process.
import type { DatabaseSync } from 'node:sqlite'
import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  freshSecret, isHex, issuerKeyPair, prepare, present, randomId, suite, unblind, verifyPresentation,
  type Cohort, type Credential, type Pending, type Redemption,
} from './protocol.js'

type Input = Record<string, unknown>
type Window = Cohort & { redeemAt: number }
type IssuerPolicy = Window & { issuerKey: string }
export type Policy = IssuerPolicy & { challenge: string, registrarKey: string }
type Roster = Cohort & { members: string[], signature: string }
type Issuer = { policy: IssuerPolicy, privateKey: string }
type Registrar = { policy: Policy } & ({ secret: string } | { roster: Roster })
type Applicant = { policy: Policy } & (
  | { pending: Pending, ticket: string }
  | { secret: string, credential: Credential }
)

const rsa = { name: 'RSA-PSS', hash: 'SHA-384' }
const ticketId = (ticket: string) => bytesToHex(sha256(hexToBytes(ticket)))
const now = () => Math.floor(Date.now() / 1000)

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('Refused')
}

// Only JSON objects with the expected fields may cross a role boundary.
function fields(value: unknown, ...keys: string[]): asserts value is Input {
  check(typeof value === 'object' && value !== null && !Array.isArray(value))
  check(Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key)))
}

function schedule({ scope, redeemAt, expiresAt }: Input): Window {
  check(typeof scope === 'string' && /^[a-z0-9._-]{1,64}$/.test(scope))
  check(typeof redeemAt === 'number' && Number.isSafeInteger(redeemAt) && redeemAt > now())
  check(typeof expiresAt === 'number' && Number.isSafeInteger(expiresAt) && expiresAt > redeemAt)
  return { scope, redeemAt, expiresAt }
}

async function publicKey(issuerKey: string) {
  const key = await crypto.subtle.importKey('spki', hexToBytes(issuerKey), rsa, true, ['verify'])
  const { modulusLength, publicExponent } = key.algorithm as RsaHashedKeyAlgorithm
  check(modulusLength === 2048 && bytesToHex(publicExponent) === '010001')
  return key
}

function save(db: DatabaseSync, role: string, state: Issuer | Registrar | Applicant) {
  db.prepare('INSERT OR REPLACE INTO state VALUES (?, ?)').run(role, JSON.stringify(state))
}

async function initialise(db: DatabaseSync, role: string, input: Input) {
  db.exec('CREATE TABLE state (role TEXT PRIMARY KEY, data TEXT NOT NULL) WITHOUT ROWID')
  if (role === 'issuer') {
    fields(input, 'scope', 'redeemAt', 'expiresAt', 'tickets')
    const window = schedule(input)
    const { tickets } = input
    check(Array.isArray(tickets) && tickets.length > 0 && tickets.length <= 128)
    db.exec('CREATE TABLE tickets (id TEXT PRIMARY KEY, blinded TEXT, signed TEXT) WITHOUT ROWID')
    const add = db.prepare('INSERT INTO tickets (id) VALUES (?)')
    for (const ticket of tickets) {
      check(isHex(ticket, 64))
      add.run(ticketId(ticket))
    }
    const pair = await issuerKeyPair()
    const issuerKey = bytesToHex(new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey)))
    const privateKey = bytesToHex(new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey)))
    const policy = { ...window, issuerKey }
    save(db, role, { policy, privateKey })
    return policy
  }
  if (role === 'registrar') {
    fields(input, 'scope', 'redeemAt', 'expiresAt', 'issuerKey')
    const { issuerKey } = input
    check(isHex(issuerKey, 588))
    await publicKey(issuerKey)
    const secret = freshSecret()
    const registrarKey = bytesToHex(schnorr.getPublicKey(hexToBytes(secret)))
    const policy = { ...schedule(input), issuerKey, challenge: randomId(), registrarKey }
    db.exec('CREATE TABLE members (pubkey TEXT PRIMARY KEY, withdrawn INTEGER NOT NULL) WITHOUT ROWID')
    save(db, role, { policy, secret })
    return policy
  }
  check(role === 'applicant')
  fields(input, 'policy', 'ticket')
  const { ticket } = input
  fields(input.policy, 'scope', 'redeemAt', 'expiresAt', 'issuerKey', 'challenge', 'registrarKey')
  const { challenge, issuerKey, registrarKey } = input.policy
  check(isHex(ticket, 64) && isHex(challenge, 64) && isHex(issuerKey, 588))
  check(isHex(registrarKey, 64))
  const policy = { ...schedule(input.policy), challenge, issuerKey, registrarKey }
  const pending = await prepare(await publicKey(issuerKey), policy)
  save(db, role, { policy, ticket, pending })
  return { ticket, blinded: pending.blinded }
}

async function issue(db: DatabaseSync, { policy, privateKey }: Issuer, input: Input) {
  fields(input, 'ticket', 'blinded')
  const { ticket, blinded } = input
  check(isHex(ticket, 64) && isHex(blinded, 512) && !/^0+$/.test(blinded) && now() < policy.redeemAt)
  const id = ticketId(ticket)
  const prior = db.prepare('SELECT blinded, signed FROM tickets WHERE id = ?').get(id)
  fields(prior, 'blinded', 'signed')
  if (prior.blinded !== null) {
    check(prior.blinded === blinded && isHex(prior.signed, 512))
    return { signed: prior.signed }
  }
  // The writer reservation covers signing. No bytes are sent before commit.
  const key = await crypto.subtle.importKey('pkcs8', hexToBytes(privateKey), rsa, true, ['sign'])
  const signed = bytesToHex(await suite.blindSign(key, hexToBytes(blinded)))
  check(now() < policy.redeemAt)
  db.prepare('UPDATE tickets SET blinded = ?, signed = ? WHERE id = ?').run(blinded, signed, id)
  return { signed }
}

function rosterDigest(policy: Policy, members: string[]) {
  const { scope, redeemAt, expiresAt, issuerKey, challenge, registrarKey } = policy
  return sha256(new TextEncoder().encode(JSON.stringify([
    'veil-research/roster/v1', scope, redeemAt, expiresAt, issuerKey, challenge, registrarKey, members,
  ])))
}

// The reader pins the common policy independently of the submitted roster.
export function verifyRoster(policy: Policy, input: unknown): input is Roster {
  try {
    fields(input, 'scope', 'expiresAt', 'members', 'signature')
    const { scope, expiresAt, members, signature } = input
    check(scope === policy.scope && expiresAt === policy.expiresAt && isHex(signature, 128))
    check(Array.isArray(members) && members.length <= 128)
    check(members.every((key, i) => isHex(key, 64) && (i === 0 || members[i - 1] < key)))
    return schnorr.verify(hexToBytes(signature), rosterDigest(policy, members), hexToBytes(policy.registrarKey))
  } catch {
    return false
  }
}

async function registrar(db: DatabaseSync, state: Registrar, command: string, input: Input) {
  const { policy } = state
  if (command === 'roster') {
    fields(input)
    check(now() >= policy.expiresAt)
    if ('roster' in state) return state.roster
    const rows = db.prepare('SELECT pubkey FROM members WHERE withdrawn = 0 ORDER BY pubkey').all()
    const members = rows.map(row => {
      fields(row, 'pubkey')
      check(isHex(row.pubkey, 64))
      return row.pubkey
    })
    const signature = bytesToHex(schnorr.sign(rosterDigest(policy, members), hexToBytes(state.secret)))
    const roster = { scope: policy.scope, expiresAt: policy.expiresAt, members, signature }
    // Replace the signing key with the exact answer. A late retry cannot re-sign.
    save(db, 'registrar', { policy, roster })
    return roster
  }
  check(command === 'redeem' || command === 'withdraw')
  check('secret' in state && now() >= policy.redeemAt && now() < policy.expiresAt)
  fields(input, 'scope', 'expiresAt', 'pubkey', 'nonce', 'signature', 'possession')
  const request = input as Redemption
  const key = await publicKey(policy.issuerKey)
  check(await verifyPresentation(key, policy, policy.challenge, request, now(), command) === 'valid')
  check(now() >= policy.redeemAt && now() < policy.expiresAt)
  const { pubkey } = request
  if (command === 'withdraw') {
    // A withdrawal delivered ahead of an in-flight redemption must also win.
    db.prepare('INSERT OR REPLACE INTO members VALUES (?, 1)').run(pubkey)
    return { status: 'withdrawn' }
  }
  const member = db.prepare('SELECT withdrawn FROM members WHERE pubkey = ?').get(pubkey)
  if (member) {
    fields(member, 'withdrawn')
    check(member.withdrawn === 0)
    return { status: 'already enrolled' }
  }
  db.prepare('INSERT INTO members VALUES (?, 0)').run(pubkey)
  return { status: 'enrolled' }
}

async function applicant(db: DatabaseSync, state: Applicant, command: string, input: Input) {
  const { policy } = state
  if (command === 'status') {
    fields(input)
    return { status: 'pending' in state ? 'pending' : 'ready' }
  }
  if ('pending' in state) {
    if (command === 'request') {
      fields(input)
      check(now() < policy.redeemAt)
      return { ticket: state.ticket, blinded: state.pending.blinded }
    }
    check(command === 'finish' && now() < policy.expiresAt)
    fields(input, 'signed')
    check(isHex(input.signed, 512))
    const credential = await unblind(await publicKey(policy.issuerKey), policy, state.pending, input.signed)
    save(db, 'applicant', { policy, secret: state.pending.secret, credential })
    return { status: 'ready' }
  }
  const { secret, credential } = state
  if (command === 'rate') {
    fields(input, 'roster', 'eventId', 'rank')
    const { roster, eventId, rank } = input
    check(now() >= policy.expiresAt && verifyRoster(policy, roster) && roster.members.length >= 3)
    check(isHex(eventId, 64) && typeof rank === 'number' && Number.isInteger(rank) && rank >= 0 && rank <= 100)
    const { createTrustCircle, contributeEventAssertion } = await import('../../../src/proof/index.js')
    const circle = createTrustCircle(roster.members)
    const index = circle.members.indexOf(credential.pubkey)
    check(index >= 0)
    return contributeEventAssertion(circle, eventId, { rank }, secret, index)
  }
  fields(input)
  check(command === 'present' || command === 'withdraw')
  check(now() >= policy.redeemAt && now() < policy.expiresAt)
  return present(secret, credential, policy.challenge, command === 'present' ? 'redeem' : 'withdraw')
}

export async function run(db: DatabaseSync, role: string, command: string, input: Input) {
  if (command === 'init') return initialise(db, role, input)
  const row = db.prepare('SELECT data FROM state WHERE role = ?').get(role)
  fields(row, 'data')
  check(typeof row.data === 'string')
  const state = JSON.parse(row.data)
  if (command === 'policy' && (role === 'issuer' || role === 'registrar')) {
    fields(input)
    return state.policy
  }
  if (role === 'issuer' && command === 'issue') return issue(db, state, input)
  if (role === 'registrar') return registrar(db, state, command, input)
  if (role === 'applicant') return applicant(db, state, command, input)
  throw new Error('Refused')
}
