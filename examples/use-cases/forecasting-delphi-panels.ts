import {
  FORECASTING_DELPHI_PANELS_PROFILE,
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

const slug = 'forecasting-delphi-panels'

// The subject is one question for one round: forecast:<panel id>:<question
// id>:r<round>, with the round counted from 1. The panel publishes each
// question with its resolution criteria and date before the first round, and
// each round's exact subjects before it opens, and experts copy them. The panel
// and the question are made up. This is the second round: the first had a
// subject and a ring of its own, and the experts saw its values and median, as
// its assertion carried them, before they gave these. Each round's ring holds a
// fresh random key from each expert, used in that ring only, so the key images
// of an expert's two rounds do not link them. The member keys here are fixed
// stand-ins. The k value and the bound on each rank are this profile's, read
// from the profile. Each expert gives the probability, in per cent, that the
// question resolves yes, in steps of 10, because every value is public. The
// bound checks only the range, so the collector refuses any other value. The
// aggregator takes the same bound, and refuses a contribution without a rank,
// which would void the proof. The convenor and the panel can know how each
// expert sees the question, so a deployment publishes a round only once well
// more experts have answered than the threshold. Three of the ring's eight
// experts answer here: a value from every one of them would show that each took
// part, and a collector that saw who sent each value would know who gave it.
const question = 'forecast:panel.example:q-0042:r2'
const namespace = FORECASTING_DELPHI_PANELS_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the forecasting profile names its k namespace')
const probabilityBound = FORECASTING_DELPHI_PANELS_PROFILE.metrics[0].contribution
if (probabilityBound === undefined) throw new Error('the forecasting profile bounds each rank')
const probabilityBounds = { rank: probabilityBound }
const circle = createTrustCircle([...defaultMembers.map(expert => expert.pub), ...nonSignerPubkeys])

const probabilities = [30, 40, 30]
const contributions = defaultMembers.map((expert, index) =>
  contributeIdentifierAssertion(
    circle,
    question,
    namespace,
    { rank: probabilities[index] },
    expert.priv,
    memberIndex(circle, expert.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  question,
  namespace,
  contributions,
  { proofVersion, contributionBounds: probabilityBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: question,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: probabilityBounds,
})
