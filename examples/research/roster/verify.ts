// Independent verifier for one specific circuit, depth and verification key.
// The browser receives no witness, identity commitment, roster or proving key.
import { bn254 } from '@noble/curves/bn254.js'
import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'
import key from './semaphore-12.json' with { type: 'json' }

interface Terms {
  group: string
  revision: number
  root: string
  size: number
  opensAt: number
  expiresAt: number
}
export interface Roster extends Terms { signatures: string[] }
export interface Challenge { room: string, nonce: string, issuedAt: number, expiresAt: number }
export interface Context {
  policy: { digest: string, approvers: string[] }
  roster: Roster
  request: Challenge
  now: number
}
export interface Presentation { points: string[], signals: string[] }

function hash(...parts: unknown[]) {
  return sha256(utf8ToBytes(JSON.stringify(['nostr-veil:research:roster:v1', ...parts])))
}
export function rosterHash({ group, revision, root, size, opensAt, expiresAt }: Terms) {
  return hash('terms', group, revision, root, size, opensAt, expiresAt)
}

// Bind one presentation to the agreed roster and this door's fresh request.
// The scope links uses within one admission round, across roster updates.
export function inputs(roster: Terms, request: Challenge) {
  const { room, nonce, issuedAt, expiresAt } = request
  const field = (...parts: unknown[]) => BigInt('0x' + bytesToHex(hash(...parts))) >> 8n
  return {
    message: field('request', bytesToHex(rosterHash(roster)), room, nonce, issuedAt, expiresAt),
    scope: field('round', roster.group, room, roster.opensAt),
  }
}

const { Fp, Fr, Fp12 } = bn254.fields
function integer(value: unknown, order: bigint) {
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]{0,77})$/.test(value)) throw new Error('Bad encoding')
  const result = BigInt(value)
  if (result >= order) throw new Error('Non-canonical field element')
  return result
}
function g1([x, y]: string[]) {
  const point = bn254.G1.Point.fromAffine({ x: integer(x, Fp.ORDER), y: integer(y, Fp.ORDER) })
  point.assertValidity()
  if (point.is0()) throw new Error('Empty point')
  return point
}
function g2([x, y]: string[][]) {
  const pair = ([a, b]: string[]) => ({ c0: integer(a, Fp.ORDER), c1: integer(b, Fp.ORDER) })
  const point = bn254.G2.Point.fromAffine({ x: pair(x), y: pair(y) })
  point.assertValidity()
  if (point.is0()) throw new Error('Empty point')
  return point
}

const basis = key.IC.map(g1)
const alpha = g1(key.vk_alpha_1)
const beta = g2(key.vk_beta_2)
const gamma = g2(key.vk_gamma_2)
const delta = g2(key.vk_delta_2)

export function verifyMembershipProof(value: unknown): value is Presentation {
  try {
    if (!value || typeof value !== 'object' || Object.keys(value).length !== 2 ||
      !Object.hasOwn(value, 'points') || !Object.hasOwn(value, 'signals')) return false
    const { points, signals } = value as Presentation
    if (!Array.isArray(points) || points.length !== 8 || !Array.isArray(signals) || signals.length !== 4) return false
    let combination = basis[0]
    for (let i = 0; i < 4; i++) {
      const scalar = integer(signals[i], Fr.ORDER)
      if (scalar) combination = combination.add(basis[i + 1].multiply(scalar))
    }
    // Groth16 pairing equation. Coordinates use snarkjs c0,c1 order.
    const product = bn254.pairingBatch([
      { g1: g1(points).negate(), g2: g2([points.slice(2, 4), points.slice(4, 6)]) },
      { g1: alpha, g2: beta },
      { g1: combination, g2: gamma },
      { g1: g1(points.slice(6)), g2: delta },
    ])
    return Fp12.eql(product, Fp12.ONE)
  } catch { return false }
}

const hex = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)

export function approvedRoster(policy: Context['policy'], roster: Roster) {
  try {
    if (typeof roster.group !== 'string' || !roster.group || roster.group.length > 128 ||
      ![roster.opensAt, roster.expiresAt, roster.revision, roster.size].every(n => Number.isSafeInteger(n) && n >= 0) ||
      roster.expiresAt <= roster.opensAt || roster.revision < 1 || roster.size < 3 || roster.size > 4096 ||
      integer(roster.root, Fr.ORDER) === 0n) return false
    const digest = rosterHash(roster)
    if (bytesToHex(digest) !== policy.digest || !Array.isArray(policy.approvers) ||
      policy.approvers.length !== 2 || new Set(policy.approvers).size !== 2 ||
      !Array.isArray(roster.signatures) || roster.signatures.length !== 2) return false
    for (let i = 0; i < 2; i++) {
      const pub = policy.approvers[i], sig = roster.signatures[i]
      if (!hex(pub) || typeof sig !== 'string' || !/^[0-9a-f]{128}$/.test(sig) ||
        !schnorr.verify(hexToBytes(sig), digest, hexToBytes(pub))) return false
    }
    return true
  } catch { return false }
}

/** The door supplies the policy, time and request from its own state.
 * A real deployment must commit the nonce and nullifier together durably. */
export function checkPresentation(context: Context, candidate: unknown, spent: Set<string>) {
  try {
    const { roster, policy, request, now } = context
    if (!hex(request.nonce) || typeof request.room !== 'string' || !request.room ||
      ![now, request.issuedAt, request.expiresAt].every(n => Number.isSafeInteger(n) && n >= 0) ||
      roster.opensAt > request.issuedAt || request.issuedAt > now || now >= request.expiresAt ||
      request.expiresAt - request.issuedAt > 60 || now >= roster.expiresAt) return false
    if (!approvedRoster(policy, roster)) return false
    const { message, scope } = inputs(roster, request)
    const { signals } = candidate as Presentation
    if (!Array.isArray(signals) || signals[0] !== roster.root ||
      signals[2] !== String(message) || signals[3] !== String(scope) || spent.has('nonce:' + request.nonce) ||
      !verifyMembershipProof(candidate) || spent.has('code:' + signals[1])) return false
    spent.add('nonce:' + request.nonce)
    spent.add('code:' + signals[1])
    return true
  } catch { return false }
}
