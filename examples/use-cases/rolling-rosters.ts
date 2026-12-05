import {
  ROLLING_ROSTERS_PROFILE,
  canonicalEventSubject,
  createDeploymentPolicy,
  createTrustCircle,
  signEvent,
} from 'nostr-veil'
import type { SignedEvent } from 'nostr-veil'
import { exampleKeys, exampleNow, signScopedCount, verifyScopedCount } from './_shared.js'
import type { FederationUseCaseResult } from './_shared.js'

const slug = 'rolling-rosters'
export const scope = 'rolling-rosters.example.round-01'
export const members = exampleKeys(['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8', 'b9'])
export const [initialPublisher, expandedPublisher, organiser] = exampleKeys(['ba', 'bb', 'bc'])
export const initial = createTrustCircle(members.slice(0, 8).map(member => member.pub), { scope })
export const expanded = createTrustCircle(members.map(member => member.pub), { scope })
const circlesByPublisher = new Map([
  [initialPublisher.pub, initial.circleId],
  [expandedPublisher.pub, expanded.circleId],
])

export const round = signEvent({
  kind: 1,
  tags: [],
  content: JSON.stringify({ purpose: 'Example participation during a roster expansion', scope, closesAt: exampleNow }),
  created_at: exampleNow - 120,
}, organiser.priv)
export const subject = canonicalEventSubject(round.id)
const circleIds = [...circlesByPublisher.values()]
export const policy = createDeploymentPolicy(ROLLING_ROSTERS_PROFILE, {
  expectedSubject: subject,
  acceptedCircleIds: circleIds,
  requiredCircleIds: circleIds,
  acceptedPublishers: [...circlesByPublisher.keys()],
  metricPolicies: { rank: { required: true, min: 1, max: 100, integer: true } },
  now: exampleNow,
})

// The third member signed in both snapshots. The new member signed in the expanded roster.
export const events = [
  signScopedCount(initial, subject, members.slice(0, 3), initialPublisher),
  signScopedCount(expanded, subject, [members[2], members[5], members[8]], expandedPublisher),
]

export function verifyRollingRosterCount(assertions: readonly SignedEvent[], now: number) {
  return verifyScopedCount(assertions, policy, scope, circlesByPublisher, now)
}

const proof = verifyRollingRosterCount(events, exampleNow)
if (proof?.circleCount !== 2 || proof.distinctSigners !== 5 || proof.totalSignatures !== 6) {
  throw new Error(`${slug}: expected five distinct keys across six signatures from two roster snapshots`)
}

export const result: FederationUseCaseResult = { slug, events, proof }
