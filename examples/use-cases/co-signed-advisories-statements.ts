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

const slug = 'co-signed-advisories-statements'

// The subject is the id of the advisory event, which the project publishes
// under its own key. The ring is the project's five maintainers. A maintainer
// who stands behind the advisory contributes { rank: 1 }; one who disagrees or
// abstains does not sign. The aggregator and the verifier both bound each
// co-signature to exactly 1, so the summed rank is the number of co-signers
// and equals the distinct signer count. Three of the five co-sign, which meets
// a quorum of three, the profile's threshold. Had all five co-signed, the
// event would show that every maintainer did, and a collector who sees who
// sends each co-signature knows who co-signed. The event id and the keys are
// stand-ins.
const advisoryEventId = canonicalEventSubject('b2'.repeat(32))
const maintainers = exampleKeys(['c1', 'c2', 'c3', 'c4', 'c5'])
const circle = createTrustCircle(maintainers.map(member => member.pub))
const coSignatureBounds = { rank: { min: 1, max: 1, integer: true, required: true } }
const coSigners = [maintainers[0], maintainers[2], maintainers[3]]

const contributions = coSigners.map(maintainer =>
  contributeEventAssertion(
    circle,
    advisoryEventId,
    { rank: 1 },
    maintainer.priv,
    memberIndex(circle, maintainer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateEventContributions(
  circle,
  advisoryEventId,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: coSignatureBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: advisoryEventId,
  subjectTag: 'e',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: coSignatureBounds,
})
