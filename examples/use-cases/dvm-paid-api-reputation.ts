import {
  NIP85_KINDS,
  aggregateContributions,
  canonicalPubkeySubject,
  contributeAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  memberIndex,
  outsideSubjectPubkey,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'dvm-paid-api-reputation'
// The service's Nostr key: for a DVM, the key that signs its job results.
// Curate the circle from paying customers of the service class, not of one
// provider: the ring is public.
const servicePubkey = canonicalPubkeySubject(outsideSubjectPubkey)
const circle = createTrustCircle(defaultMembers.map(member => member.pub))

const contributions = defaultMembers.map((customer, index) =>
  contributeAssertion(
    circle,
    servicePubkey,
    { rank: 68 + index * 5 },
    customer.priv,
    memberIndex(circle, customer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateContributions(
  circle,
  servicePubkey,
  contributions,
  { proofVersion },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.USER,
  subject: servicePubkey,
  subjectTag: 'p',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
})
