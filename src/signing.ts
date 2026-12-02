import { sha256 } from '@noble/hashes/sha2.js'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { field } from './field.js'

export interface UnsignedEvent {
  kind: number
  tags: string[][]
  content: string
  created_at?: number
  pubkey?: string
}

export interface SignedEvent {
  id: string
  pubkey: string
  created_at: number
  kind: number
  tags: string[][]
  content: string
  sig: string
}

/**
 * Compute the NIP-01 event ID (SHA-256 of the canonical serialisation).
 *
 * The canonical serialisation is the JSON array `[0, pubkey, created_at, kind, tags, content]`
 * with no extra whitespace, as defined in NIP-01.
 *
 * @param event - Object containing `pubkey`, `created_at`, `kind`, `tags`, and `content`
 * @returns A 64-char hex SHA-256 digest that serves as the event's `id` field
 *
 * @example
 * const id = computeEventId({ pubkey, created_at: Math.floor(Date.now() / 1000), kind: 1, tags: [], content: 'hello' })
 * // '2cf24dba…' (64-char hex)
 */
export function computeEventId(
  event: { pubkey: string; created_at: number; kind: number; tags: string[][]; content: string }
): string {
  // Each field is read through field(), so a field Object.prototype holds is
  // not hashed as one the event leaves out
  const serialised = JSON.stringify([
    0,
    field(event, 'pubkey'),
    field(event, 'created_at'),
    field(event, 'kind'),
    field(event, 'tags'),
    field(event, 'content'),
  ])
  return bytesToHex(sha256(new TextEncoder().encode(serialised)))
}

/**
 * Sign an unsigned event template with a Schnorr private key, producing a fully-signed Nostr event.
 *
 * If `template.created_at` is omitted, the current Unix timestamp is used. The
 * `pubkey` is derived from the private key via BIP-340 Schnorr, so the caller
 * need not supply it separately.
 *
 * @param template - An {@link UnsignedEvent} with `kind`, `tags`, and `content` (plus optional `created_at`)
 * @param privateKey - 32-byte hex-encoded Schnorr private key (64 chars)
 * @returns A fully-signed {@link SignedEvent} with `id`, `pubkey`, `created_at`, `sig`, and all template fields
 *
 * @example
 * const tmpl = buildUserAssertion(subjectPubkey, { rank: 85 })
 * const event = signEvent(tmpl, providerPrivkey)
 * // event.id, event.pubkey, event.sig are now populated
 */
export function signEvent(template: UnsignedEvent, privateKey: string): SignedEvent {
  const pubkey = bytesToHex(schnorr.getPublicKey(hexToBytes(privateKey)))
  const created_at = field(template, 'created_at') as number | undefined ?? Math.floor(Date.now() / 1000)

  const event = {
    pubkey,
    created_at,
    kind: field(template, 'kind'),
    tags: field(template, 'tags'),
    content: field(template, 'content'),
  }

  const id = computeEventId(event)
  const sig = bytesToHex(schnorr.sign(hexToBytes(id), hexToBytes(privateKey)))

  return { ...event, id, sig }
}

/**
 * Verify a fully-signed Nostr event.
 *
 * Checks both the event id (NIP-01 canonical serialisation) and the BIP-340
 * Schnorr signature. Use this after fetching an assertion from an untrusted
 * relay, before acting on its proof or score.
 */
export function verifySignedEvent(event: SignedEvent): boolean {
  // What a relay returns can be anything, and only an object has an id to check
  if (event === null || typeof event !== 'object') return false
  // The id is a hash of JSON, which has no form for a number that is not
  // finite and writes it as null. An id made over one date of that kind is the
  // id for every other, so such an event is not what anybody signed.
  if (!Number.isFinite(field(event, 'created_at')) || !Number.isFinite(field(event, 'kind'))) return false
  // The id hashes the event's tags and content as field() reads them. An event
  // whose tags is not a list, or whose content is not text, is not a Nostr
  // event, and its signature must not vouch for tags a verifier would then
  // find elsewhere
  if (!Array.isArray(field(event, 'tags')) || typeof field(event, 'content') !== 'string') return false
  try {
    // Inside the guard as well: serialising an event whose tags or content are
    // nested thousands deep overflows the stack
    if (computeEventId(event) !== field(event, 'id')) return false
    return schnorr.verify(hexToBytes(field(event, 'sig')), hexToBytes(field(event, 'id')), hexToBytes(field(event, 'pubkey')))
  } catch {
    return false
  }
}
