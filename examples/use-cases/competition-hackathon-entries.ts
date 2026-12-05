import {
  COMPETITION_HACKATHON_ENTRIES_PROFILE,
  NIP85_KINDS,
  aggregateEventContributions,
  canonicalEventSubject,
  computeEventId,
  contributeEventAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  exampleKeys,
  exampleNow,
  memberIndex,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'competition-hackathon-entries'

// The subject is the id of the event the organiser publishes for one entry
// when a round's judging opens. It names the entry's own event, which the
// entrant can check, and holds a value drawn at random, so nobody can know
// its id, and so sign a score for it, before the organiser releases it. A
// later round has a new event. No NIP defines such an event, so its kind and
// tags here are the organiser's own choice. The organiser, the entry, and the
// value are stand-ins, and the organiser is not a judge. Each judge scores the
// entry under the criteria the contest publishes, in coarse steps because
// every score is public: 100 outstanding, 75 strong, 50 sound, 25 weak, 0
// does not meet the criteria. The bound checks only the range, so the
// collector refuses any other value, and the aggregator takes the same bound,
// which refuses a contribution without a rank. The panel enrolled fresh
// random keys for this round, and the profile pins the median, which half the
// judges must agree to move. Five of the round's seven judges score here: a
// score from every one of them would show that each took part, and a
// collector that saw who sent each score would know who gave it.
const organiser = exampleKeys(['39'])[0]
export const roundEvent = {
  pubkey: organiser.pub,
  created_at: exampleNow - 3600,
  kind: 1,
  tags: [
    ['e', 'a3'.repeat(32)],
    ['opening', '5e0b6c1a9d42f8e7b3c5a1d0e9f87c26'],
  ],
  content: '(the entry, as the judges see it)',
}
const entry = canonicalEventSubject(computeEventId(roundEvent))
const scoreBound = COMPETITION_HACKATHON_ENTRIES_PROFILE.metrics[0].contribution
if (scoreBound === undefined) throw new Error('the competition profile bounds each rank')
const scoreBounds = { rank: scoreBound }
const judges = exampleKeys(['31', '32', '34', '35', '36', '37', '38'])
const panel = createTrustCircle(judges.map(judge => judge.pub))
const scoring = [judges[0], judges[1], judges[3], judges[4], judges[6]]

const scores = [75, 100, 75, 50, 75]
const contributions = scoring.map((judge, index) =>
  contributeEventAssertion(
    panel,
    entry,
    { rank: scores[index] },
    judge.priv,
    memberIndex(panel, judge.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateEventContributions(
  panel,
  entry,
  contributions,
  { proofVersion, contributionBounds: scoreBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: entry,
  subjectTag: 'e',
  circleId: panel.circleId,
  minDistinctSigners: 5,
  freshAfter: assertion.created_at - 300,
  contributionBounds: scoreBounds,
})
