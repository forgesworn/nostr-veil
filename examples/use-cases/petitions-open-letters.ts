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

const slug = 'petitions-open-letters'

// The subject is the id of the open letter event, so a signature covers that
// exact text: an edited letter is another event and has to be signed again.
// The ring is a roster of eight staff, and anyone who reads the assertion can
// see it. A member who signs contributes { rank: 1 }; a member who does not
// support the letter does not sign. The aggregator and the verifier both bound
// each signature to exactly 1, so the summed rank is the number of signatures
// and equals the distinct signer count. Three of the eight sign: had all eight
// signed, the event would show that every member signed. The organiser who
// collects the signatures should receive them over a channel that does not
// show who sent each, or it knows who signed. The event id and the keys are
// stand-ins.
const letterEventId = canonicalEventSubject('b1'.repeat(32))
const roster = exampleKeys(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'])
const circle = createTrustCircle(roster.map(member => member.pub))
const signatureBounds = { rank: { min: 1, max: 1, integer: true, required: true } }
const signers = [roster[1], roster[4], roster[6]]

const contributions = signers.map(member =>
  contributeEventAssertion(
    circle,
    letterEventId,
    { rank: 1 },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateEventContributions(
  circle,
  letterEventId,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: signatureBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: letterEventId,
  subjectTag: 'e',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: signatureBounds,
})
