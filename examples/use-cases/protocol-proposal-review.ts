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
  quietMembers,
  subjectPubkey,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'protocol-proposal-review'

// The proposal is a NIP-34 patch (kind 1617) sent to the repository that holds
// the protocol's specs, which its a tag names by the repository's kind 30617
// announcement. The subject is the patch's event id, which commits to the
// patch text: a revised patch, or a pull request update, is a new event and so
// a new subject. Before acting, a verifier fetches the patch and checks its id
// and its author's signature. This example only computes the id, and the keys,
// the repository and the patch text are stand-ins. The author is not in the
// circle. Each implementer states a stance in coarse steps, because every
// value is public: 100 would implement as written, 50 would implement with
// changes, 0 would not implement. Three of the circle's five implementers
// score here: the ring lists all five, so a stance from every one of them
// would show that each took part, and a collector that saw who sent each
// stance would know who gave it.
export const proposalPatch = {
  pubkey: subjectPubkey,
  created_at: exampleNow - 86_400,
  kind: 1617,
  tags: [
    ['a', `30617:${outsideSubjectPubkey}:protocol-specs`],
    ['p', outsideSubjectPubkey],
    ['t', 'root'],
  ],
  content: 'Subject: [PATCH] Draft a spec for a new event kind\n\n(diff)',
}
const proposalId = canonicalEventSubject(computeEventId(proposalPatch))
const circle = createTrustCircle([...defaultMembers, ...quietMembers].map(member => member.pub))

const stances = [100, 50, 50]
const contributions = defaultMembers.map((implementer, index) =>
  contributeEventAssertion(
    circle,
    proposalId,
    { rank: stances[index] },
    implementer.priv,
    memberIndex(circle, implementer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateEventContributions(
  circle,
  proposalId,
  contributions,
  { proofVersion },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: proposalId,
  subjectTag: 'e',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
})
