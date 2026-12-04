import {
  EXCHANGE_CUSTODIAN_REVIEW_PROFILE,
  NIP85_KINDS,
  aggregateIdentifierContributions,
  canonicalDomainSubject,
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

const slug = 'exchange-custodian-review'

// The subject is the platform, an organisation, by the domain it trades under:
// pass canonicalDomainSubject the bare host it uses for its website and
// customer accounts, in its xn-- form where it is in another script. The
// domain is made up. The k value and the bound on each rank are this
// profile's, read from the profile. The ring is formed for the whole traders'
// guild, not for one platform's customers, so membership shows that a member
// belongs to the guild, not where they trade: a curator the guild trusts
// admits a fresh random key from each member for the round, and each member
// scores only the platforms they dealt with. The member keys here are fixed
// stand-ins. Each member scores in coarse steps, because every value is
// public: 100 the platform kept to what it told them about their funds and
// trades, 50 kept to it late or only after a complaint, 0 did not keep to it.
// The bound checks only the range, so the collector refuses any other value.
// The aggregator takes the same bound, and refuses a contribution without a
// rank, which would void the proof. The platform knows its customers, so a
// deployment publishes only once well more members have dealt with it than the
// threshold. Three of the ring's eight members score here: a score from every
// one of them would show that each took part, and a collector that saw who
// sent each score would know who gave it.
const platform = canonicalDomainSubject('exchange.example')
const namespace = EXCHANGE_CUSTODIAN_REVIEW_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the exchange profile names its k namespace')
const scoreBound = EXCHANGE_CUSTODIAN_REVIEW_PROFILE.metrics[0].contribution
if (scoreBound === undefined) throw new Error('the exchange profile bounds each rank')
const scoreBounds = { rank: scoreBound }
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])

const scores = [100, 100, 50]
const contributions = defaultMembers.map((member, index) =>
  contributeIdentifierAssertion(
    circle,
    platform,
    namespace,
    { rank: scores[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  platform,
  namespace,
  contributions,
  { proofVersion, contributionBounds: scoreBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: platform,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: scoreBounds,
})
