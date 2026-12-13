// Private steward records. Never put this database on a door or ticket desk.
// Issuer and registrar pins come through the organiser's authenticated setup.
import type { DatabaseSync } from 'node:sqlite'
import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'
import { bn254 } from '@noble/curves/bn254.js'
import { Group } from '@semaphore-protocol/group'
import {
  createMembershipRegistry, createMembershipRequest, applyMembershipDecision, membershipManifest,
  type MembershipRegistry, type MembershipRequest, type MembershipSignature,
} from '../../../src/membership/index.js'
import { verifyRoster, type Policy } from '../blind/desks.js'
import { isHex, randomId } from '../blind/protocol.js'
import { rosterHash, verifyMembershipProof, type Presentation } from './verify.js'

type Binding = { pubkey: string, commitment: string, signature: string, ownership: Presentation }
interface State {
  registry: MembershipRegistry
  bindings: Pick<Binding, 'pubkey' | 'commitment'>[]
  eligible: string[]
  scope: string
  opensAt: number
  expiresAt: number
}

export function bindingHash(scope: string, pubkey: string, commitment: string) {
  return sha256(utf8ToBytes(JSON.stringify(['veil-research/private-place/v1', scope, pubkey, commitment])))
}

// A one-leaf tree has the commitment as its root. Bind the proof to this
// enrolment alone, with a different scope from admission and counting.
export function ownershipInputs(scope: string, pubkey: string, commitment: string) {
  const field = (hash: Uint8Array) => BigInt('0x' + bytesToHex(hash)) >> 8n
  return {
    message: field(bindingHash(scope, pubkey, commitment)),
    scope: field(sha256(utf8ToBytes(JSON.stringify(['veil-research/owner/v1', scope, pubkey])))),
  }
}

export function pathHash(digest: string, pubkey: string, nonce: string) {
  return sha256(utf8ToBytes(JSON.stringify(['veil-research/path/v1', digest, pubkey, nonce])))
}

function check(value: unknown): asserts value {
  if (!value) throw new Error('Invalid private place')
}

function bind(state: State, value: Binding) {
  const { pubkey, commitment, signature, ownership } = value
  check(Object.keys(value).length === 4 && isHex(pubkey, 64) && isHex(signature, 128) &&
    typeof commitment === 'string' && /^[1-9][0-9]{0,76}$/.test(commitment) && BigInt(commitment) < bn254.fields.Fr.ORDER &&
    schnorr.verify(hexToBytes(signature), bindingHash(state.scope, pubkey, commitment), hexToBytes(pubkey)))
  const { message, scope } = ownershipInputs(state.scope, pubkey, commitment)
  check(ownership.signals[0] === commitment && ownership.signals[2] === String(message) &&
    ownership.signals[3] === String(scope) && verifyMembershipProof(ownership))
  const prior = state.bindings.find(b => b.pubkey === pubkey || b.commitment === commitment)
  if (prior) check(prior.pubkey === pubkey && prior.commitment === commitment)
  else state.bindings.push({ pubkey, commitment })
}

function projection(state: State, now: number) {
  const { registry, bindings, opensAt, expiresAt } = state
  const manifest = membershipManifest(registry, now)
  check(manifest && manifest.members.length >= 3 && manifest.expiresAt !== undefined && manifest.expiresAt >= expiresAt)
  const tree = new Group(manifest.members.map(k => {
    const b = bindings.find(b => b.pubkey === k)
    check(b)
    return BigInt(b.commitment)
  }))
  const terms = { group: registry.id, revision: registry.revision + 1,
    root: String(tree.root), size: tree.size, opensAt, expiresAt }
  return { tree, terms, manifest }
}

function save(db: DatabaseSync, state: State, now: number) {
  const { terms, manifest } = projection(state, now)
  db.prepare('INSERT OR REPLACE INTO club VALUES (1, ?, ?)').run(JSON.stringify(state), now)
  return { terms, rosterHash: manifest.circleId }
}

function initialise(db: DatabaseSync, input: Record<string, unknown>, now: number) {
  const { policy, closed, founders, registrar, reviewer, expiresAt } = input as {
    policy: Policy, closed: unknown, founders: Binding[], registrar: string, reviewer: string, expiresAt: number
  }
  check(verifyRoster(policy, closed) && now >= policy.expiresAt &&
    Number.isSafeInteger(expiresAt) && expiresAt > now && expiresAt <= now + 86400 &&
    Array.isArray(founders) && founders.length >= 3 && founders.length <= 4)
  const registry = createMembershipRegistry({
    name: 'Reading room', purpose: 'Synthetic membership only', profileIds: ['event-claim-verification'],
    registrar, reviewer, sponsorsRequired: 0, termSeconds: 86400, requestSeconds: 600,
    founders: founders.map(b => ({ pubkey: b.pubkey, seatId: randomId() })),
  }, now)
  const state: State = { registry, bindings: [], eligible: closed.members, scope: policy.challenge, opensAt: now, expiresAt }
  for (const founder of founders) {
    check(!closed.members.includes(founder.pubkey))
    bind(state, founder)
  }
  db.exec('CREATE TABLE club (id INTEGER PRIMARY KEY, data TEXT NOT NULL, last INTEGER NOT NULL)')
  db.exec('CREATE TABLE pending (nonce TEXT PRIMARY KEY, seat TEXT NOT NULL, pubkey TEXT UNIQUE, expires INTEGER NOT NULL) WITHOUT ROWID')
  db.exec('CREATE TABLE paths (nonce TEXT PRIMARY KEY, expires INTEGER NOT NULL) WITHOUT ROWID')
  return save(db, state, now)
}

