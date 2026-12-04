import {
  NIP85_KINDS,
  VENUE_SAFETY_ACCESS_REVIEW_PROFILE,
  aggregateIdentifierContributions,
  canonicalGeoSubject,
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

const slug = 'venue-safety-access-review'

// The subject is one venue's cell: the NIP-73 geohash, at precision 8, of the
// cell that holds the venue's main public entrance, taken from the list of
// venues the group publishes before anyone scores. A precision 8 cell is about
// 38 m east to west by 19 m north to south at the equator, and narrower east
// to west away from it. The cell here, 1r23bn78, is open sea in the South
// Pacific, far from any land, with its centre at 48.87671 S, 123.39346 W, where
// there is no venue and nobody lives, so the example scores no real place.
// canonicalGeoSubject writes a geohash in lower case, as NIP-73 requires, and
// refuses anything that is not one. The k value is the NIP-73 type geo, read
// from the profile with the bound on each rank. The ring is formed for the
// whole local group, one ring for each checklist, here step-free access, so
// membership shows that a member belongs to the group, and a score shows that
// its members know the place: a curator the group trusts admits a fresh random
// key from each member for the round, and each member scores only venues they
// have visited. The member keys here are fixed stand-ins. Each member scores
// against the checklist in coarse steps, because every value is public: 100
// meets it, 50 meets it in part, 0 does not meet it. The bound checks only the
// range, so the collector refuses any other value. The aggregator takes the
// same bound, and refuses a contribution without a rank. Three of the ring's
// eight members score here: a score from every one of them would show that
// each took part, and a collector that saw who sent each score would know who
// gave it.
const venue = canonicalGeoSubject('1r23bn78')
const namespace = VENUE_SAFETY_ACCESS_REVIEW_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the venue profile names its k type')
const scoreBound = VENUE_SAFETY_ACCESS_REVIEW_PROFILE.metrics[0].contribution
if (scoreBound === undefined) throw new Error('the venue profile bounds each rank')
const scoreBounds = { rank: scoreBound }
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])

const scores = [50, 50, 0]
const contributions = defaultMembers.map((member, index) =>
  contributeIdentifierAssertion(
    circle,
    venue,
    namespace,
    { rank: scores[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  venue,
  namespace,
  contributions,
  { proofVersion, contributionBounds: scoreBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: venue,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: scoreBounds,
})
