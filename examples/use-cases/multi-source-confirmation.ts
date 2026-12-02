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

const slug = 'multi-source-confirmation'

// The subject is the id of the claim event the reporter drafted, which stays
// with the reporter and the editor until publication. The ring is seven keys
// the reporter tied to different people at the organisation, more than the
// people approached. A source who confirms the claim from their own knowledge
// contributes { rank: 1 }; one who cannot confirm does not sign. The
// aggregator and the verifier both bound each confirmation to exactly 1, so
// the summed rank is the number of confirmations and equals the distinct
// signer count. Three of the seven confirm. The proof hides which from the
// editor, not from a reporter who saw who sent each confirmation. The event id
// and the keys are stand-ins.
const claimEventId = canonicalEventSubject('b4'.repeat(32))
const ring = exampleKeys(['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'])
const circle = createTrustCircle(ring.map(member => member.pub))
const confirmationBounds = { rank: { min: 1, max: 1, integer: true, required: true } }
const sources = [ring[1], ring[2], ring[5]]

const contributions = sources.map(source =>
  contributeEventAssertion(
    circle,
    claimEventId,
    { rank: 1 },
    source.priv,
    memberIndex(circle, source.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateEventContributions(
  circle,
  claimEventId,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: confirmationBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: claimEventId,
  subjectTag: 'e',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: confirmationBounds,
})
