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

const slug = 'leak-authentication'

// The subject is the id of the statement event, which the signers post under
// a throwaway key. The ring is six keys the signers chose because each is tied
// to someone at the organisation; the holders of the other three did not sign
// and were not asked. Each signer contributes { rank: 1 }, bounded to exactly
// 1, so the summed rank is the number of ring keys that signed. Three
// signatures are three keys: they are three people only if every key in the
// ring belongs to a different person, which a reader has to check key by key.
// Had all six signed, the event would show that every key did, and whoever
// collects the signatures knows who signed if it sees who sends each. The
// profile asks for three signatures; a lone source's signature verifies the
// same way under a deployment policy that lowers the threshold to one. The
// event id and the keys are stand-ins.
const statementEventId = canonicalEventSubject('b3'.repeat(32))
const ring = exampleKeys(['d1', 'd2', 'd3', 'd4', 'd5', 'd6'])
const circle = createTrustCircle(ring.map(member => member.pub))
const signatureBounds = { rank: { min: 1, max: 1, integer: true, required: true } }
const signers = [ring[0], ring[3], ring[5]]

const contributions = signers.map(signer =>
  contributeEventAssertion(
    circle,
    statementEventId,
    { rank: 1 },
    signer.priv,
    memberIndex(circle, signer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateEventContributions(
  circle,
  statementEventId,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: signatureBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: statementEventId,
  subjectTag: 'e',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: signatureBounds,
})
