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
  quietMembers,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'job-bounty-client-reputation'

// The subject is the client's key, the one that publishes its job posts and
// bounties, such as NIP-99 listings for work. canonicalPubkeySubject trims and
// lower-cases the key and checks it is 64 hex characters, so convert an npub
// first. Each member who worked for the client scores how it dealt with them,
// in coarse steps because every value is public: 100 paid in full on the
// agreed terms, 50 paid late or only after a dispute, 0 did not pay or
// misdescribed the work. The client knows whom it hired, so wait until well
// more members have worked for it than the threshold before publishing. The
// client's key is a stand-in, and the client is not in the circle. Three of
// the circle's five members score here: the ring lists all five, so a score
// from every one of them would show that each took part, and a collector that
// saw who sent each score would know who gave it.
const clientKey = canonicalPubkeySubject(outsideSubjectPubkey)
const circle = createTrustCircle([...defaultMembers, ...quietMembers].map(member => member.pub))

const scores = [100, 100, 50]
const contributions = defaultMembers.map((freelancer, index) =>
  contributeAssertion(
    circle,
    clientKey,
    { rank: scores[index] },
    freelancer.priv,
    memberIndex(circle, freelancer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateContributions(
  circle,
  clientKey,
  contributions,
  { proofVersion },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.USER,
  subject: clientKey,
  subjectTag: 'p',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
})
