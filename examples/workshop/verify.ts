// A verifier needs only its independently agreed plan, public events and a clock.
// No key generation, storage, relay or signing takes place in this module.
import {
  COALITION_HEAD_COUNTS_PROFILE, CO_SIGNED_ADVISORIES_STATEMENTS_PROFILE,
  createDeploymentPolicy, verifyDeploymentPolicy, verifySignedEvent,
  type SignedEvent, type UnsignedEvent,
} from 'nostr-veil'

export type WorkshopRule = 'chapters' | 'six-keys'
interface Chapter {
  publisher: string
  circleId: string
}
export interface WorkshopPlan {
  organiser: string
  west: Chapter
  east: Chapter
  agenda: string
  opensAt: number
  nonce: string
  rule: WorkshopRule
}
export interface WorkshopEvidence {
  proposal: SignedEvent
  west?: SignedEvent
  east?: SignedEvent
}
export type ChapterStatus = 'unchecked' | 'missing' | 'invalid' | 'below-threshold' | 'met'
export interface WorkshopResult {
  decision: 'not-open' | 'expired' | 'invalid' | 'waiting' | 'below-threshold' | 'approved' | 'too-few-keys'
  west: ChapterStatus
  east: ChapterStatus
  /** Only available after both chapter proofs pass under the six-key rule. */
  distinctKeys?: number
}

export const workshopSeconds = 300
const minimum = 3
const limits = { maxRingSize: 32, maxSignatureWork: 1024, maxMetricCount: 1, maxTagCount: 48 }
const hex = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
const exactFields = (value: unknown, fields: string[]) =>
  record(value) && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field))

export function workshopScope(plan: WorkshopPlan): string | undefined {
  return plan.rule === 'six-keys' ? 'workshop.' + plan.nonce : undefined
}

/** Both chapters reconstruct these exact terms before signing or accepting a result. */
export function workshopProposal(plan: WorkshopPlan): UnsignedEvent {
  const { west, east, opensAt, organiser, rule, nonce, agenda } = plan
  if (!exactFields(plan, ['west', 'east', 'organiser', 'rule', 'agenda', 'nonce', 'opensAt'])
    || ![west, east].every(chapter => exactFields(chapter, ['publisher', 'circleId']))
    || ![organiser, nonce, west.publisher, east.publisher, west.circleId, east.circleId].every(hex)
    || new Set([organiser, west.publisher, east.publisher]).size !== 3 || west.circleId === east.circleId
    || !Number.isSafeInteger(opensAt) || opensAt < 0 || !Number.isSafeInteger(opensAt + workshopSeconds)
    || typeof agenda !== 'string' || !agenda.trim() || agenda.length > 512
    || (rule !== 'chapters' && rule !== 'six-keys')) throw new Error('Invalid workshop plan')

  return {
    kind: 1, created_at: opensAt, tags: [],
    content: JSON.stringify({
      purpose: 'joint-workshop-v1', agenda, nonce, closesAt: opensAt + workshopSeconds,
      west: { circleId: west.circleId, publisher: west.publisher },
      east: { circleId: east.circleId, publisher: east.publisher },
      minimumPerChapter: minimum, rule, scope: workshopScope(plan) ?? null,
    }),
  }
}

function checkChapter(
  event: unknown, chapter: Chapter, subject: string, plan: WorkshopPlan, now: number,
): ChapterStatus {
  if (!record(event) || event.pubkey !== chapter.publisher || event.content !== ''
    || typeof event.created_at !== 'number' || !Number.isSafeInteger(event.created_at) || event.created_at < plan.opensAt
    || !Array.isArray(event.tags) || event.tags.length > limits.maxTagCount) return 'invalid'
  const scope = workshopScope(plan)
  const tags = event.tags.filter(tag => Array.isArray(tag) && tag[0] === 'veil-scope')
  if (scope === undefined ? tags.length !== 0 : tags.length !== 1 || tags[0][1] !== scope) return 'invalid'

  // An allowlist of both publishers would also allow them to swap chapters.
  const policy = createDeploymentPolicy(CO_SIGNED_ADVISORIES_STATEMENTS_PROFILE, {
    expectedSubject: subject, acceptedCircleIds: [chapter.circleId], acceptedPublishers: [chapter.publisher],
    minDistinctSigners: minimum, maxAgeSeconds: workshopSeconds, maxFutureSeconds: 0,
  })
  const result = verifyDeploymentPolicy(event as unknown as SignedEvent, policy, { now, limits })
  if (result.valid) return 'met'
  return result.issues?.length && result.issues.every(issue => issue.code === 'proof.threshold_not_met')
    ? 'below-threshold' : 'invalid'
}

/** Pass the plan obtained independently of the submitted JSON. Only 'approved' permits the workshop. */
export function verifyWorkshop(plan: WorkshopPlan, evidence: unknown, now: number): WorkshopResult {
  const stopped = (decision: 'invalid' | 'expired' | 'not-open'): WorkshopResult =>
    ({ decision, west: 'unchecked', east: 'unchecked' })
  let expected: UnsignedEvent
  try { expected = workshopProposal(plan) }
  catch { return stopped('invalid') }
  if (!Number.isSafeInteger(now) || now < 0 || !record(evidence)
    || Object.keys(evidence).some(key => !['proposal', 'west', 'east'].includes(key))) return stopped('invalid')
  const { proposal } = evidence
  if (!record(proposal) || proposal.pubkey !== plan.organiser || proposal.kind !== expected.kind
    || !Array.isArray(proposal.tags) || proposal.tags.length !== 0 || proposal.created_at !== plan.opensAt
    || proposal.content !== expected.content || !verifySignedEvent(proposal as unknown as SignedEvent)) return stopped('invalid')
  if (now < plan.opensAt) return stopped('not-open')
  if (now >= plan.opensAt + workshopSeconds) return stopped('expired')

  const subject = proposal.id as string
  const check = (name: 'west' | 'east') => Object.hasOwn(evidence, name)
    ? checkChapter(evidence[name], plan[name], subject, plan, now) : 'missing'
  const west = check('west'), east = check('east')
  for (const status of ['invalid', 'missing', 'below-threshold'] as const) {
    if (west === status || east === status) return { decision: status === 'missing' ? 'waiting' : status, west, east }
  }
  if (plan.rule === 'chapters') return { decision: 'approved', west, east }

  // Count across chapters only after checking each appointment and its own quorum.
  const circles = [plan.west.circleId, plan.east.circleId]
  const policy = createDeploymentPolicy(COALITION_HEAD_COUNTS_PROFILE, {
    expectedSubject: subject, acceptedCircleIds: circles, requiredCircleIds: circles,
    acceptedPublishers: [plan.west.publisher, plan.east.publisher],
    minDistinctSigners: 6, maxAgeSeconds: workshopSeconds, maxFutureSeconds: 0,
  })
  const checked = verifyDeploymentPolicy([evidence.west, evidence.east] as SignedEvent[], policy, { now, limits })
  const federation = checked.profileVerification.federation
  if (!federation?.valid || federation.scope !== workshopScope(plan)) return { decision: 'invalid', west, east }
  const distinctKeys = federation.distinctSigners
  if (checked.valid && distinctKeys >= 6) return { decision: 'approved', west, east, distinctKeys }
  if (distinctKeys < 6 && checked.issues?.length && checked.issues.every(issue => issue.code === 'federation.threshold_not_met')) {
    return { decision: 'too-few-keys', west, east, distinctKeys }
  }
  return { decision: 'invalid', west, east }
}
