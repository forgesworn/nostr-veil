import {
  NIP85_KINDS,
  aggregateContributions,
  canonicalPubkeySubject,
  contributeAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  memberIndex,
  proofVersion,
  quietMembers,
  subjectPubkey,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'maintainer-key-concerns'

// The subject is a key the project trusts, here a release-signing key that is
// not in the maintainer circle. Each maintainer who has a concern about it
// contributes { reports_cnt_recd: 1 }. In a deployment the collector holds the
// concerns until enough distinct maintainers have raised one; here three of
// the circle's five have. The ring lists all five, so a count of five would
// show that every member raised one. The published sum is the number of
// concerns, and it equals the number of distinct signers because the
// aggregator and the verifier both bound each concern to exactly 1. Where the
// flagged key is a member's, the profile verifier sets one signature aside, so
// the count needs one more concern.
const flaggedKey = canonicalPubkeySubject(subjectPubkey)
const circle = createTrustCircle([...defaultMembers, ...quietMembers].map(member => member.pub))
const concernBounds = { reports_cnt_recd: { min: 1, max: 1, integer: true, required: true } }

const contributions = defaultMembers.map(maintainer =>
  contributeAssertion(
    circle,
    flaggedKey,
    { reports_cnt_recd: 1 },
    maintainer.priv,
    memberIndex(circle, maintainer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateContributions(
  circle,
  flaggedKey,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: concernBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.USER,
  subject: flaggedKey,
  subjectTag: 'p',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: concernBounds,
})
