import {
  CONFIDENCE_RENEWALS_PROFILE,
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

const slug = 'confidence-renewals'

// The subject is one body's renewal of one mandate for one quarter:
// confidence:<body id>:<mandate id>:<YYYY-Qn>:<opening value>, with the UTC
// quarter, and the mandate named by its office, never by a person. The
// opening value is 32 lower-case hex characters the curator draws at random
// and publishes only once the quarter opens, so nobody can sign a quarter's
// subject before the curator releases it, and members copy the whole subject
// from that announcement. The body, its ids, and the opening value here are
// stand-ins. The k value and the bound on each renewal are this profile's,
// read from the profile.
// The ring is this quarter's ring of the board's seven members other than the
// chair, each with a fresh random key for this quarter only, enrolled before
// the run of quarters opened. A member who renews their confidence in the
// chair contributes { rank: 1 }; one who withdraws it, abstains, or is away
// does not sign, so the count cannot tell them apart. Five of the seven renew
// here. The body's rule is a majority of the seven, so a deployment sets the
// threshold to four, and confidence holds this quarter. The board is small, so
// the shortfall of two is visible to every member, and to the chair. Renewals
// close at the end of the quarter's fourteenth day, so the count is published
// on its fifteenth, the date it carries here.
const publishedAt = Date.UTC(2026, 3, 15, 9) / 1000
const subject = 'confidence:board.coop.example:chair:2026-Q2:4e0d0b0db223b78ffb1eb1471125ad63'
const namespace = CONFIDENCE_RENEWALS_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the renewal profile names its k namespace')
const renewalBound = CONFIDENCE_RENEWALS_PROFILE.metrics[0].contribution
if (renewalBound === undefined) throw new Error('the renewal profile bounds each renewal')
const renewalBounds = { rank: renewalBound }
const board = exampleKeys(['f7', 'f8', 'f9', 'fa', 'fb', 'fc', 'fd'])
const circle = createTrustCircle(board.map(member => member.pub))
const renewing = [board[0], board[1], board[3], board[4], board[6]]

const contributions = renewing.map(member =>
  contributeIdentifierAssertion(
    circle,
    subject,
    namespace,
    { rank: 1 },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = {
  ...aggregateIdentifierContributions(
    circle,
    subject,
    namespace,
    contributions,
    { proofVersion, aggregate: 'sum', contributionBounds: renewalBounds },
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
  contributionBounds: renewalBounds,
})
