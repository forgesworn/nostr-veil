// Research only. Exponential ElGamal and Chaum–Pedersen proofs in additive
// notation. See docs/research/confidential.md for the statements and references.
import { secp256k1 } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'
import type { Ciphertext, Share } from './types.js'

const { BASE: G, Fn } = secp256k1.Point
type Point = typeof G

export function digest(purpose: string, ...fields: unknown[]) {
  const tuple = ['nostr-veil:research:confidential:v1', purpose, ...fields]
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify(tuple))))
}

export function checkHex(value: string, length = 64) {
  if (typeof value !== 'string' || value.length !== length || !/^[a-f0-9]+$/.test(value)) {
    throw new Error('Non-canonical hex')
  }
}

export function point(value: string) {
  checkHex(value, 66)
  return secp256k1.Point.fromHex(value)
}

// JSON omits extra array properties, but structuredClone retains them. Do not
// store unsigned metadata in either a choice proof or a ring response list.
export function checkVector(values: string[], count: number) {
  if (!Array.isArray(values) || values.length !== count || Object.keys(values).length !== count) {
    throw new Error('Invalid proof vector')
  }
  for (const value of values) checkHex(value)
}

function unpack(proof: string[], count: number) {
  checkVector(proof, count)
  return proof.map(value => Fn.fromBytes(hexToBytes(value))) // rejects >= group order
}

function pack(scalar: bigint) {
  return bytesToHex(Fn.toBytes(scalar))
}

function fresh() {
  return Fn.fromBytes(secp256k1.utils.randomSecretKey())
}

function challenge(purpose: 'choice' | 'share', ...fields: string[]) {
  return Fn.create(BigInt('0x' + digest(purpose, ...fields)))
}

// For X = xG, Y = xH and z = w − cx, reconstruct (wG, wH) from a public
// transcript. The simulated branch uses independent random c and z.
function commitments(H: Point, X: Point, Y: Point, c: bigint, z: bigint) {
  return [
    G.multiplyUnsafe(z).add(X.multiplyUnsafe(c)).toHex(),
    H.multiplyUnsafe(z).add(Y.multiplyUnsafe(c)).toHex(),
  ]
}

/** (R, C) = (rG, rK + mG). Prove one of log_G R = log_K (C − iG), i in {0,1}. */
export function encryptBit(id: string, image: string, K: Point, bit: 0 | 1): Ciphertext {
  if (bit !== 0 && bit !== 1) throw new Error('A binary choice is required')
  const r = fresh()
  const R = G.multiply(r)
  const C = bit ? K.multiply(r).add(G) : K.multiply(r)
  const w = fresh()
  const simulated = 1 - bit
  const c = fresh()
  const z = fresh()
  const fake = commitments(K, R, simulated ? C.subtract(G) : C, c, z)
  const real = [G.multiply(w).toHex(), K.multiply(w).toHex()]
  const pad = R.toHex()
  const data = C.toHex()
  const ordered = bit ? [...fake, ...real] : [...real, ...fake]
  const actual = Fn.sub(challenge('choice', id, image, pad, data, ...ordered), c)
  const response = Fn.sub(w, Fn.mul(actual, r))
  const proof: Ciphertext['proof'] = bit
    ? [pack(c), pack(z), pack(actual), pack(response)]
    : [pack(actual), pack(response), pack(c), pack(z)]
  return { pad, data, proof }
}

export function checkBit(id: string, image: string, K: Point, { pad, data, proof }: Ciphertext) {
  const R = point(pad)
  const C = point(data)
  const [c0, z0, c1, z1] = unpack(proof, 4)
  const zero = commitments(K, R, C, c0, z0)
  const one = commitments(K, R, C.subtract(G), c1, z1)
  if (Fn.add(c0, c1) !== challenge('choice', id, image, pad, data, ...zero, ...one)) {
    throw new Error('Invalid choice proof')
  }
  return { R, C }
}

/** Prove log_G trustee = log_R factor over the agreed aggregate and intake. */
export function proveShare(close: string, R: Point, trustee: string, secret: bigint): Share {
  const factor = R.multiply(secret).toHex()
  const w = fresh()
  const c = challenge('share', close, trustee, R.toHex(), factor, G.multiply(w).toHex(), R.multiply(w).toHex())
  return { trustee, factor, proof: [pack(c), pack(Fn.sub(w, Fn.mul(c, secret)))] }
}

export function checkShare(close: string, R: Point, { trustee, factor, proof }: Share) {
  const D = point(factor)
  const [c, z] = unpack(proof, 2)
  const rebuilt = commitments(R, point(trustee), D, c, z)
  if (c !== challenge('share', close, trustee, R.toHex(), factor, ...rebuilt)) {
    throw new Error('Invalid share proof')
  }
  return D
}
