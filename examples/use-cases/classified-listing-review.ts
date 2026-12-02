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

const slug = 'classified-listing-review'

// The subject is one NIP-99 classified listing (kind 30402), by its address:
// the kind, the seller's pubkey, and the d tag. canonicalAddressSubject
// lower-cases the pubkey and trims the d tag without changing its case, so copy
// the d tag from the listing as published. The seller can edit the listing
// under the same address, so a deployment records the event id of the
// revision the circle reviewed and treats any other revision as unreviewed.
// The seller's key and the d tag are stand-ins, and the seller is not in the
// circle. Three of the circle's five reviewers score here: the ring lists all
// five, so a score from every one of them would show that each took part, and
// a collector that saw who sent each score would know who gave it.
const listingAddress = canonicalAddressSubject(30402, subjectPubkey, 'road-bike-56cm')
const circle = createTrustCircle([...defaultMembers, ...quietMembers].map(member => member.pub))

const scores = [82, 74, 90]
const contributions = defaultMembers.map((reviewer, index) =>
  contributeAddressableAssertion(
    circle,
    listingAddress,
    { rank: scores[index] },
    reviewer.priv,
    memberIndex(circle, reviewer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateAddressableContributions(
  circle,
  listingAddress,
  contributions,
  { proofVersion },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.ADDRESSABLE,
  subject: listingAddress,
  subjectTag: 'a',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
})
