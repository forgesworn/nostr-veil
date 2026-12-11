// In-memory trial only. The organiser generates the fixed, trusted configuration
// and also collects. No private transport, storage, restart handling or enrolment.
import {
  aggregateEventContributions,
  CO_SIGNED_ADVISORIES_STATEMENTS_PROFILE,
  createDeploymentPolicy,
  signEvent,
  verifyDeploymentPolicy,
} from '../../src/index.js'
import type { Contribution, SignedEvent, TrustCircle } from '../../src/index.js'

const units = {
  proofVersion: 'v2',
  aggregate: 'sum',
  contributionBounds: { rank: { min: 1, max: 1, integer: true, required: true } },
} as const

export function supportRound(config: {
  statement: string
  nonce: string
  target: number
  circle: TrustCircle
  opens: number
  closes: number
  publisher: string
}) {
  const { statement, nonce, target, circle, opens, closes, publisher } = config
  const request = signEvent({
    kind: 1, created_at: opens, tags: [],
    content: JSON.stringify({ statement, nonce, target, circleId: circle.circleId, closes }),
  }, publisher)
  const policy = createDeploymentPolicy(CO_SIGNED_ADVISORIES_STATEMENTS_PROFILE, {
    expectedSubject: request.id,
    acceptedPublishers: [request.pubkey],
    acceptedCircleIds: [circle.circleId],
    minDistinctSigners: target,
    maxAgeSeconds: closes - opens,
    maxFutureSeconds: 0,
  })
  const active = (now: number) => Number.isSafeInteger(now) && now >= opens && now < closes
  const pending = new Map<string, Contribution>()

  return {
    request,
    // Only the transition to the target emits a proof. Silence is not a receipt.
    offer(input: Contribution, now: number): SignedEvent | undefined {
      if (!active(now) || pending.size === target) return
      const contribution = structuredClone(input)
      if (Object.keys(contribution.metrics).length !== 1) return
      try {
        aggregateEventContributions(circle, request.id, [contribution], units)
      } catch {
        return
      }
      const image = contribution.keyImage.toLowerCase()
      if (pending.has(image)) return
      pending.set(image, contribution)
      if (pending.size < target) return
      const aggregate = aggregateEventContributions(circle, request.id, [...pending.values()], units)
      return signEvent({ ...aggregate, created_at: now }, publisher)
    },

    // The reader uses only the locally pinned policy, the signed result and the clock.
    confirmed(proof: SignedEvent, now: number): number | undefined {
      if (!active(now) || !active(proof.created_at) || proof.tags.some(tag => tag[0] === 'veil-scope')) return
      const result = verifyDeploymentPolicy(proof, policy, { now })
      if (result.valid) return result.profileVerification.events[0].proof.distinctSigners
    },
  }
}
