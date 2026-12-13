// Shared by the in-memory browser exercise and the separate command-line desks.
import { RSABSSA } from '@cloudflare/blindrsa-ts'
import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, concatBytes, hexToBytes, randomBytes } from '@noble/hashes/utils.js'

export type Cohort = { scope: string, expiresAt: number }
export type IssueRequest = { ticket: string, blinded: string }
export type Credential = Cohort & { pubkey: string, nonce: string, signature: string }
export type Redemption = Credential & { possession: string }
type Action = 'redeem' | 'withdraw'

export const suite = RSABSSA.SHA384.PSS.Randomized()
export const randomId = () => bytesToHex(randomBytes(32))
export const freshSecret = () => bytesToHex(schnorr.utils.randomSecretKey())
export const issuerKeyPair = () => suite.generateKey({
  modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1),
})

const encode = (...fields: (string | number)[]) => new TextEncoder().encode(JSON.stringify(fields))

function message({ scope, expiresAt }: Cohort, pubkey: string) {
  return encode('veil-research/enrol/v1', scope, expiresAt, pubkey)
}

function possessionDigest(action: Action, challenge: string, { scope, expiresAt, pubkey, nonce, signature }: Credential) {
  return sha256(encode('veil-research/' + action + '/v1', challenge, scope, expiresAt, pubkey, nonce, signature))
}

export function isHex(value: unknown, length: number): value is string {
  return typeof value === 'string' && value.length === length && /^[a-f0-9]+$/.test(value)
}

export async function prepare(publicKey: CryptoKey, cohort: Cohort) {
  const secret = freshSecret()
  const pubkey = bytesToHex(schnorr.getPublicKey(hexToBytes(secret)))
  const prepared = suite.prepare(message(cohort, pubkey))
  const { blindedMsg, inv } = await suite.blind(publicKey, prepared)
  // The randomised suite prepends 32 bytes. The registrar needs them to verify the signature.
  const nonce = bytesToHex(prepared.slice(0, 32))
  return { secret, pubkey, nonce, blinded: bytesToHex(blindedMsg), inverse: bytesToHex(inv) }
}

export type Pending = Awaited<ReturnType<typeof prepare>>

export async function unblind(publicKey: CryptoKey, { scope, expiresAt }: Cohort, pending: Pending, signed: string): Promise<Credential> {
  const { pubkey, nonce, inverse } = pending
  const prepared = concatBytes(hexToBytes(nonce), message({ scope, expiresAt }, pubkey))
  const signature = await suite.finalize(publicKey, prepared, hexToBytes(signed), hexToBytes(inverse))
  return { scope, expiresAt, pubkey, nonce, signature: bytesToHex(signature) }
}

export function present(secret: string, credential: Credential, challenge: string, action: Action = 'redeem'): Redemption {
  const possession = schnorr.sign(possessionDigest(action, challenge, credential), hexToBytes(secret))
  return { ...credential, possession: bytesToHex(possession) }
}

export async function verifyPresentation(
  publicKey: CryptoKey, cohort: Cohort, challenge: string, request: Redemption, now: number, action: Action = 'redeem',
) {
  const { scope, expiresAt, pubkey, nonce, signature, possession } = request
  if (scope !== cohort.scope) return 'wrong scope'
  if (expiresAt !== cohort.expiresAt || !Number.isSafeInteger(now) || now >= expiresAt) return 'expired'
  if (!isHex(pubkey, 64) || !isHex(nonce, 64) || !isHex(signature, 512) || !isHex(possession, 128)) return 'malformed'
  const prepared = concatBytes(hexToBytes(nonce), message(cohort, pubkey))
  if (!await suite.verify(publicKey, hexToBytes(signature), prepared)) return 'bad credential'
  const digest = possessionDigest(action, challenge, request)
  if (!schnorr.verify(hexToBytes(possession), digest, hexToBytes(pubkey))) return 'wrong key'
  return 'valid'
}
