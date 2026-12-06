import {
  NIP85_KINDS,
  aggregateContributions,
  contributeAssertion,
  createAnonymousAdmissionGate,
  createTrustCircle,
} from 'nostr-veil'
import type { AnonymousAdmissionGrant, CommitAnonymousAdmission } from 'nostr-veil'
import {
  defaultMembers,
  exampleKeys,
  exampleNow,
  memberIndex,
  proofVersion,
  subjectPubkey,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'relay-community-admission'

// Private admission uses independent enrolment and session keys.
const [enrolledMember, ...otherMembers] = exampleKeys(['a4', 'a5', 'a6', 'a7', 'a8', 'a9'])
const [session] = exampleKeys(['b7'])
const gate = createAnonymousAdmissionGate({
  audience: 'community:https://community.example',
  members: [enrolledMember, ...otherMembers].map(member => member.pub),
  startsAt: exampleNow,
  endsAt: exampleNow + 600,
})
const challenge = gate.createChallenge(session.pub, exampleNow)
const issuedChallenges = new Set([challenge.id])
const grants = new Map<string, AnonymousAdmissionGrant>()
const commit: CommitAnonymousAdmission = (issued, grant) => {
  if (exampleNow >= issued.expiresAt || !issuedChallenges.has(issued.id)) return 'challenge-unavailable'
  if (grants.has(grant.keyImage)) return 'already-admitted'
  issuedChallenges.delete(issued.id)
  grants.set(grant.keyImage, grant)
  return 'admitted'
}
const request = gate.createRequest(challenge, session.priv, enrolledMember.priv, exampleNow)
const privateAdmission = await gate.admit(request, commit, exampleNow)
const replay = await gate.admit(request, commit, exampleNow)
if (!privateAdmission.admitted || privateAdmission.grant.sessionPubkey !== session.pub || replay.admitted) {
  throw new Error(`${slug}: the private session grant or replay check failed`)
}

// The public relay harness publishes the existing pubkey-bound NIP-85 vouch.
const applicantPubkey = subjectPubkey
const circle = createTrustCircle(defaultMembers.map(member => member.pub))

const contributions = defaultMembers.map((member, index) =>
  contributeAssertion(
    circle,
    applicantPubkey,
    { rank: 91 + index },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateContributions(
  circle,
  applicantPubkey,
  contributions,
  { proofVersion },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.USER,
  subject: applicantPubkey,
  subjectTag: 'p',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
})
