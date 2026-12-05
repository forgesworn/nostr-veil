import {
  BLIND_MARKING_PEER_ASSESSMENT_PROFILE,
  NIP85_KINDS,
  aggregateEventContributions,
  canonicalEventSubject,
  computeEventId,
  contributeEventAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  exampleKeys,
  exampleNow,
  memberIndex,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'blind-marking-peer-assessment'

// The subject is the id of the event the school publishes for one submission
// when a round of marking opens. It holds the candidate number, not a name,
// the SHA-256 of the submitted file, which markers check against what they
// read, and a value drawn at random, so nobody can know its id before the
// school releases it. A second round of marking has a new event. No NIP
// defines such an event, so its kind and tags here are the school's own
// choice. The school, the assessment, the number, the hash, and the value are
// stand-ins. In
// this peer assessment the cohort is split into groups, and each group's ring
// marks only other groups' work, so no student is in the ring that marks
// their own: here one group of eight, each with a fresh random key for the
// round. A staff panel marks the same way. Each marker gives the band the
// submission falls in under the published scheme, in coarse steps because
// every mark is public: 100 excellent, 75 good, 50 satisfactory, 25 weak, 0
// fail. The bound checks only the range, so the collector refuses any other
// value, and the aggregator takes the same bound, which refuses a
// contribution without a rank. Five of the group's eight mark this
// submission: marks from every one of them would show that each took part,
// and a collector that saw who sent each mark would know who gave it.
const school = exampleKeys(['49'])[0]
export const markingEvent = {
  pubkey: school.pub,
  created_at: exampleNow - 7200,
  kind: 1,
  tags: [
    ['assessment', 'essay-2.hist-101.school.example'],
    ['candidate', 'c4821'],
    ['round', '1'],
    ['x', 'e3'.repeat(32)],
    ['opening', '9c4f2a7e1b6d03c58e2f4a9b7d1c6e30'],
  ],
  content: '(the submission, without a name)',
}
const submission = canonicalEventSubject(computeEventId(markingEvent))
const markBound = BLIND_MARKING_PEER_ASSESSMENT_PROFILE.metrics[0].contribution
if (markBound === undefined) throw new Error('the marking profile bounds each rank')
const markBounds = { rank: markBound }
const group = exampleKeys(['41', '42', '43', '45', '46', '47', '48', '4a'])
const ring = createTrustCircle(group.map(member => member.pub))
const marking = [group[0], group[2], group[3], group[5], group[7]]

const marks = [75, 75, 50, 75, 100]
const contributions = marking.map((marker, index) =>
  contributeEventAssertion(
    ring,
    submission,
    { rank: marks[index] },
    marker.priv,
    memberIndex(ring, marker.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateEventContributions(
  ring,
  submission,
  contributions,
  { proofVersion, contributionBounds: markBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: submission,
  subjectTag: 'e',
  circleId: ring.circleId,
  minDistinctSigners: 5,
  freshAfter: assertion.created_at - 300,
  contributionBounds: markBounds,
})
