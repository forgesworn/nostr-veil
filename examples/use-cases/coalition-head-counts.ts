import {
  COALITION_HEAD_COUNTS_PROFILE,
  aggregateEventContributions,
  canonicalEventSubject,
  contributeEventAssertion,
  createDeploymentPolicy,
  createTrustCircle,
  signEvent,
  verifyDeploymentPolicy,
} from 'nostr-veil'
import type { FederationVerification, SignedEvent, TrustCircle } from 'nostr-veil'
import { exampleKeys, exampleNow, memberIndex, proofVersion } from './_shared.js'
import type { ExampleKey, FederationUseCaseResult } from './_shared.js'

const slug = 'coalition-head-counts'
const scope = 'coalition.example.roll-call-01'
const members = exampleKeys(['81', '82', '83', '84', '85', '86', '87', '88', '89', '8a', '8b'])
const [westPublisher, eastPublisher, organiser] = exampleKeys(['8c', '8d', '8e'])
const west = createTrustCircle(members.slice(0, 7).map(member => member.pub), { scope })
const east = createTrustCircle(members.slice(4).map(member => member.pub), { scope })

export const rollCall = signEvent({
  kind: 1,
  tags: [],
  content: JSON.stringify({ purpose: 'Example coalition participation roll call', scope, closesAt: exampleNow }),
  created_at: exampleNow - 60,
}, organiser.priv)
const subject = canonicalEventSubject(rollCall.id)

const publishersByCircle = new Map([
  [west.circleId, westPublisher.pub],
  [east.circleId, eastPublisher.pub],
])
const circleIds = [...publishersByCircle.keys()]
export const policy = createDeploymentPolicy(COALITION_HEAD_COUNTS_PROFILE, {
  acceptedCircleIds: circleIds,
  requiredCircleIds: circleIds,
  acceptedPublishers: [...publishersByCircle.values()],
  expectedSubject: subject,
  metricPolicies: { rank: { required: true, min: 1, max: 100, integer: true } },
  now: exampleNow,
})

const rankBound = COALITION_HEAD_COUNTS_PROFILE.metrics[0].contribution
if (rankBound === undefined) throw new Error('The coalition profile bounds each confirmation')
const contributionBounds = { rank: rankBound }

export function signCount(circle: TrustCircle, signers: ExampleKey[], publisher: ExampleKey): SignedEvent {
  const contributions = signers.map(signer => contributeEventAssertion(
    circle, subject, { rank: 1 }, signer.priv, memberIndex(circle, signer.pub), { proofVersion },
  ))
  return signEvent({
    ...aggregateEventContributions(circle, subject, contributions, {
      proofVersion,
      aggregate: 'sum',
      contributionBounds,
    }),
    created_at: exampleNow,
  }, publisher.priv)
}

// Each organisation has four confirmations. One enrolled key signed in both.
export const events = [
  signCount(west, [members[0], members[1], members[2], members[4]], westPublisher),
  signCount(east, [members[4], members[7], members[8], members[9]], eastPublisher),
]

export function verifyCoalitionHeadCount(assertions: readonly SignedEvent[], now: number): FederationVerification | undefined {
  if (assertions.length !== publishersByCircle.size) return undefined

  const verification = verifyDeploymentPolicy(assertions, policy, { now })
  const { events: checked, federation } = verification.profileVerification
  if (!verification.valid || federation?.scope !== scope) return undefined

  const fromAppointedPublishers = checked.every(({ circleId }, index) =>
    circleId !== null && publishersByCircle.get(circleId) === assertions[index].pubkey,
  )
  return fromAppointedPublishers ? federation : undefined
}

const proof = verifyCoalitionHeadCount(events, exampleNow)
if (proof === undefined || proof.totalSignatures !== 8 || proof.distinctSigners !== 7) {
  throw new Error(`${slug}: expected seven distinct keys across eight confirmations`)
}

export const result: FederationUseCaseResult = { slug, events, proof }
