import { field } from '../field.js'

/**
 * NIP-85 assertion kind numbers.
 *
 * Note: The NIP README lists kind 10040 as "OpenTimestamps" (NIP-03), but the
 * NIP-85 spec text explicitly claims 10040 for provider declarations. This is
 * an upstream collision — we follow NIP-85's spec text. Kind 30385 is defined
 * in the NIP-85 spec but absent from the NIP README kind table.
 */
export const NIP85_KINDS = {
  USER: 30382,
  EVENT: 30383,
  ADDRESSABLE: 30384,
  IDENTIFIER: 30385,
  PROVIDER: 10040,
} as const

/** Human-readable names for the NIP-85 event kinds. */
export const NIP85_KIND_DESCRIPTIONS: Readonly<Record<number, string>> = {
  [NIP85_KINDS.USER]: 'NIP-85 kind 30382: user assertion',
  [NIP85_KINDS.EVENT]: 'NIP-85 kind 30383: event assertion',
  [NIP85_KINDS.ADDRESSABLE]: 'NIP-85 kind 30384: addressable event assertion',
  [NIP85_KINDS.IDENTIFIER]: 'NIP-85 kind 30385: NIP-73/external identifier assertion',
  [NIP85_KINDS.PROVIDER]: 'NIP-85 kind 10040: trusted service provider declaration',
}

export function describeNip85Kind(kind: number): string {
  return field(NIP85_KIND_DESCRIPTIONS, String(kind)) as string | undefined ?? `Nostr kind ${kind}`
}

/** Kind 30382 user assertion metrics */
export interface UserMetrics {
  followers?: number
  rank?: number
  first_created_at?: number
  post_cnt?: number
  reply_cnt?: number
  reactions_cnt?: number
  zap_amt_recd?: number
  zap_amt_sent?: number
  zap_cnt_recd?: number
  zap_cnt_sent?: number
  zap_avg_amt_day_recd?: number
  zap_avg_amt_day_sent?: number
  reports_cnt_recd?: number
  reports_cnt_sent?: number
  t?: string
  active_hours_start?: number
  active_hours_end?: number
}

/** Kind 30383/30384 event assertion metrics */
export interface EventMetrics {
  rank?: number
  comment_cnt?: number
  quote_cnt?: number
  repost_cnt?: number
  reaction_cnt?: number
  zap_cnt?: number
  zap_amount?: number
}

/** Kind 30385 identifier assertion metrics */
export interface IdentifierMetrics {
  rank?: number
  comment_cnt?: number
  reaction_cnt?: number
}

/** Provider declaration entry for kind 10040 */
export interface ProviderEntry {
  kind: number
  metric: string
  servicePubkey: string
  relayHint: string
}

/** Unsigned event template */
export interface EventTemplate {
  kind: number
  tags: string[][]
  content: string
  created_at?: number
}

/** Parsed assertion */
export interface ParsedAssertion {
  kind: number
  subject: string
  metrics: Record<string, string | number>
}

/** Parsed provider declaration */
export interface ParsedProvider {
  kind: number
  metric: string
  servicePubkey: string
  relayHint: string
}

/** Validation result */
export interface ValidationResult {
  valid: boolean
  errors: string[]
}
