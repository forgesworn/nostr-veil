// A replay exercise only. The file contains three synthetic, pre-signed cases.
// No answer from a reader is inferred from a successful signature check.
import { verifySignedEvent, type SignedEvent, type UnsignedEvent } from 'nostr-veil'
import { verifyWorkshop, type WorkshopPlan, type WorkshopEvidence, type ChapterStatus } from './verify.js'

export type Method = 'reports' | 'proofs'
export type Reader = 'A' | 'B'
type Side = 'west' | 'east'
export interface TrialCase {
  plan: WorkshopPlan
  proofs: WorkshopEvidence
  reports: Partial<Record<Side, SignedEvent>>
}

export function schedule(reader: Reader) {
  const order: Method[] = reader === 'A' ? ['reports', 'proofs'] : ['proofs', 'reports']
  return order.flatMap(method => [0, 1, 2].map(index => ({ method, index })))
}

export function chairReport(proposal: SignedEvent, chapter: Side, met: boolean): UnsignedEvent {
  return {
    kind: 1, created_at: proposal.created_at, tags: [],
    content: JSON.stringify(['workshop-chair-v1', proposal.id, chapter, met ? 'met' : 'below-threshold']),
  }
}

/** Recover what the two named chairs signed, or check the two member proofs.
 * Only returns the chapter findings in a frozen exercise. Never authorises a booking. */
export function reviewCase(packet: TrialCase, method: Method): Record<Side, ChapterStatus> {
  const { plan, proofs, reports } = packet
  const { proposal } = proofs
  const refused = { west: 'invalid', east: 'invalid' } as const
  // Every case is replayed exactly one minute after its fictional opening.
  const asOf = plan.opensAt + 60
  // Check the proposal without consulting either set of results. Only a valid
  // open proposal can be waiting for both chapters.
  if (plan.rule !== 'chapters' || verifyWorkshop(plan, { proposal }, asOf).decision !== 'waiting') return refused
  if (method === 'proofs') {
    const { west, east } = verifyWorkshop(plan, proofs, asOf)
    return { west, east }
  }
  function read(side: Side): ChapterStatus {
    if (!Object.hasOwn(reports, side)) return 'missing'
    const event = reports[side]
    if (!event || event.pubkey !== plan[side].publisher || event.created_at !== proposal.created_at
      || event.kind !== 1 || !Array.isArray(event.tags) || event.tags.length || !verifySignedEvent(event)) return 'invalid'
    if (event.content === chairReport(proposal, side, true).content) return 'met'
    if (event.content === chairReport(proposal, side, false).content) return 'below-threshold'
    return 'invalid'
  }
  return { west: read('west'), east: read('east') }
}