export function desk(db: DatabaseSync, command: string, input: Record<string, unknown>) {
  const now = Math.floor(Date.now() / 1000)
  if (command === 'init') return initialise(db, input, now)
  const row = db.prepare('SELECT data, last FROM club WHERE id = 1').get()
  check(typeof row?.data === 'string' && typeof row.last === 'number' && Number.isSafeInteger(now) && now >= row.last)
  const state: State = JSON.parse(row.data)
  if (command === 'advance') {
    const { expiresAt } = input
    check(now >= state.expiresAt && typeof expiresAt === 'number' && Number.isSafeInteger(expiresAt) && expiresAt > now)
    state.opensAt = now
    state.expiresAt = expiresAt
    db.exec('DELETE FROM pending; DELETE FROM paths')
    return save(db, state, now)
  }
  if (command === 'purge') {
    check(now >= state.expiresAt)
    db.exec('DELETE FROM pending; DELETE FROM paths; DELETE FROM club')
    return { purged: true }
  }
  check(now < state.expiresAt)
  db.prepare('UPDATE club SET last = ?').run(now)
  const { registry } = state
  if (command === 'current') return save(db, state, now)
  if (command === 'path' || command === 'path-challenge') {
    const { tree, manifest, terms } = projection(state, now)
    const digest = bytesToHex(rosterHash(terms))
    if (command === 'path-challenge') {
      // Never ask for a member key here. A caller cannot probe the roster
      // or replace another holder's outstanding challenge by naming them.
      check(Object.keys(input).length === 0)
      db.prepare('DELETE FROM paths WHERE expires <= ?').run(now)
      const count = db.prepare('SELECT count(*) AS total FROM paths').get()
      check(typeof count?.total === 'number' && count.total < 256)
      const fresh = randomId()
      db.prepare('INSERT INTO paths VALUES (?, ?)').run(fresh, Math.min(now + 60, terms.expiresAt))
      return { nonce: fresh, digest }
    }
    const { pubkey, nonce, signature } = input
    check(isHex(pubkey, 64) && isHex(nonce, 64) && isHex(signature, 128) &&
      schnorr.verify(hexToBytes(signature), pathHash(digest, pubkey, nonce), hexToBytes(pubkey)))
    const index = manifest.members.indexOf(pubkey)
    check(index >= 0)
    check(db.prepare('DELETE FROM paths WHERE nonce = ? AND expires > ?').run(nonce, now).changes === 1)
    const path = tree.generateMerkleProof(index)
    return { terms, index: path.index, leaf: String(path.leaf), siblings: path.siblings.map(String) }
  }
  // Only an enrolled key may request a seat. The private seat ID never
  // crosses the boundary, even on concurrent applications for the same key.
  if (command === 'request') {
    const { pubkey, action } = input
    check(isHex(pubkey, 64) && state.eligible.includes(pubkey) &&
      (action === 'join' || action === 'renew' || action === 'revoke' || action === 'appeal'))
    const seat = registry.records.find(r => r.pubkey === pubkey) ?? { pubkey, seatId: randomId() }
    const request = createMembershipRequest(registry, action, seat, now)
    db.prepare('DELETE FROM pending WHERE expires < ? OR pubkey = ?').run(now, pubkey)
    db.prepare('INSERT INTO pending VALUES (?, ?, ?, ?)').run(request.nonce, seat.seatId, pubkey, request.expiresAt)
    return request
  }
  check(command === 'apply')
  const { request, signatures, binding } = input as {
    request: MembershipRequest, signatures: MembershipSignature[], binding?: Binding
  }
  const saved = db.prepare('SELECT seat FROM pending WHERE nonce = ? AND pubkey = ?').get(request.nonce, request.pubkey)
  check(typeof saved?.seat === 'string' && state.eligible.includes(request.pubkey))
  if (request.action === 'join' || request.action === 'renew') {
    check(binding && binding.pubkey === request.pubkey)
    bind(state, binding)
  } else check(binding === undefined)
  state.registry = applyMembershipDecision(registry, saved.seat, request, signatures, now)
  db.exec('DELETE FROM pending; DELETE FROM paths')
  return save(db, state, now)
}
