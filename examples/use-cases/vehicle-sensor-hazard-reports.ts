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

const slug = 'vehicle-sensor-hazard-reports'

// The subject is one category of hazard in one geohash cell for one hour:
// road:<cell>:<category>:<UTC hour>, with the cell the geohash of the hazard's
// position at precision 7 in lower case, and the hour as YYYY-MM-DDTHH. The
// cell, the category and the keys are stand-ins. Every reporter builds the
// same string, and reports add up only where the strings match. The hour gives
// each hour its own key images, so a report from one hour cannot count in the
// next. The k value 40003 is this profile's namespace. Each enrolled vehicle
// or sensor that detects the hazard contributes { reaction_cnt: 1 }, and the
// aggregator and the verifier both bound each report to exactly 1. The ring in
// the event lists all eight enrolled keys, so it shows who could have been
// there. It does not show which three reported, because the ring is larger
// than the count, but a collector that saw who sent each report would know
// who was in the cell.
const hour = new Date(exampleNow * 1000).toISOString().slice(0, 13)
const cell = 'gcpvj0e'
const report = `road:${cell}:ice:${hour}`
const namespace = '40003'
const circle = createTrustCircle([...defaultMembers.map(vehicle => vehicle.pub), ...nonSignerPubkeys])
const reportBounds = { reaction_cnt: { min: 1, max: 1, integer: true, required: true } }

const contributions = defaultMembers.map(vehicle =>
  contributeIdentifierAssertion(
    circle,
    report,
    namespace,
    { reaction_cnt: 1 },
    vehicle.priv,
    memberIndex(circle, vehicle.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  report,
  namespace,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: reportBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: report,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: reportBounds,
})
