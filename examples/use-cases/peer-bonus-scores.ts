import {
  NIP85_KINDS,
  PEER_BONUS_SCORES_PROFILE,
  aggregateContributions,
  canonicalPubkeySubject,
  contributeAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  exampleKeys,
  memberIndex,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'peer-bonus-scores'

// Each teammate enrols a fresh random key for the bonus round, and the round's
// ring is those keys: here eight of them, fixed stand-ins. A teammate is scored
// by the key they enrolled, so the subject is a member of the ring that scores
// them, and the profile verifier sets one signature aside, as it may be the
// teammate's own: a score needs four signers under the profile's threshold of
// three. The builders refuse a signature about the signer's own key, but a
// modified client can make one, and the set-aside keeps it out of the count,
// not out of the median. A curator the team trusts keeps the list of which key
// is whose, and the proof does not tie a key to a person. Members score only
// the teammates they worked with, each score sent on its own, in coarse steps
// because every value is public: 100 well beyond their part, 50 their part, 0
// short of their part. The bound checks only the range, so the collector
// refuses any other value. The aggregator takes the same bound, and refuses a
// contribution without a rank, which would void the proof. Four of the ring's
// eight members score the teammate here, who does not score themselves: a
// score from every member but the teammate would show that each took part, and
// a collector that saw who sent each score would know who gave it.
const team = exampleKeys(['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8'])
const teammate = canonicalPubkeySubject(team[0].pub)
const scorers = team.slice(1, 5)
const scoreBound = PEER_BONUS_SCORES_PROFILE.metrics[0].contribution
if (scoreBound === undefined) throw new Error('the peer bonus profile bounds each rank')
const scoreBounds = { rank: scoreBound }
const circle = createTrustCircle(team.map(member => member.pub))

const scores = [100, 50, 100, 100]
const contributions = scorers.map((member, index) =>
  contributeAssertion(
    circle,
    teammate,
    { rank: scores[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateContributions(
  circle,
  teammate,
  contributions,
  { proofVersion, contributionBounds: scoreBounds },
))

// Four signers, as one is set aside where the subject is a ring member
export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.USER,
  subject: teammate,
  subjectTag: 'p',
  circleId: circle.circleId,
  minDistinctSigners: 4,
  freshAfter: assertion.created_at - 300,
  contributionBounds: scoreBounds,
})

// The profile verifier reports whether the teammate's round key is in the ring
// and does not require it, so the verifier checks it
if (!result.proof.subjectInRing) throw new Error(`${slug}: the teammate's round key is not in the ring`)
