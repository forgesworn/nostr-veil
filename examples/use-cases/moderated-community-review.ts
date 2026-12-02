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

const slug = 'moderated-community-review'

// The subject is a NIP-72 community definition (kind 34550), by its address:
// the kind, the owner's pubkey, and the d tag, copied as the definition carries
// it. The definition lists the community's moderators, and its owner can
// change them under the same address, so a deployment records the event id of
// the revision the circle reviewed and treats any other revision as
// unreviewed. The owner's key and the d tag are stand-ins, and the owner is
// not in the circle. In a deployment, members enrol keys used only for this
// circle, so the ring does not show their main keys. Three of the circle's
// five members score here: the ring lists all five, so a score from every one
// of them would show that each took part, and a collector that saw who sent
// each score would know who gave it.
const communityAddress = canonicalAddressSubject(34550, subjectPubkey, 'allotment-growers')
const circle = createTrustCircle([...defaultMembers, ...quietMembers].map(member => member.pub))

const scores = [70, 60, 80]
const contributions = defaultMembers.map((member, index) =>
  contributeAddressableAssertion(
    circle,
    communityAddress,
    { rank: scores[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateAddressableContributions(
  circle,
  communityAddress,
  contributions,
  { proofVersion },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.ADDRESSABLE,
  subject: communityAddress,
  subjectTag: 'a',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
})
