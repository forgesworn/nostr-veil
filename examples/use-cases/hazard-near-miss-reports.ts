import {
  NIP85_KINDS,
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

const slug = 'hazard-near-miss-reports'

// The subject names an entry on the site's hazard register and a month:
// hazard:<site host>:<register entry>:<YYYY-MM>, with the month in UTC. The
// site and the entry are made up. Each member of staff builds the same string
// for the entry they report, and the month gives each month its own key
// images, so a report from one month cannot count in the next. The k value
// 1984 is this profile's namespace. The staff ring holds eight members and
// three of them report: reports from every member of the ring would show that
// every member reported, and a collector that saw who sent each report would
// know who signed. Each report carries a potential severity on the rank scale,
// where lower is worse: 75 minor, 50 needs treatment, 25 serious, 0 a death or
// a life-changing injury. The bounds keep every report at 75 or below, so
// nobody counts towards the threshold without reporting a hazard, and the
// median means one extreme report does not decide the result.
const month = new Date(exampleNow * 1000).toISOString().slice(0, 7)
const entry = `hazard:plant.example.com:loading-bay-2:${month}`
const namespace = '1984'
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])
const reportBounds = { rank: { min: 0, max: 75, integer: true, required: true } }
const severities = [50, 25, 25]

const contributions = defaultMembers.map((member, index) =>
  contributeIdentifierAssertion(
    circle,
    entry,
    namespace,
    { rank: severities[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  entry,
  namespace,
  contributions,
  { proofVersion, contributionBounds: reportBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: entry,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: reportBounds,
})
