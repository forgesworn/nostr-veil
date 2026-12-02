import {
  NIP85_KINDS,
  aggregateAddressableContributions,
  canonicalAddressSubject,
  contributeAddressableAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  memberIndex,
  proofVersion,
  quietMembers,
  subjectPubkey,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'wiki-entry-fork-review'

// The subject is one author's NIP-54 wiki entry (kind 30818), by its address:
// the kind, the author's pubkey, and the d tag. NIP-54 asks authors to write
// the d tag in lower case with hyphens for spaces, and canonicalAddressSubject
// only trims it, so copy the d tag from the entry's event: 'Bitcoin' would name
// another address. Another author's entry under the same d tag is a competing
// fork, a subject of its own that the circle scores separately. The author can
// rewrite the entry under the same address, so a deployment records the event
// id of the revision the circle reviewed and treats any other revision as
// unreviewed. The author's key is a stand-in, and the author is not in the
// circle. Three of the circle's five experts score here: the ring lists all
// five, so a score from every one of them would show that each took part, and
// a collector that saw who sent each score would know who gave it.
const entryAddress = canonicalAddressSubject(30818, subjectPubkey, 'bitcoin')
const circle = createTrustCircle([...defaultMembers, ...quietMembers].map(member => member.pub))

const scores = [88, 72, 91]
const contributions = defaultMembers.map((expert, index) =>
  contributeAddressableAssertion(
    circle,
    entryAddress,
    { rank: scores[index] },
    expert.priv,
    memberIndex(circle, expert.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateAddressableContributions(
  circle,
  entryAddress,
  contributions,
  { proofVersion },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.ADDRESSABLE,
  subject: entryAddress,
  subjectTag: 'a',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
})
