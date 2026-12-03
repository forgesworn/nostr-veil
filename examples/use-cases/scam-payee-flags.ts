import {
  NIP85_KINDS,
  aggregateIdentifierContributions,
  canonicalLnurlpSubject,
  contributeIdentifierAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  memberIndex,
  nonSignerPubkeys,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'scam-payee-flags'

// The subject is a Lightning address, made up here, that members saw used to
// take money in a scam. canonicalLnurlpSubject writes the domain in lower case
// without a trailing dot, in its xn-- form where it is in another script, but
// keeps the name before the @ as given, so the members agree to write the name
// in lower case, and every member who flags the address signs the same string.
// The k value 9734 is this profile's namespace: a provider trust score of the
// same address uses 0, and proof v2 binds k, so neither verifies as the other.
// The ring holds eight members and three of them flag the address: a count
// equal to the size of the ring would show that every member flagged it, and a
// collector that saw who sent each flag would know who signed. Each member who
// saw the address used in a scam contributes { reaction_cnt: 1 }. The collector
// holds the flags until enough distinct members have raised one, and the
// aggregator and the verifier both bound each flag to exactly 1.
const payee = canonicalLnurlpSubject('refunds@payouts.example')
const namespace = '9734'
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])
const flagBounds = { reaction_cnt: { min: 1, max: 1, integer: true, required: true } }

const contributions = defaultMembers.map(member =>
  contributeIdentifierAssertion(
    circle,
    payee,
    namespace,
    { reaction_cnt: 1 },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  payee,
  namespace,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: flagBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: payee,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: flagBounds,
})
