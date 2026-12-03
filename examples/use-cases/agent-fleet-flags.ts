import {
  NIP85_KINDS,
  aggregateEventContributions,
  canonicalEventSubject,
  computeEventId,
  contributeEventAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  exampleNow,
  memberIndex,
  nonSignerPubkeys,
  proofVersion,
  subjectPubkey,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'agent-fleet-flags'

// The subject is the id of the event the fleet flagged, here a stand-in note
// whose author is not in the ring. Each instance of the operator's fleet holds
// a key of its own, and an instance that finds the note breaks the operator's
// published rules contributes { reaction_cnt: 1 }. The collector holds the
// flags until enough distinct keys have raised one. The published sum is the
// number of flags, and it equals the number of distinct signers because the
// aggregator and the verifier both bound each flag to exactly 1. The fleet's
// ring holds eight keys and three of them flag the note: flags from every key
// would show that every key flagged it, and a collector that saw who sent each
// flag would know which instances raised one. The operator provisions every
// key, so to anyone outside it the count is the operator's statement.
export const flaggedNote = {
  pubkey: subjectPubkey,
  created_at: exampleNow - 120,
  kind: 1,
  tags: [],
  content: '(the note the fleet flagged)',
}
const flagged = canonicalEventSubject(computeEventId(flaggedNote))
const fleet = createTrustCircle([...defaultMembers.map(instance => instance.pub), ...nonSignerPubkeys])
const flagBounds = { reaction_cnt: { min: 1, max: 1, integer: true, required: true } }

const contributions = defaultMembers.map(instance =>
  contributeEventAssertion(
    fleet,
    flagged,
    { reaction_cnt: 1 },
    instance.priv,
    memberIndex(fleet, instance.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateEventContributions(
  fleet,
  flagged,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: flagBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: flagged,
  subjectTag: 'e',
  circleId: fleet.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: flagBounds,
})
