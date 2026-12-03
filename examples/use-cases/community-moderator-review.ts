import {
  COMMUNITY_MODERATOR_REVIEW_PROFILE,
  NIP85_KINDS,
  aggregateContributions,
  canonicalPubkeySubject,
  contributeAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  memberIndex,
  nonSignerPubkeys,
  outsideSubjectPubkey,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'community-moderator-review'

// The subject is one moderator's key: a key that a NIP-72 community definition
// lists in a p tag with the role moderator, or that a NIP-29 group's admin list
// names. canonicalPubkeySubject trims and lower-cases the key and checks it is
// 64 hex characters, so convert an npub first. The key is a stand-in, and the
// moderator is not in the circle. The circle is the community's members, each
// scoring with a fresh random key enrolled for this round only. The member keys
// here are fixed stand-ins. A member who had a post, a report, or an appeal
// handled by the moderator scores it in coarse steps, because every value is
// public: 100 applied the rules fairly and consistently, 50 inconsistently or
// only after an appeal, 0 outside the rules. The profile's bound checks only
// the range, so the collector refuses any other value. The aggregator takes the
// same bound, and refuses a contribution without a rank, which would void the
// proof. The moderator knows whose cases it handled and how it ruled on each,
// so it can match a low score to a member it ruled against, and a deployment
// publishes only once well more members have had a case handled than the
// threshold. Three of the ring's eight members score here: a score from every
// one of them would show that each took part, and a collector that saw who sent
// each score would know who gave it.
const moderator = canonicalPubkeySubject(outsideSubjectPubkey)
const scoreBound = COMMUNITY_MODERATOR_REVIEW_PROFILE.metrics[0].contribution
if (scoreBound === undefined) throw new Error('the moderator profile bounds each rank')
const scoreBounds = { rank: scoreBound }
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])

const scores = [100, 50, 100]
const contributions = defaultMembers.map((member, index) =>
  contributeAssertion(
    circle,
    moderator,
    { rank: scores[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateContributions(
  circle,
  moderator,
  contributions,
  { proofVersion, contributionBounds: scoreBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.USER,
  subject: moderator,
  subjectTag: 'p',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: scoreBounds,
})
