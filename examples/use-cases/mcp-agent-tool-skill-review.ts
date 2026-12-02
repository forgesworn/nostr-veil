import {
  NIP85_KINDS,
  aggregateIdentifierContributions,
  canonicalNpmPackageSubject,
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

const slug = 'mcp-agent-tool-skill-review'
// A nostr-veil profile namespace with no meaning outside this profile. The
// built-in release profile uses 0, and proof v2 binds k, so a release review
// of this package does not verify as a tool review.
const toolProfileKind = '40000'
// An MCP server installed from npm, scored at an exact version.
const toolId = canonicalNpmPackageSubject('@example/mcp-server-files', '1.4.2')
const circle = createTrustCircle(defaultMembers.map(member => member.pub))

const contributions = defaultMembers.map((reviewer, index) =>
  contributeIdentifierAssertion(
    circle,
    toolId,
    toolProfileKind,
    { rank: 74 + index * 5 },
    reviewer.priv,
    memberIndex(circle, reviewer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  toolId,
  toolProfileKind,
  contributions,
  { proofVersion },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: toolId,
  subjectTag: 'k',
  subjectTagValue: toolProfileKind,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
})
