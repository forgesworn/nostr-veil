import {
  NIP85_KINDS,
  aggregateEventContributions,
  canonicalEventSubject,
  computeEventId,
  contributeEventAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  exampleNow,
  memberIndex,
  outsideSubjectPubkey,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'model-dataset-firmware-review'

// The reviewed file is described by a NIP-94 file metadata event (kind 1063)
// whose x tag is the SHA-256 of the file. The subject is that event's id,
// which commits to the digest. Before acting, a verifier fetches the event,
// checks its id and its publisher's signature, and compares the SHA-256 of the
// file it holds with the x tag. This example only computes the id, and the
// publisher's key, the URL and the digest are stand-ins.
const fileMetadataEvent = {
  pubkey: outsideSubjectPubkey,
  created_at: exampleNow,
  kind: 1063,
  tags: [
    ['url', 'https://files.example.com/widget-firmware-2.1.0.bin'],
    ['m', 'application/octet-stream'],
    ['x', '9a'.repeat(32)],
    ['size', '1048576'],
  ],
  content: 'Widget firmware 2.1.0',
}
const fileEventId = canonicalEventSubject(computeEventId(fileMetadataEvent))
const circle = createTrustCircle(defaultMembers.map(member => member.pub))

const contributions = defaultMembers.map((reviewer, index) =>
  contributeEventAssertion(
    circle,
    fileEventId,
    { rank: 78 + index * 4 },
    reviewer.priv,
    memberIndex(circle, reviewer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateEventContributions(
  circle,
  fileEventId,
  contributions,
  { proofVersion },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: fileEventId,
  subjectTag: 'e',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
})
