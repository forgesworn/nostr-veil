import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'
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

const slug = 'threat-intel-sightings'

// The subject is one file on one day: sighting:<UTC date>:sha256:<digest>,
// with the date as YYYY-MM-DD and the SHA-256 of the file exactly as found, in
// lower-case hex. The file is a stand-in, so the digest here is of a line of
// text, and the keys are stand-ins too. Every member builds the same string,
// and sightings add up only where the strings match. The date is signed with
// each sighting, so the signatures cannot be republished as another day's.
// The k value 1063 is this profile's namespace. Each member organisation that
// found the file in its systems contributes { reaction_cnt: 1 }, and the
// aggregator and the verifier both bound each sighting to exactly 1. The ring
// in the event lists all eight member keys, so it shows who is in the group.
// It does not show which three sighted the file, because the ring is larger
// than the count, but a collector that saw who sent each sighting would know.
const day = new Date(exampleNow * 1000).toISOString().slice(0, 10)
const digest = bytesToHex(sha256(utf8ToBytes('a stand-in for a file a member found')))
const sighting = `sighting:${day}:sha256:${digest}`
const namespace = '1063'
const group = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])
const sightingBounds = { reaction_cnt: { min: 1, max: 1, integer: true, required: true } }

const contributions = defaultMembers.map(member =>
  contributeIdentifierAssertion(
    group,
    sighting,
    namespace,
    { reaction_cnt: 1 },
    member.priv,
    memberIndex(group, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  group,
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
  circleId: group.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: sightingBounds,
})
