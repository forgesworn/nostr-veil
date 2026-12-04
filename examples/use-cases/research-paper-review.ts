import {
  NIP85_KINDS,
  RESEARCH_PAPER_REVIEW_PROFILE,
  aggregateIdentifierContributions,
  canonicalDoiSubject,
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

const slug = 'research-paper-review'

// The subject is one version of a paper, by a DOI that names that version
// alone, written as NIP-73 writes a DOI: doi: and the DOI name in lower case.
// The DOI here sits under 10.88888, a prefix Crossref uses only for testing,
// and is not registered, so the example scores no real paper. It is given in
// upper case, as some records print a DOI: canonicalDoiSubject writes the
// letters A to Z in lower case, the only letters the DOI Handbook makes
// case-insensitive, keeps every other character as written, and refuses a URL
// or a percent-encoded name. The k value is the NIP-73 type doi, read from the
// profile with the bound on each rank. The ring is formed for the society's
// members who declare no conflict with the papers in the round, leaving the
// authors out, so membership shows that a member belongs to the society: a
// curator the society trusts admits a fresh random key from each of them for
// the round, and each member scores only versions they have read. The member
// keys here are fixed stand-ins. Each member scores under the criteria the
// circle publishes, in coarse steps, because every value is public: 100 the
// version supports its conclusions, 50 supports them in part, 0 does not
// support them. The bound checks only the range, so the collector refuses any
// other value. The aggregator takes the same bound, and refuses a contribution
// without a rank. Three of the ring's eight members score here: a score from
// every one of them would show that each took part, and a collector that saw
// who sent each score would know who gave it.
const version = canonicalDoiSubject('10.88888/VEIL-EXAMPLE-4K7Q2')
const namespace = RESEARCH_PAPER_REVIEW_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the paper profile names its k type')
const scoreBound = RESEARCH_PAPER_REVIEW_PROFILE.metrics[0].contribution
if (scoreBound === undefined) throw new Error('the paper profile bounds each rank')
const scoreBounds = { rank: scoreBound }
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])

const scores = [100, 50, 100]
const contributions = defaultMembers.map((member, index) =>
  contributeIdentifierAssertion(
    circle,
    version,
    namespace,
    { rank: scores[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  version,
  namespace,
  contributions,
  { proofVersion, contributionBounds: scoreBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: version,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: scoreBounds,
})
