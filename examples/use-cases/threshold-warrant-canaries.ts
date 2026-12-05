import {
  NIP85_KINDS,
  THRESHOLD_WARRANT_CANARIES_PROFILE,
  aggregateIdentifierContributions,
  contributeIdentifierAssertion,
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

const slug = 'threshold-warrant-canaries'

// The subject is one organisation's canary for one month:
// canary:<organisation id>:<YYYY-MM>:<opening value>, with the UTC month in
// which members attest. The opening value is 32 lower-case hex characters the
// curator draws at random and publishes only once the month opens, so nobody
// can sign a month's subject before the curator releases it, and members copy
// the whole subject from that announcement. The organisation, its id, and the
// opening value here are stand-ins. The k value and the bound on each
// attestation are this profile's, read from the profile.
// The ring is this month's ring of the staff who would know of an order of the
// kind the canary names, each with a fresh random key for this month only,
// enrolled before the run of months opened. A member who knows of no such
// order contributes { rank: 1 }; one who knows of one, or is away, does not
// sign. Each attestation is exactly 1, so the count equals the number of
// distinct signers. Three of the ring's five attest here, which meets the
// profile's threshold of three. A deployment that sets the threshold to the
// size of the ring, as the page recommends, reads this month's canary as
// tripped: two members did not attest. A collector that saw who sent each
// attestation would know which two.
const month = new Date(exampleNow * 1000).toISOString().slice(0, 7)
const openingValue = '8d2ae5ece044ee5143cfe502f37bf6e1'
const subject = `canary:mailhost.example:${month}:${openingValue}`
const namespace = THRESHOLD_WARRANT_CANARIES_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the canary profile names its k namespace')
const attestationBound = THRESHOLD_WARRANT_CANARIES_PROFILE.metrics[0].contribution
if (attestationBound === undefined) throw new Error('the canary profile bounds each attestation')
const attestationBounds = { rank: attestationBound }
const staff = exampleKeys(['c6', 'c7', 'c8', 'c9', 'ca'])
const circle = createTrustCircle(staff.map(member => member.pub))
const attesting = [staff[0], staff[2], staff[3]]

const contributions = attesting.map(member =>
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

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  subject,
  namespace,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: attestationBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: attestationBounds,
})
