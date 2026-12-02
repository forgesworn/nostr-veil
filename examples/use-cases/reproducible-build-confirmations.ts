import {
  NIP85_KINDS,
  aggregateIdentifierContributions,
  canonicalPackageDigestSubject,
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

const slug = 'reproducible-build-confirmations'
// The profile's k namespace: a number from nostr-veil's block of 40000
// upwards, with no meaning outside this profile.
const rebuildProfileKind = '40001'

// The subject is the digest of the published artefact, not its version name.
// Each rebuilder builds the declared source revision and contributes
// { rank: 1 } only if the result has exactly this digest; a rebuilder whose
// digest differs does not sign. The sum of the rank metric is the count of
// matching rebuilds, and it equals the number of distinct signers because the
// aggregator and the verifier both bound each confirmation to exactly 1. The
// package name, version and digest here are stand-ins. Three of the circle's
// five rebuilders confirm here; the count does not say which two did not, or
// why.
const artefactDigest = canonicalPackageDigestSubject(
  'npm',
  '@example/widget',
  '1.4.2',
  'sha256',
  '5e'.repeat(32),
)
const circle = createTrustCircle([...defaultMembers, ...quietMembers].map(member => member.pub))
const confirmationBounds = { rank: { min: 1, max: 1, integer: true, required: true } }

const contributions = defaultMembers.map(rebuilder =>
  contributeIdentifierAssertion(
    circle,
    artefactDigest,
    rebuildProfileKind,
    { rank: 1 },
    rebuilder.priv,
    memberIndex(circle, rebuilder.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  artefactDigest,
  rebuildProfileKind,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: confirmationBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: artefactDigest,
  subjectTag: 'k',
  subjectTagValue: rebuildProfileKind,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: confirmationBounds,
})
