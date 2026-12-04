import {
  NIP85_KINDS,
  TEAM_PULSES_PROFILE,
  aggregateIdentifierContributions,
  contributeIdentifierAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  exampleNow,
  memberIndex,
  nonSignerPubkeys,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'team-pulses'

// The subject is one statement of a team's pulse for one month:
// pulse:<team id>:<statement id>:<YYYY-MM>, with the month in UTC in which the
// pulse opens. The circle publishes each pulse's exact subjects before it
// opens, and members copy them. The team and the statement are made up: the
// statement is "I could raise a safety concern without fear", phrased so that
// agreeing is the better answer. Each statement of a pulse is a subject of its
// own, so a member's answers to two statements are signed apart and their key
// images do not link them, and next month's pulse is a new subject. The k
// value and the bound on each rank are this profile's, read from the profile.
// The ring is the team's members, without its lead, each answering with a
// fresh random key for this pulse only. The member keys here are fixed
// stand-ins. Each member answers in coarse steps, because every value is
// public: 100 agree, 50 neither agree nor disagree, 0 disagree. The bound
// checks only the range, so the collector refuses any other value. The
// aggregator takes the same bound, and refuses a contribution without a rank,
// which would void the proof. The lead knows the team, so a deployment
// publishes only once well more members have answered than the threshold.
// Three of the ring's eight members answer here: an answer from every one of
// them would show that each took part, and a collector that saw who sent each
// answer would know who gave it.
const month = new Date(exampleNow * 1000).toISOString().slice(0, 7)
const statement = `pulse:support.org.example:speak-up:${month}`
const namespace = TEAM_PULSES_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the pulse profile names its k namespace')
const answerBound = TEAM_PULSES_PROFILE.metrics[0].contribution
if (answerBound === undefined) throw new Error('the pulse profile bounds each rank')
const answerBounds = { rank: answerBound }
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])

const answers = [100, 50, 100]
const contributions = defaultMembers.map((member, index) =>
  contributeIdentifierAssertion(
    circle,
    statement,
    namespace,
    { rank: answers[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  statement,
  namespace,
  contributions,
  { proofVersion, contributionBounds: answerBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: statement,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: answerBounds,
})
