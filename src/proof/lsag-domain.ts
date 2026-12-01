/**
 * ring-sig's own LSAG domain, which it leaves out of a signature made under
 * it. nostr-veil signs under no other, and the aggregator takes no contribution
 * signed under another.
 *
 * Internal: not re-exported from `nostr-veil/proof`.
 */
export const DEFAULT_LSAG_DOMAIN = 'lsag-v1'
