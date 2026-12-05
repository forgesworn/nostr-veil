import {
  CIRCLE_LIVENESS_PROFILE,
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

const slug = 'circle-liveness'

// The subject is one roster's check-ins for one month:
// liveness:<roster id>:<YYYY-MM>:<opening value>, with the UTC month in which
// members check in. The opening value is 32 lower-case hex characters the
// curator draws at random and publishes only once the month opens, so nobody
// can sign a month's subject before the curator releases it, and members copy
// the whole subject from that announcement. The roster, its id, and the
// opening value here are stand-ins. Members check in at any time in the month,
// and this is April's count, published once, on the first of May, the date it
// carries here. The k value and the bound on each check-in are this profile's,
// read from the profile.
// The ring is formed for liveness only: April's ring of the roster's eight
// members, each with a fresh random key for April only, enrolled before the
// run of months opened, so a member who has gone quiet is still in it. A
// member who checks in contributes { rank: 1 }; one who is away, has lost
// their key, or has left does not sign. Five of the eight checked in during
// April here: a check-in from every one of them would show that each was
// active, and a collector that saw who sent each check-in would know who was.
const publishedAt = Date.UTC(2026, 4, 1, 9) / 1000
const subject = 'liveness:members.club.example:2026-04:760ae5f3707b961703391040d043833b'
const namespace = CIRCLE_LIVENESS_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the liveness profile names its k namespace')
const checkInBound = CIRCLE_LIVENESS_PROFILE.metrics[0].contribution
if (checkInBound === undefined) throw new Error('the liveness profile bounds each check-in')
const checkInBounds = { rank: checkInBound }
const roster = exampleKeys(['e8', 'e9', 'ea', 'eb', 'ec', 'ed', 'ee', 'ef'])
const circle = createTrustCircle(roster.map(member => member.pub))
const active = [roster[0], roster[2], roster[3], roster[5], roster[6]]

const contributions = active.map(member =>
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
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: checkInBounds,
})
