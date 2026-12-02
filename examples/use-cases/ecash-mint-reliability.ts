import {
  NIP85_KINDS,
  aggregateIdentifierContributions,
  canonicalServiceSubject,
  contributeIdentifierAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  memberIndex,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'ecash-mint-reliability'
// NIP-87's kind for a Cashu mint announcement, used here as the profile's k namespace.
const mintProfileKind = '38172'
const mintId = canonicalServiceSubject('cashu-mint', 'https://mint.example.com')
// Use one circle that scores many mints: the ring is public, so a circle of
// one mint's users would publish who they are.
const circle = createTrustCircle(defaultMembers.map(member => member.pub))

const contributions = defaultMembers.map((reviewer, index) =>
  contributeIdentifierAssertion(
    circle,
    mintId,
    mintProfileKind,
    { rank: 71 + index * 4 },
    reviewer.priv,
    memberIndex(circle, reviewer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  mintId,
  mintProfileKind,
  contributions,
  { proofVersion },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: mintId,
  subjectTag: 'k',
  subjectTagValue: mintProfileKind,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
})
