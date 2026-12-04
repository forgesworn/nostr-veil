import {
  ESTIMATION_ROUNDS_PROFILE,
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

const slug = 'estimation-rounds'

// The subject is one item of work for one round: estimate:<team id>:<item
// id>:r<round>, with the item's id in lower case and the round counted from 1.
// The team publishes each round's exact subjects before it opens, and members
// copy them. The team and the item are made up. A round whose estimates spread
// widely is estimated again under a new subject, so its key images are new.
// The ring holds a fresh random key from each member, used for this session's
// rounds only. The member keys here are fixed stand-ins. The k value and the
// bound on each rank are this profile's, read from the profile. Each member
// estimates in points on the deck the profile fixes, because every value is
// public: 0, 1, 2, 3, 5, 8, 13, 20, 40, or 100. The bound checks only the
// range, so the collector refuses any other value, and shows no estimate
// before the round closes. The aggregator takes the same bound, and refuses a
// contribution without a rank, which would void the proof. The lead and the
// team can know how each member tends to estimate, so a deployment publishes a
// round only once well more members have estimated than the threshold. Three
// of the ring's eight members estimate here: an estimate from every one of them
// would show that each took part, and a collector that saw who sent each
// estimate would know who gave it.
const item = 'estimate:platform.org.example:item-42:r1'
const namespace = ESTIMATION_ROUNDS_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the estimation profile names its k namespace')
const estimateBound = ESTIMATION_ROUNDS_PROFILE.metrics[0].contribution
if (estimateBound === undefined) throw new Error('the estimation profile bounds each rank')
const estimateBounds = { rank: estimateBound }
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])

const estimates = [5, 8, 5]
const contributions = defaultMembers.map((member, index) =>
  contributeIdentifierAssertion(
    circle,
    item,
    namespace,
    { rank: estimates[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  item,
  namespace,
  contributions,
  { proofVersion, contributionBounds: estimateBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: item,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: estimateBounds,
})
