import {
  NIP85_KINDS,
  REFERENCE_CHECKS_PROFILE,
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

const slug = 'reference-checks'

// The subject is the candidate's own key, which is not in the ring. The ring
// is formed for this one check from the referees the candidate nominated: the
// employer reached each of them itself, through an organisation where they
// worked with the candidate, and took a fresh random key from each, used in
// this ring only. The candidate knows every referee in the ring, so a value
// hides only among them. Each referee scores whether they would recommend the
// candidate for the role, in coarse steps because every score is public: 100
// would recommend, 50 would with reservations, 0 would not. The bound checks
// only the range, so the collector refuses any other value, and the
// aggregator takes the same bound, which refuses a contribution without a
// rank. Four of the six referees score here, the least the page's deployment
// accepts: a score from every one of them would show that each took part, and
// a collector that saw who sent each score would know who gave it. The
// candidate's key and the referees' keys are stand-ins.
const candidate = canonicalPubkeySubject(exampleKeys(['68'])[0].pub)
const scoreBound = REFERENCE_CHECKS_PROFILE.metrics[0].contribution
if (scoreBound === undefined) throw new Error('the reference check profile bounds each rank')
const scoreBounds = { rank: scoreBound }
const referees = exampleKeys(['61', '62', '63', '64', '65', '67'])
const circle = createTrustCircle(referees.map(referee => referee.pub))
const scoring = [referees[0], referees[2], referees[3], referees[5]]

const scores = [100, 100, 50, 100]
const contributions = scoring.map((referee, index) =>
  contributeAssertion(
    circle,
    candidate,
    { rank: scores[index] },
    referee.priv,
    memberIndex(circle, referee.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateContributions(
  circle,
  candidate,
  contributions,
  { proofVersion, contributionBounds: scoreBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.USER,
  subject: candidate,
  subjectTag: 'p',
  circleId: circle.circleId,
  minDistinctSigners: 4,
  freshAfter: assertion.created_at - 300,
  contributionBounds: scoreBounds,
})

// The profile reports whether the candidate's own key is in the ring, and a
// check formed as the page says never holds it, so the verifier checks it
if (result.proof.subjectInRing) throw new Error(`${slug}: the candidate's key is in the ring`)
