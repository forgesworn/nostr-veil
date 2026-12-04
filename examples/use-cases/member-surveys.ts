import {
  MEMBER_SURVEYS_PROFILE,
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

const slug = 'member-surveys'

// The subject is one question of one survey: survey:<roster id>:<survey
// id>:<question id>. The circle publishes the survey's exact subjects, with
// each question and its five-step scale, before it opens, and members copy
// them. The roster, the survey, and the question are made up: the question asks
// how far the member agrees that their workload is manageable. Each question is
// a subject of its own, so the key image keeps one response per member to each
// question, and a member's responses to two questions are signed apart and
// their key images do not link them. Where a member sends a second response to
// one question, the collector keeps the first, by its key image, and refuses
// the second: a contribution signs no time, so a later arrival can be an
// earlier response sent again. The ring is the roster's members, each
// responding with a fresh random key for this survey only. The member keys here
// are fixed stand-ins. The k value and the bound on each rank are this
// profile's, read from the profile. Each member responds in coarse steps,
// because every value is public: 100, 75, 50, 25, or 0, from strongly agree to
// strongly disagree. The bound checks only the range, so the collector refuses
// any other value. The aggregator takes the same bound, and refuses a
// contribution without a rank, which would void the proof. Whoever keeps the
// roster knows its members, so a deployment publishes a question only once
// well more members have responded to it than the threshold. Three of the
// ring's eight members respond here: a response from every one of them would
// show that each took part, and a collector that saw who sent each response
// would know who gave it.
const question = 'survey:branch.union.example:2026-conditions:workload'
const namespace = MEMBER_SURVEYS_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the survey profile names its k namespace')
const responseBound = MEMBER_SURVEYS_PROFILE.metrics[0].contribution
if (responseBound === undefined) throw new Error('the survey profile bounds each rank')
const responseBounds = { rank: responseBound }
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])

const responses = [75, 50, 100]
const contributions = defaultMembers.map((member, index) =>
  contributeIdentifierAssertion(
    circle,
    question,
    namespace,
    { rank: responses[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  question,
  namespace,
  contributions,
  { proofVersion, contributionBounds: responseBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: question,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: responseBounds,
})
