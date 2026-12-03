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
  proofVersion,
  quietMembers,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'relay-probe-committees'

// The subject is one relay for one hour: probe:<UTC hour>:<relay>, with the
// hour as YYYY-MM-DDTHH and the relay from canonicalRelaySubject. The relay is
// made up, and the hour is the one that ended before the assertion is
// published. The hour is signed with each reading, so the readings cannot be
// republished as another hour's. The k value 10166 is this profile's
// namespace. Each probe gives the share of its checks in the hour that the
// relay answered, in coarse steps: 100 every check, 75 at least three in four,
// 50 at least half, 25 at least one, 0 none. The committee's ring holds five
// probe keys and three of them give a reading here: readings from every key
// would show that each took part, and a collector that saw who sent each
// reading would know who gave it. Under the median, one extreme reading does
// not decide the result.
const hour = new Date((exampleNow - 3600) * 1000).toISOString().slice(0, 13)
const relayHour = `probe:${hour}:${canonicalRelaySubject('wss://relay.example.com')}`
const namespace = '10166'
const committee = createTrustCircle([...defaultMembers, ...quietMembers].map(probe => probe.pub))
const readings = [100, 75, 100]

const contributions = defaultMembers.map((probe, index) =>
  contributeIdentifierAssertion(
    committee,
    relayHour,
    namespace,
    { rank: readings[index] },
    probe.priv,
    memberIndex(committee, probe.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  committee,
  relayHour,
  namespace,
  contributions,
  { proofVersion },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: relayHour,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: committee.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
})
