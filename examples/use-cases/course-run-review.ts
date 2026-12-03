import {
  COURSE_RUN_REVIEW_PROFILE,
  NIP85_KINDS,
  aggregateAddressableContributions,
  canonicalAddressSubject,
  contributeAddressableAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  memberIndex,
  nonSignerPubkeys,
  proofVersion,
  subjectPubkey,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'course-run-review'

// The subject is one run of a course, by the address of the NIP-52 calendar
// (kind 31924) that the teacher publishes for it, listing the run's sessions:
// the kind, the teacher's pubkey, and the calendar's d tag, copied as the
// calendar carries it. No NIP defines a course record. The calendar is
// replaceable, so a deployment records the event id of the revision the cohort
// scored, which pins the list of sessions but not the session events it lists.
// The teacher's key and the d tag are stand-ins, and the teacher is not in the
// circle. The ring is formed for this run's cohort: its elected representatives
// check each member's enrolment and admit a fresh random key used in this ring
// only. The member keys here are fixed stand-ins. Members score once the run's
// marks are final, in coarse steps, because every value is public: 100 taught
// as described and marked consistently, 50 fell short in its teaching or its
// marking, 0 not taught as described or not marked consistently. The profile's
// bound checks only the range, so the collector refuses any other value. The
// aggregator takes the same bound, and refuses a contribution without a rank,
// which would void the proof. The teacher knows the cohort and how it taught
// and marked each member, so a deployment publishes only once the ring is well
// above the threshold. Three of the ring's eight members score here: a score
// from every one of them would show that each took part, and a collector that
// saw who sent each score would know who gave it.
const courseRun = canonicalAddressSubject(31924, subjectPubkey, 'statistics-101-2026-autumn')
const scoreBound = COURSE_RUN_REVIEW_PROFILE.metrics[0].contribution
if (scoreBound === undefined) throw new Error('the course profile bounds each rank')
const scoreBounds = { rank: scoreBound }
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])

const scores = [100, 100, 50]
const contributions = defaultMembers.map((member, index) =>
  contributeAddressableAssertion(
    circle,
    courseRun,
    { rank: scores[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateAddressableContributions(
  circle,
  courseRun,
  contributions,
  { proofVersion, contributionBounds: scoreBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.ADDRESSABLE,
  subject: courseRun,
  subjectTag: 'a',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: scoreBounds,
})
