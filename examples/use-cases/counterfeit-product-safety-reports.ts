import {
  NIP85_KINDS,
  aggregateIdentifierContributions,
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

const slug = 'counterfeit-product-safety-reports'

// The subject is a product batch as a GS1 Digital Link URI on id.gs1.org: the
// GTIN as 14 digits after /01/, then the batch exactly as printed after /10/.
// The GTIN and the batch here are examples, not a real product. The subject is
// a plain URL, so the k value is the NIP-73 type web. The ring holds eight
// members and three of them report the batch: a count equal to the size of the
// ring would show that every member reported it, and a collector that saw who
// sent each report would know who signed. Each professional who suspects the
// batch is counterfeit or unsafe contributes { reaction_cnt: 1 }. The collector
// holds the reports until enough distinct members have made one, and the
// aggregator and the verifier both bound each report to exactly 1.
const batch = 'https://id.gs1.org/01/09506000134352/10/ABC123'
const namespace = 'web'
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])
const reportBounds = { reaction_cnt: { min: 1, max: 1, integer: true, required: true } }

const contributions = defaultMembers.map(member =>
  contributeIdentifierAssertion(
    circle,
    batch,
    namespace,
    { reaction_cnt: 1 },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  batch,
  namespace,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: reportBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: batch,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: reportBounds,
})
