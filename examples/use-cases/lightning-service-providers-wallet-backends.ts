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

const slug = 'lightning-service-providers-wallet-backends'
// The kind a NIP-47 wallet service publishes to describe itself, used here as
// the profile's k namespace.
const lightningProfileKind = '13194'
// A hosted wallet back end, by host. An LSP on the same domain would be a
// separate subject, such as service:lsp:wallet.example.com.
const providerId = canonicalServiceSubject('nwc', 'wallet.example.com')
const circle = createTrustCircle(defaultMembers.map(member => member.pub))

const contributions = defaultMembers.map((customer, index) =>
  contributeIdentifierAssertion(
    circle,
    providerId,
    lightningProfileKind,
    { rank: 66 + index * 6 },
    customer.priv,
    memberIndex(circle, customer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  providerId,
  lightningProfileKind,
  contributions,
  { proofVersion },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: providerId,
  subjectTag: 'k',
  subjectTagValue: lightningProfileKind,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
})
