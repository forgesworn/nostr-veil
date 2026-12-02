import { field } from '../field.js'

/**
 * ring-sig's own LSAG domain, which it leaves out of a signature made under
 * it. nostr-veil signs under no other, and the aggregator takes no contribution
 * signed under another.
 *
 * Internal: not re-exported from `nostr-veil/proof`.
 */
export const DEFAULT_LSAG_DOMAIN = 'lsag-v1'

/**
 * A signature as ring-sig is handed it to verify. ring-sig reads a signature
 * with no domain as made under its own. Where Object.prototype holds a
 * domain, ring-sig is handed a copy of the seven fields it reads, each read
 * through field(), with the signature's domain or, where it names none,
 * ring-sig's own. Anywhere else it is handed the signature itself.
 */
export function forRingSig<T extends object>(signature: T): T {
  if (!Object.hasOwn(Object.prototype, 'domain')) return signature
  const keyImage = field(signature, 'keyImage')
  const c0 = field(signature, 'c0')
  const responses = field(signature, 'responses')
  const message = field(signature, 'message')
  const electionId = field(signature, 'electionId')
  const ring = field(signature, 'ring')
  const domain = field(signature, 'domain') ?? DEFAULT_LSAG_DOMAIN
  return { keyImage, c0, responses, message, electionId, ring, domain } as unknown as T
}
