import {
  NIP85_KINDS,
  aggregateIdentifierContributions,
  canonicalRelaySubject,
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

const slug = 'censorship-outage-sightings'

// The subject is one sighting: unreachable:<UTC date>:<network>:<relay>, with
// the relay from canonicalRelaySubject. The network is an AS number from the
// range kept for documentation, and the relay is made up. The date is signed
// with each sighting, so the signatures cannot be republished as a sighting
// from another day. The k value 30166 is this profile's namespace. Each
// volunteer who could not reach the relay from that network on that day
// contributes { reaction_cnt: 1 }, and the aggregator and the verifier both
// bound each sighting to exactly 1. The ring in the event lists all eight
// member keys, so it shows who is in the circle. It does not show which three
// sighted the relay, because the ring is larger than the count, but a
// collector that saw who sent each sighting would know who signed.
const day = new Date(exampleNow * 1000).toISOString().slice(0, 10)
const sighting = `unreachable:${day}:as64500:${canonicalRelaySubject('wss://relay.example.com')}`
const namespace = '30166'
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])
const sightingBounds = { reaction_cnt: { min: 1, max: 1, integer: true, required: true } }

const contributions = defaultMembers.map(volunteer =>
  contributeIdentifierAssertion(
    circle,
    sighting,
    namespace,
    { reaction_cnt: 1 },
    volunteer.priv,
    memberIndex(circle, volunteer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  sighting,
  namespace,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: sightingBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: sighting,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: sightingBounds,
})
