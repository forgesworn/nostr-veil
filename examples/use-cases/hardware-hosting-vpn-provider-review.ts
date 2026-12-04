import {
  HARDWARE_HOSTING_VPN_PROVIDER_REVIEW_PROFILE,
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

const slug = 'hardware-hosting-vpn-provider-review'

// The subject is the provider, an organisation, by the domain it sells under:
// pass canonicalDomainSubject the bare host, in its xn-- form where it is in
// another script. The domain is made up. The k value and the bound on each
// rank are this profile's, read from the profile. The ring is formed for the
// whole panel of security reviewers, one ring for each class of product, here
// a VPN, not for one provider's customers, so membership shows that a member
// reviews that class for the panel, not which provider they use: a curator the
// panel trusts admits a fresh random key from each reviewer for the round, and
// each reviewer scores only the providers they tested. The member keys here
// are fixed stand-ins. Each reviewer scores against the checklist the panel
// publishes for the class, in coarse steps, because every value is public: 100
// meets it, 50 falls short in places, 0 does not meet it. The proof does not
// say which checklist was used, so the panel names it in the circle manifest,
// and scores each class from a ring of its own, under a publisher key of its
// own: one ring that scored a domain twice would give each reviewer the same
// key image in both. The bound checks only the range, so the collector refuses
// any other value. The aggregator takes the same bound, and refuses a
// contribution without a rank. The provider knows its customers, and a
// reviewer who tested it as a customer is one of them, so a deployment
// publishes only once well more reviewers have tested it than the threshold.
// Three of the ring's eight members score here: a score from every one of them
// would show that each took part, and a collector that saw who sent each score
// would know who gave it.
const provider = canonicalDomainSubject('provider.example')
const namespace = HARDWARE_HOSTING_VPN_PROVIDER_REVIEW_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the provider profile names its k namespace')
const scoreBound = HARDWARE_HOSTING_VPN_PROVIDER_REVIEW_PROFILE.metrics[0].contribution
if (scoreBound === undefined) throw new Error('the provider profile bounds each rank')
const scoreBounds = { rank: scoreBound }
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])

const scores = [50, 100, 50]
const contributions = defaultMembers.map((member, index) =>
  contributeIdentifierAssertion(
    circle,
    provider,
    namespace,
    { rank: scores[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  provider,
  namespace,
  contributions,
  { proofVersion, contributionBounds: scoreBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: provider,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: scoreBounds,
})
