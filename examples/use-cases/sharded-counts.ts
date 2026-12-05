import {
  SHARDED_COUNTS_PROFILE,
  canonicalEventSubject,
  createDeploymentPolicy,
  createTrustCircle,
  signEvent,
} from 'nostr-veil'
import type { SignedEvent } from 'nostr-veil'
import { exampleKeys, exampleNow, signScopedCount, verifyScopedCount } from './_shared.js'
import type { FederationUseCaseResult } from './_shared.js'

const slug = 'sharded-counts'
export const scope = 'sharded-counts.example.round-01'
export const members = exampleKeys(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'aa', 'ab', 'ac'])
export const [firstPublisher, secondPublisher, organiser] = exampleKeys(['ad', 'ae', 'af'])
export const circle = createTrustCircle(members.map(member => member.pub), { scope })
export const maxEventBytes = 8 * 1024
const circlesByPublisher = new Map([
  [firstPublisher.pub, circle.circleId],
  [secondPublisher.pub, circle.circleId],
])

export const round = signEvent({
  kind: 1,
  tags: [],
  content: JSON.stringify({ purpose: 'Example sharded participation count', scope, closesAt: exampleNow }),
  created_at: exampleNow - 60,
}, organiser.priv)
export const subject = canonicalEventSubject(round.id)
export const policy = createDeploymentPolicy(SHARDED_COUNTS_PROFILE, {
  expectedSubject: subject,
  acceptedCircleIds: [circle.circleId],
  acceptedPublishers: [...circlesByPublisher.keys()],
  metricPolicies: { rank: { required: true, min: 1, max: 100, integer: true } },
  now: exampleNow,
})

// Both events carry the full ring. One member contributes to both shards.
export const events = [
  signScopedCount(circle, subject, members.slice(0, 4), firstPublisher),
  signScopedCount(circle, subject, members.slice(3, 7), secondPublisher),
]

export function verifyShardedCount(assertions: readonly SignedEvent[], now: number) {
  const proof = verifyScopedCount(assertions, policy, scope, circlesByPublisher, now)
  if (proof === undefined) return undefined

  const encoder = new TextEncoder()
  const withinBudget = assertions.every(event => encoder.encode(JSON.stringify(event)).length <= maxEventBytes)
  return withinBudget ? proof : undefined
}

const proof = verifyShardedCount(events, exampleNow)
if (proof?.circleCount !== 1 || proof.distinctSigners !== 7 || proof.totalSignatures !== 8) {
  throw new Error(`${slug}: expected seven distinct keys across eight signatures from one ring`)
}

export const result: FederationUseCaseResult = { slug, events, proof }
