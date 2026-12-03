import {
  EVENT_TALK_REVIEW_PROFILE,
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

const slug = 'event-talk-review'

// The subject is one event, by the address of the NIP-52 time-based calendar
// event (kind 31923) its organiser publishes: the kind, the organiser's pubkey,
// and the d tag, copied as the calendar event carries it. A date-based event
// (kind 31922) is written the same way. A talk is scored the same way, by a
// calendar event its speaker publishes, never by the organiser's record of the
// session. The calendar event is replaceable, so a deployment records the event
// id of the revision the attendees scored. The organiser's key and the d tag
// are stand-ins, and the organiser is not in the circle. The ring is formed for
// this event's ticket holders: a curator other than the organiser checks each
// member's ticket and admits a fresh random key used in this ring only. The
// member keys here are fixed stand-ins. Members score after the event, in
// coarse steps, because every value is public: 100 run as described, 50 fell
// short in places, 0 not as described. The profile's bound checks only the
// range, so the collector refuses any other value. The aggregator takes the
// same bound, and refuses a contribution without a rank, which would void the
// proof. The organiser knows who bought tickets and whom it dealt with, so a
// deployment publishes only once the ring is well above the threshold. Three of
// the ring's eight members score here: a score from every one of them would
// show that each took part, and a collector that saw who sent each score would
// know who gave it.
const event = canonicalAddressSubject(31923, subjectPubkey, 'relay-operators-meetup-2026-11')
const scoreBound = EVENT_TALK_REVIEW_PROFILE.metrics[0].contribution
if (scoreBound === undefined) throw new Error('the event profile bounds each rank')
const scoreBounds = { rank: scoreBound }
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])

const scores = [100, 50, 100]
const contributions = defaultMembers.map((member, index) =>
  contributeAddressableAssertion(
    circle,
    event,
    { rank: scores[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateAddressableContributions(
  circle,
  event,
  contributions,
  { proofVersion, contributionBounds: scoreBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.ADDRESSABLE,
  subject: event,
  subjectTag: 'a',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: scoreBounds,
})
