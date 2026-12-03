import {
  EMPLOYER_STAFF_REVIEW_PROFILE,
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

const slug = 'employer-staff-review'

// The subject is the employer, an organisation, by the domain it trades under.
// canonicalDomainSubject lower-cases the host and drops a trailing dot, but it
// keeps a www. prefix, keeps a path given without a scheme, and keeps a host in
// another script as written, so pass it the bare host the employer uses for its
// website and staff email, in its xn-- form where it is in another script. The
// domain is made up. The k value and the bound on each rank are this profile's,
// read from the profile. The ring is formed for this employer's staff: a
// curator the staff trust, not the employer, checks each member's employment
// and admits a fresh random key used in this ring only. The member keys here
// are fixed stand-ins. Each member scores in coarse steps, because every value
// is public: 100 would recommend working there, 50 would with reservations, 0
// would not. The bound checks only the range, so the collector refuses any
// other value. The aggregator takes the same bound, and refuses a contribution
// without a rank, which would void the proof. The employer knows its staff and
// how it treated each of them, so a deployment publishes only once the ring is
// well above the threshold. Three of the ring's eight members score here: a
// score from every one of them would show that each took part, and a collector
// that saw who sent each score would know who gave it.
const employer = canonicalDomainSubject('employer.example')
const namespace = EMPLOYER_STAFF_REVIEW_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the employer profile names its k namespace')
const scoreBound = EMPLOYER_STAFF_REVIEW_PROFILE.metrics[0].contribution
if (scoreBound === undefined) throw new Error('the employer profile bounds each rank')
const scoreBounds = { rank: scoreBound }
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])

const scores = [100, 50, 50]
const contributions = defaultMembers.map((member, index) =>
  contributeIdentifierAssertion(
    circle,
    employer,
    namespace,
    { rank: scores[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  employer,
  namespace,
  contributions,
  { proofVersion, contributionBounds: scoreBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: employer,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: scoreBounds,
})
