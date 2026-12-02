import {
  NIP85_KINDS,
  aggregateIdentifierContributions,
  canonicalGithubRepositorySubject,
  contributeIdentifierAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  memberIndex,
  proofVersion,
  quietMembers,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'release-merge-signoff-quorums'
// The profile's k namespace: a number from nostr-veil's block of 40000
// upwards, with no meaning outside this profile.
const signOffProfileKind = '40002'

// The subject is the exact commit to be merged or released, named by its full
// commit id: a branch or tag name can be moved, so it is never the ref. Each
// maintainer who approves contributes { rank: 1 }; one who does not approve
// does not sign. The sum of the rank metric is the number of sign-offs, and it
// equals the number of distinct signers because the aggregator and the
// verifier both bound each sign-off to exactly 1. The quorum is the signer
// threshold. Here three of the circle's five maintainers sign off: the ring
// lists all five, so a count of five would show that every one of them did.
// The repository and commit id here are stand-ins.
const commitSubject = canonicalGithubRepositorySubject(
  'example-org',
  'widget',
  '3f'.repeat(20),
)
const circle = createTrustCircle([...defaultMembers, ...quietMembers].map(member => member.pub))
const signOffBounds = { rank: { min: 1, max: 1, integer: true, required: true } }

const contributions = defaultMembers.map(maintainer =>
  contributeIdentifierAssertion(
    circle,
    commitSubject,
    signOffProfileKind,
    { rank: 1 },
    maintainer.priv,
    memberIndex(circle, maintainer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  commitSubject,
  signOffProfileKind,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: signOffBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: commitSubject,
  subjectTag: 'k',
  subjectTagValue: signOffProfileKind,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: signOffBounds,
})
