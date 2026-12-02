import {
  NIP85_KINDS,
  aggregateEventContributions,
  canonicalEventSubject,
  contributeEventAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  exampleKeys,
  memberIndex,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'field-incident-confirmations'

// The subject is the id of the incident report event, which describes one
// incident with its place and time. The ring is a roster of six monitors,
// each enrolled with a per-circle key so that the ring does not show their
// main identities. A monitor who saw the incident contributes { rank: 1 }; one
// who was not there does not sign. The aggregator and the verifier both bound
// each confirmation to exactly 1, so the summed rank is the number of
// confirmations and equals the distinct signer count. Three of the six
// confirm: had all six confirmed, the event would show that every monitor did,
// and a collector who sees who sends each confirmation knows who confirmed.
// The event id and the keys are stand-ins.
const reportEventId = canonicalEventSubject('b5'.repeat(32))
const monitors = exampleKeys(['f1', 'f2', 'f3', 'f4', 'f5', 'f6'])
const circle = createTrustCircle(monitors.map(member => member.pub))
const confirmationBounds = { rank: { min: 1, max: 1, integer: true, required: true } }
const witnesses = [monitors[0], monitors[1], monitors[4]]

const contributions = witnesses.map(monitor =>
  contributeEventAssertion(
    circle,
    reportEventId,
    { rank: 1 },
    monitor.priv,
    memberIndex(circle, monitor.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateEventContributions(
  circle,
  reportEventId,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: confirmationBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: reportEventId,
  subjectTag: 'e',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: confirmationBounds,
})
