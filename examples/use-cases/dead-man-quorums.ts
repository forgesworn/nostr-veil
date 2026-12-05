import {
  DEAD_MAN_QUORUMS_PROFILE,
  NIP85_KINDS,
  aggregateIdentifierContributions,
  contributeIdentifierAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  exampleKeys,
  memberIndex,
  proofVersion,
  verifyUseCaseAssertion,
} from './_shared.js'

const slug = 'dead-man-quorums'

// The subject is one arrangement's check-ins for one week:
// deadman:<arrangement id>:<YYYY-Www>:<opening value>, with the ISO week in
// UTC. The opening value is 32 lower-case hex characters the curator draws at
// random and publishes only once the week opens, so nobody can sign a week's
// subject before the curator releases it, and trustees copy the whole subject
// from that announcement. The arrangement, its id, and the opening value here
// are stand-ins, and the week is the one that holds the example's date. The k
// value and the bound on each check-in are this profile's, read from the
// profile.
// The ring is this week's ring of the arrangement's six trustees, each with a
// fresh random key for this week only, enrolled before the run of weeks
// opened. A trustee who can still be reached signs by hand and contributes
// { rank: 1 }; one who does not check in is not counted. Four of the six
// check in here. The arrangement needs three trustees to act, so a deployment
// sets the threshold one higher, at four, and this week's count meets it: two
// trustees can be away without tripping it, and a third trips it while three
// can still act. A collector that saw who sent each check-in would know which
// trustees checked in. Check-ins close at the end of Tuesday, so the count is
// published on the Wednesday, the date it carries here.
const publishedAt = Date.UTC(2026, 4, 6, 9) / 1000
const subject = 'deadman:archive.trust.example:2026-W19:2076469fd80817e0abf7f0c7b3736caf'
const namespace = DEAD_MAN_QUORUMS_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the dead-man profile names its k namespace')
const checkInBound = DEAD_MAN_QUORUMS_PROFILE.metrics[0].contribution
if (checkInBound === undefined) throw new Error('the dead-man profile bounds each check-in')
const checkInBounds = { rank: checkInBound }
const trustees = exampleKeys(['d7', 'd8', 'd9', 'da', 'db', 'dc'])
const circle = createTrustCircle(trustees.map(trustee => trustee.pub))
const checkingIn = [trustees[0], trustees[1], trustees[3], trustees[5]]

const contributions = checkingIn.map(trustee =>
  contributeIdentifierAssertion(
    circle,
    subject,
    namespace,
    { rank: 1 },
    trustee.priv,
    memberIndex(circle, trustee.pub),
    { proofVersion },
  ),
)

export const assertion = {
  ...aggregateIdentifierContributions(
    circle,
    subject,
    namespace,
    contributions,
    { proofVersion, aggregate: 'sum', contributionBounds: checkInBounds },
  ),
  created_at: publishedAt,
}

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 4,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: checkInBounds,
})
