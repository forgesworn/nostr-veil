import { describe, expect, it } from 'vitest'
import { assertion as livenessAssertion } from '../../examples/use-cases/circle-liveness.js'
import { assertion as confidenceAssertion } from '../../examples/use-cases/confidence-renewals.js'
import { assertion as deadManAssertion } from '../../examples/use-cases/dead-man-quorums.js'
import { assertion as pauseAssertion } from '../../examples/use-cases/emergency-pause-calls.js'
import { assertion as canaryAssertion } from '../../examples/use-cases/threshold-warrant-canaries.js'
import { exampleKeys, exampleNow, memberIndex } from '../../examples/use-cases/_shared.js'
import {
  CIRCLE_LIVENESS_PROFILE,
  CONFIDENCE_RENEWALS_PROFILE,
  DEAD_MAN_QUORUMS_PROFILE,
  EMERGENCY_PAUSE_CALLS_PROFILE,
  THRESHOLD_WARRANT_CANARIES_PROFILE,
  aggregateIdentifierContributions,
  computeCircleId,
  contributeIdentifierAssertion,
  createDeploymentPolicy,
  createTrustCircle,
  getUseCaseProfile,
  signEvent,
  validateUseCaseProfileDefinition,
  verifyDeploymentPolicy,
  verifyProof,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type {
  ContributionBounds,
  CreateDeploymentPolicyOptions,
  EventTemplate,
  UseCaseProfile,
  VerifyUseCaseProfileOptions,
} from '../../src/index.js'

const EXACTLY_ONE = { min: 1, max: 1, integer: true, required: true }
const GROUP = 'Liveness and canaries'
const DAY = 24 * 60 * 60

// What a verifier relies on, for each profile added with the liveness and
// canary use cases. Changing any of these changes what a published proof means
// to the profile, so it should fail here first.
const SETTINGS = [
  { id: 'threshold-warrant-canaries', title: 'Threshold warrant canaries', kind: 30385, subjectTag: 'k', subjectTagValue: '40011', subjectFormats: ['identifier'], aggregate: 'sum', metrics: [{ name: 'rank', direction: 'count', contribution: EXACTLY_ONE }], group: GROUP },
  { id: 'dead-man-quorums', title: 'Dead-man quorums', kind: 30385, subjectTag: 'k', subjectTagValue: '40012', subjectFormats: ['identifier'], aggregate: 'sum', metrics: [{ name: 'rank', direction: 'count', contribution: EXACTLY_ONE }], group: GROUP },
  { id: 'circle-liveness', title: 'Circle liveness', kind: 30385, subjectTag: 'k', subjectTagValue: '40013', subjectFormats: ['identifier'], aggregate: 'sum', metrics: [{ name: 'rank', direction: 'count', contribution: EXACTLY_ONE }], group: GROUP },
  { id: 'confidence-renewals', title: 'Confidence renewals', kind: 30385, subjectTag: 'k', subjectTagValue: '40014', subjectFormats: ['identifier'], aggregate: 'sum', metrics: [{ name: 'rank', direction: 'count', contribution: EXACTLY_ONE }], group: GROUP },
  { id: 'emergency-pause-calls', title: 'Emergency pause calls', kind: 30385, subjectTag: 'k', subjectTagValue: '40015', subjectFormats: ['identifier'], aggregate: 'sum', metrics: [{ name: 'reaction_cnt', direction: 'count', contribution: EXACTLY_ONE }], group: GROUP },
]

// What each profile's count metric means, word for word
const MEANINGS: Array<{ id: string, meaning: string }> = [
  { id: 'threshold-warrant-canaries', meaning: 'Count of attestations for the month: a member who would know of an order of the kind the canary names, and knows of none, contributes exactly 1, and the sum is the number of distinct members who attested. A member who knows of one, or is away, does not sign. Bounded to 0-100 by rank validation, so suited to small rings.' },
  { id: 'dead-man-quorums', meaning: 'Count of check-ins for the week: a trustee who confirms they can still be reached contributes exactly 1, and the sum is the number of distinct trustees who checked in. A trustee who does not check in is not counted. Bounded to 0-100 by rank validation, so suited to small sets of trustees.' },
  { id: 'circle-liveness', meaning: 'Count of check-ins for the month: a member enrolled in the run who signs the month\'s subject contributes exactly 1, and the sum is the number of distinct members who checked in. A member who is away, has lost their key, or has left does not sign. Bounded to 0-100 by rank validation, so suited to small rosters.' },
  { id: 'confidence-renewals', meaning: 'Count of renewals of the mandate for the quarter: a member of the body who renews their confidence contributes exactly 1, and the sum is the number of distinct members who renewed. A member who withdraws confidence, abstains, or is away does not sign, so the count cannot tell them apart. Bounded to 0-100 by rank validation, so suited to small bodies.' },
  { id: 'emergency-pause-calls', meaning: 'Count of calls to pause the system: a member of the council who calls the pause contributes exactly 1, and the sum is the number of distinct members who called it. It is a count, not a score. The collector holds the calls and publishes only once the count reaches the threshold.' },
]

const PERIODIC = ['threshold-warrant-canaries', 'dead-man-quorums', 'circle-liveness', 'confidence-renewals']

// The controls added with these profiles, word for word, and the profiles that hold each
const ADDED_SHARED_CONTROLS = [
  {
    holders: PERIODIC,
    control: {
      risk: 'Where a period\'s subject is known in advance, a member, or a script holding their key, can sign a later period\'s subject ahead of time: a contribution signs no time, so the count would not show that its signers signed during the period.',
      control: 'End each period\'s subject with an opening value: 32 lower-case hex characters the curator draws at random and publishes, signed by its key, only once the period opens, where anyone can read it. Members copy the whole subject from that announcement and cannot sign it before the curator releases the value, so a count shows that its signers signed after the period opened only as far as the curator kept the value back. A verifier pins the subject with the value from the curator\'s announcement for that period.',
    },
  },
  {
    holders: PERIODIC,
    control: {
      risk: 'A ring key is a receipt: whoever holds a member\'s key can tell from the key images which periods its holder signed and which they did not, and a member who keeps one can show either. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
      control: 'Have each member enrol, before a run of periods opens, a fresh random key for each period, not one derived from a key they keep, so that, within the run, enrolling is not itself a check-in. Publish each period\'s ring before the run opens, accept only the ring formed for the period in hand, and have members destroy each key once its period\'s count is published. Destroying keys protects members only while every member destroys theirs, as a member who keeps one can show whether they signed, which narrows down the rest. Where a member\'s key is seized or leaks, form a new run of rings, as the member holds the rest of the run\'s keys.',
    },
  },
  {
    holders: PERIODIC,
    control: {
      risk: 'Under the profile\'s 300-second window a count goes stale five minutes after the created_at its publisher sets, and a NIP-40 expiration bounds its life only while the publisher is pinned, as the circle does not sign the tag.',
      control: 'Publish in the schedule when each period\'s count is due, a time after it is published, and pin the subject of the latest period whose count is due, so that an earlier period\'s count never stands for this one. Raise maxAgeSeconds in the deployment policy to how long a period\'s count should stand, until the next one is due, set its NIP-40 expiration to that time, and name the publisher in acceptedPublishers, so that no other key can publish the count again with a new created_at, without its expiration, or with signatures left out. Read a stale count as no count.',
    },
  },
  {
    holders: PERIODIC,
    control: {
      risk: 'A collector that sees who sends each signature knows who signed and when, a signature sent from a member\'s own network, or at the time they always sign, can show who sent it, and whoever sees who fetches the opening value sees who is taking part.',
      control: 'Collect signatures over a channel that does not show the sender, have members fetch the opening value over one that does not show the reader, keep no record of senders, network addresses, or arrival times, have members sign at varied times while the period is open, and publish the period\'s count once, after signing closes, not as each signature arrives.',
    },
  },
  {
    holders: PERIODIC,
    control: {
      risk: 'Every contributed value is public, so a second metric in a contribution can single out its author.',
      control: 'Refuse a contribution that carries any metric but rank when collecting. The profile bounds rank to exactly 1 and requires it of every signer, and the profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
    },
  },
  {
    holders: SETTINGS.map(({ id }) => id),
    control: {
      risk: 'Every signature carries one response per ring member, so the event grows with the size of the ring times the signers, and relays cap event size.',
      control: 'Size the ring to the event limit of the relays in use, and do not promise a count that one event cannot carry.',
    },
  },
]

// The own-circle control these profiles take from earlier profiles, word for word
const OWN_CIRCLE = {
  risk: 'A proof does not say which profile it was made for, so the circle gives it its meaning.',
  control: 'Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in acceptedPublishers.',
}

// The controls each profile holds alone, word for word, and how many controls it holds in all
const SPECIFIC_CONTROLS: Array<{ id: string, total: number, controls: Array<{ risk: string, control: string }> }> = [
  {
    id: 'threshold-warrant-canaries',
    total: 16,
    controls: [
      {
        risk: 'The identifier format accepts any string, so an attestation for another organisation or month passes the format check.',
        control: 'Build the subject as canary:<organisation id>:<YYYY-MM>:<opening value>, with the UTC month in which members attest, and pin the one for the organisation and month the verifier asks about as the expected subject.',
      },
      {
        risk: 'A canary that one member\'s silence cannot trip is not a canary for that member: under a threshold below the size of the ring, a member who stops attesting leaves the count above it.',
        control: 'Set minDistinctSigners in the deployment policy to the size of the ring, so that any one member who stops attesting trips the canary. A member who is away, ill, or has lost their key then trips it too, so read a trip as a reason to ask. A threshold below the size of the ring trips only once enough members stop to take the count below it, so it is a canary only for an order that many of them learn of.',
      },
      {
        risk: 'Whoever serves an order knows whom it served, and can make a member keep attesting, or watch them attest: a ring signature hides which member signed, not whether a member was made to sign.',
        control: 'Read a live canary as what members signed, not as evidence that no order was served, and do not rely on it where members can be made to sign or to show their keys. Whether a canary may lawfully be kept up, or let lapse, once an order is served depends on the law that applies to the organisation and its staff.',
      },
      {
        risk: 'The ring lists every member\'s key, and a month\'s ring or threshold can change after the run\'s schedule is published.',
        control: 'Form the ring from the staff who would know of an order of the kind the canary names, publish who curates it rather than who is on it, and publish each month\'s ring and threshold before the run of months opens. Record each month\'s circle id and threshold from that schedule when it is published, and read any change to them as a trip to ask about, whatever reason is given, a new run of rings included.',
      },
      {
        risk: 'A count shows how many members attested, not who, but a count below the size of the ring shows that some did not, and in a small ring, or to anyone who knows who was away, a shortfall points at a member.',
        control: 'Use as many of the staff who would know as can attest each month: a member who stops attesting hides only among the ring. Publish a short count only where the circle accepts that it shows how many stopped; publishing nothing below the threshold trips the canary just the same.',
      },
    ],
  },
  {
    id: 'dead-man-quorums',
    total: 17,
    controls: [
      {
        risk: 'The identifier format accepts any string, so a check-in for another arrangement or week passes the format check.',
        control: 'Build the subject as deadman:<arrangement id>:<YYYY-Www>:<opening value>, with the ISO week in UTC, and pin the one for the arrangement and week the verifier asks about as the expected subject.',
      },
      {
        risk: 'At the bare number of trustees the arrangement needs to act, it trips only once fewer than that can be reached, when it may already be unable to act, and at the number of trustees it has, any one trustee who is away trips it.',
        control: 'Set minDistinctSigners in the deployment policy to one more than the number of trustees the arrangement needs to act, and keep it below the number of trustees, so that one trustee who is away does not trip it. It then trips while those who can still be reached can act, as long as no more than one trustee is lost between two counts; set it higher for warning of more.',
      },
      {
        risk: 'Whoever holds a trustee can make them check in, keeping the arrangement from tripping, or stop them, tripping it: a ring signature hides which trustee signed, not whether they were made to sign.',
        control: 'Read a count as what trustees signed, not as evidence that they are free, and check with the trustees by another route before acting on a trip.',
      },
      {
        risk: 'A trustee who leaves their key with a script, or with a device that signs on its own, keeps checking in after they can no longer be reached.',
        control: 'Have each trustee sign by hand, from a device that asks them each time, and treat a key left to sign on its own as a breach of the arrangement.',
      },
      {
        risk: 'Trustees who act on a trip must come forward, and the count does not show which of them can.',
        control: 'Name in the arrangement who acts on a trip, how the trustees are reached, and what acting shows about them.',
      },
      {
        risk: 'A count below the number of trustees shows that some did not check in, and to anyone who knows who was away, or unwell, a shortfall points at them, while a count equal to it shows that every trustee did.',
        control: 'Keep more trustees than the arrangement needs, and read the count as trustees out of the size of the ring, never trustee by trustee.',
      },
    ],
  },
  {
    id: 'circle-liveness',
    total: 15,
    controls: [
      {
        risk: 'The identifier format accepts any string, so a check-in for another roster or month passes the format check.',
        control: 'Build the subject as liveness:<roster id>:<YYYY-MM>:<opening value>, with the UTC month in which members check in, and pin the one for the roster and month the verifier asks about as the expected subject.',
      },
      {
        risk: 'A proof does not say which profile it was made for, so the circle gives it its meaning, and a ring drawn each month from those who enrol counts who enrolled, not who is active.',
        control: 'Form the ring for liveness only, from member keys that no other circle uses, which every member of the roster enrols for the run before it opens, so that a member who goes quiet stays in the ring. Name the publisher in acceptedPublishers, and read the count as how many of the members enrolled for the run checked in.',
      },
      {
        risk: 'A low count tells anyone who reads it how few members are active, which narrows who could have signed the roster\'s other proofs that month.',
        control: 'Where the roster\'s other proofs rely on the cover of every member, keep the count within the roster, and publish it more widely only where the roster decides to.',
      },
      {
        risk: 'A count below the size of the ring shows that some members did not check in, and to anyone who knows who was away, a shortfall points at them, while a count equal to the size of the ring shows that every member checked in.',
        control: 'Keep the ring well above the threshold, read the count as members out of the size of the ring, and draw no conclusion about any one member from it.',
      },
    ],
  },
  {
    id: 'confidence-renewals',
    total: 17,
    controls: [
      {
        risk: 'The identifier format accepts any string, so a renewal for another body, mandate, or quarter passes the format check.',
        control: 'Build the subject as confidence:<body id>:<mandate id>:<YYYY-Qn>:<opening value>, with the UTC quarter, name the mandate by its office, never by a person, and pin the one for the body, mandate, and quarter the verifier asks about as the expected subject.',
      },
      {
        risk: 'A count of renewals cannot carry a vote against, so a member who withdraws confidence and one who is away read the same, and the count cannot show how many withdrew.',
        control: 'Use the profile for a mandate that lapses unless enough members renew it. For a vote with ayes and noes, use a tally of ballots of 0 or 1, which works today while its profile is still to come, and which shows how many voted against, so that in a small body it points harder at those who did.',
      },
      {
        risk: 'Under the profile\'s threshold of three, a count far below the body\'s own rule still verifies, and under a threshold equal to the size of the ring, any one member\'s silence ends the mandate.',
        control: 'Set minDistinctSigners in the deployment policy to the body\'s own rule, such as a majority of its members, and keep it below the size of the ring, so that no one member\'s silence ends the mandate.',
      },
      {
        risk: 'A body is small and its members know one another, so a count one short of the body shows that one member did not renew, and members who know who is unhappy, or who was away, can point at them, while a count equal to the size of the ring shows that every member renewed.',
        control: 'Publish the count within the body, or on its own relay, read it against the body\'s rule rather than member by member, and treat every shortfall as visible to whoever holds the mandate.',
      },
      {
        risk: 'Whoever holds the mandate may sit on the body, and the verifier cannot tell when they hold a ring key, so they could renew their own mandate.',
        control: 'Form the ring from the body\'s members without whoever holds the mandate. Where they may hold a ring key, raise minDistinctSigners by one.',
      },
      {
        risk: 'Whoever holds the mandate can press members to renew, or to show their keys, and a ring key shows whether its holder renewed.',
        control: 'Treat a demand to show a ring key, or to say whether one renewed, as pressure under the body\'s own conduct rules, and do not rely on the count where members can be made to show their keys.',
      },
    ],
  },
  {
    id: 'emergency-pause-calls',
    total: 14,
    controls: [
      {
        risk: 'The identifier format accepts any string, and calls add up only where every member signs the same subject.',
        control: 'Build the subject as pause:<system id>:<the UTC minute the call opens, as YYYYMMDDTHHMMZ>. The member who opens a call announces its exact subject to the council over the council\'s own channel, and members who agree copy it.',
      },
      {
        risk: 'The pause guard cannot know a call\'s subject before the call opens, and the signatures are public, so an old call can be published again.',
        control: 'Have the guard read the subject from the d tag, check that it names the guard\'s own system and a minute in the guard\'s window, such as the last 30 minutes by its clock, allowing 60 seconds ahead for clocks that differ, and that the minute is written as the UTC minute it names, refuse a call it has already acted on, keeping that record through restarts for the window and 60 seconds more, and only then verify the assertion with that subject pinned as the expected subject, the council\'s circle accepted, and the collector named in acceptedPublishers.',
      },
      {
        risk: 'Under a low threshold, a member who errs, or whoever holds a stolen key, needs few others to pause the system, and under one equal to the size of the council, any one member\'s silence, or one member who cannot be reached, stops every call.',
        control: 'Set minDistinctSigners in the deployment policy above the number of members who could err or be taken together, and below the number who can be reached at short notice, so that one member\'s silence does not stop a call the threshold of others make.',
      },
      {
        risk: 'The created_at the guard reads is the collector\'s, and the ring signatures carry no time.',
        control: 'Keep the profile\'s 300-second window, so that the guard acts only on a call published in the last five minutes, check the call\'s minute against the guard\'s own clock, and name the collector in acceptedPublishers so that no other key can publish a call.',
      },
      {
        risk: 'Whoever is hurt by a pause may go after whoever called it, and the council\'s cover holds only among the members who could have signed when the call opened.',
        control: 'Keep the council well above the threshold, collect calls over a channel that does not show the sender, keep no record of senders, network addresses, or arrival times, and publish nothing until the count reaches the threshold.',
      },
      {
        risk: 'A ring key is a receipt: whoever holds a member\'s key can tell from the key images which calls they made. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
        control: 'Give the council fresh random keys used in its ring only, not derived from keys members keep, form a new ring after each call the guard acts on and whenever a member leaves, and have members destroy the old keys. Destroying keys protects those who called only while those who did not destroy theirs too, as a member who keeps one can clear themselves and narrow down the rest.',
      },
      {
        risk: 'A call made in error, or by members acting together, pauses the system as surely as a sound one.',
        control: 'Make a pause cheap to reverse, have the operator review each pause and lift it when no cause is found, and watch how often calls are made: key images do not link one member\'s calls to one another.',
      },
      {
        risk: 'Every contributed value is public, so a second metric in a contribution can single out its author.',
        control: 'Refuse a contribution that carries any metric but reaction_cnt when collecting. The profile bounds reaction_cnt to exactly 1 and requires it of every signer, and the profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
      },
    ],
  },
]

// Each profile's own limitations and failure policy, word for word, after the common ones
const OWN_LIMITS: Array<{ id: string, limitations: string[], failure: string }> = [
  {
    id: 'threshold-warrant-canaries',
    limitations: [
      'It does not show that no order was served: it shows only what members signed, and whoever serves an order can make a member attest anyway, or watch them attest.',
      'It does not trip when one member stops attesting unless the deployment\'s threshold equals the size of the ring.',
      'It does not show which member stopped attesting, but a count below the size of the ring shows that someone did, and anyone who knows who was away can point at them.',
      'It does not show that a person attested: anyone or anything holding a member\'s key can sign with it.',
      'It does not hide who stopped attesting from a collector that knows who sent each attestation, or from whoever holds a member\'s key.',
      'It does not speak for the days after its attestations closed: an order served then first shows when the next month\'s count is due.',
    ],
    failure: 'Read the canary as tripped when the count for the latest month whose count is due falls short of the deployment\'s threshold, is stale, or is missing, and treat a tripped canary as a reason to ask, not as evidence that an order was served.',
  },
  {
    id: 'dead-man-quorums',
    limitations: [
      'It does not show that the trustees are free to act: whoever holds a trustee can make them check in, or stop them.',
      'It does not show that a person checked in: anyone or anything holding a trustee\'s key, such as a script, can sign with it.',
      'It does not show which trustees checked in, so whoever acts on a trip must reach every trustee to find who can still act.',
      'It does not hide who checked in from a collector that knows who sent each check-in, or once trustees come forward to act.',
    ],
    failure: 'Read the arrangement as tripped when the count for the latest week whose count is due falls below the deployment\'s threshold, is stale, or is missing, and check with the trustees by another route before acting on a trip.',
  },
  {
    id: 'circle-liveness',
    limitations: [
      'It does not show what members did, only that their keys signed the month\'s subject: anyone or anything holding a member\'s key can sign with it.',
      'It does not show that members still hold their keys in any other circle: the ring is formed for liveness only.',
      'It does not show which members checked in, or link one member\'s check-ins across months.',
      'It does not keep the number of active members from anyone who reads it, and a low count narrows who could have signed the roster\'s other proofs that month.',
      'It does not hide who checked in when every member of the ring does, or from a collector that knows who sent each check-in.',
    ],
    failure: 'Read the count as how many of the members enrolled for the run checked in for the month, not as what they did, and a month with no count as unknown, not as one with nobody active.',
  },
  {
    id: 'confidence-renewals',
    limitations: [
      'It does not show how many members withdrew confidence: a member who withdraws it, abstains, or is away does not sign.',
      'It does not hide who did not renew from members of a small body who know one another\'s views, or who was away.',
      'It does not set a signature aside for whoever holds the mandate: the subject is an identifier, so the verifier cannot tell when they hold a ring key.',
      'It is not receipt-free: a member can show whether they renewed, and whoever holds the mandate can press them to.',
      'It does not hide who renewed when every member of the ring does, or from a collector that knows who sent each renewal.',
    ],
    failure: 'Read confidence in the mandate as lapsed when the count for the latest quarter whose count is due falls below the body\'s threshold, is stale, or is missing, and follow the body\'s own procedure from there, not the count alone.',
  },
  {
    id: 'emergency-pause-calls',
    limitations: [
      'It does not show that the pause is needed: as few members as the threshold can call one in error, or together.',
      'It does not hide which members called from anyone who knows which members could be reached when the call opened: the cover holds only among the members who could have signed.',
      'It does not hide who called from a collector that knows who sent each call, and a count published the moment it reaches the threshold shows when the last of them called.',
      'It does not show that a person called: anyone or anything holding a member\'s key can sign with it, and whoever holds a member can make them call, or stop them.',
      'It does not lift a pause: that is for the operator.',
      'It does not show when the members called: a call can be signed for a later minute ahead of time, and the guard acts on it once that minute is in its window.',
      'It does not hide who opened a call from anyone who reads the council\'s channel, where the opener announces it.',
    ],
    failure: 'Pause only on a call that verifies under the deployment policy and opened within the pause guard\'s window, act on each call once, and have the operator review every pause.',
  },
]

// The failure policy and proof claims every built-in profile starts with, word for word
const COMMON_FAILURE = [
  'Reject malformed NIP-85 events and invalid nostr-veil proofs.',
  'Reject stale assertions outside the application freshness window.',
  'Reject assertions from circles that are not accepted by the deployment policy.',
  'Treat the score as a threshold signal, not as proof that the underlying real-world claim is true.',
]
const COMMON_CLAIMS = [
  'Distinct members of the accepted circle contributed to the same canonical subject.',
  'The published aggregate metrics match the signed anonymous contributions.',
  'Proof v2 binds the contribution to the NIP-85 kind and subject hint used by the profile.',
]

// Each profile's own two proof claims and its recommended actions, word for word
const OWN_CLAIMS: Array<{ id: string, claims: string[], actions: string[] }> = [
  {
    id: 'threshold-warrant-canaries',
    claims: [
      'At least the threshold of distinct members of the accepted ring attested for the same organisation and month, and the published count matches their attestations.',
      'Each attestation is exactly 1, so the published count equals the number of distinct members who attested.',
    ],
    actions: ['Show the canary as alive only while the latest month\'s count meets the threshold recorded for that month, say when the next count is due, and treat a short, stale, or missing count, or a changed ring, as a reason to ask the organisation, not as a finding.'],
  },
  {
    id: 'dead-man-quorums',
    claims: [
      'At least the threshold of distinct members of the accepted trustee ring checked in for the same arrangement and week, and the published count matches their check-ins.',
      'Each check-in is exactly 1, so the published count equals the number of distinct trustees who checked in.',
    ],
    actions: ['Have whoever the arrangement names watch each week\'s count, check with the trustees when it falls below the threshold, and act under the arrangement\'s own rules, such as by sharing a key again among the trustees who can still be reached.'],
  },
  {
    id: 'circle-liveness',
    claims: [
      'At least the threshold of distinct members of the accepted ring checked in for the same roster and month, and the published count matches their check-ins.',
      'Each check-in is exactly 1, so the published count equals the number of distinct members who checked in.',
    ],
    actions: ['Read each month\'s count against the size of the ring, as a trend, and form the roster\'s circles again, or wind them down, when too few members remain active for them to give cover.'],
  },
  {
    id: 'confidence-renewals',
    claims: [
      'At least the threshold of distinct members of the accepted ring renewed their confidence in the same mandate for the same quarter, and the published count matches their renewals.',
      'Each renewal is exactly 1, so the published count equals the number of distinct members who renewed.',
    ],
    actions: ['Read each quarter\'s count against the body\'s own rule and the size of the ring, and where confidence lapses, follow the body\'s own procedure, such as a recorded vote, rather than act on the count alone.'],
  },
  {
    id: 'emergency-pause-calls',
    claims: [
      'At least the threshold of distinct members of the accepted council ring called a pause on the same system in the same call, and the published count matches their calls.',
      'Each call is exactly 1, so the published count equals the number of distinct members who called the pause.',
    ],
    actions: ['Have the pause guard pause the system on a call that passes its checks, tell the operator at once, and lift the pause only after the operator\'s review.'],
  },
]

/** Each worked example, its profile, its ring's key bytes, and what its page's deployment policy sets */
const EXAMPLES: Array<{
  id: string
  event: EventTemplate
  profile: UseCaseProfile
  ringBytes: string[]
  page: Partial<CreateDeploymentPolicyOptions>
}> = [
  { id: 'threshold-warrant-canaries', event: canaryAssertion, profile: THRESHOLD_WARRANT_CANARIES_PROFILE, ringBytes: ['c6', 'c7', 'c8', 'c9', 'ca'], page: { minDistinctSigners: 5, maxAgeSeconds: 33 * DAY } },
  { id: 'dead-man-quorums', event: deadManAssertion, profile: DEAD_MAN_QUORUMS_PROFILE, ringBytes: ['d7', 'd8', 'd9', 'da', 'db', 'dc'], page: { minDistinctSigners: 4, maxAgeSeconds: 9 * DAY } },
  { id: 'circle-liveness', event: livenessAssertion, profile: CIRCLE_LIVENESS_PROFILE, ringBytes: ['e8', 'e9', 'ea', 'eb', 'ec', 'ed', 'ee', 'ef'], page: { maxAgeSeconds: 33 * DAY } },
  { id: 'confidence-renewals', event: confidenceAssertion, profile: CONFIDENCE_RENEWALS_PROFILE, ringBytes: ['f7', 'f8', 'f9', 'fa', 'fb', 'fc', 'fd'], page: { minDistinctSigners: 4, maxAgeSeconds: 94 * DAY } },
  { id: 'emergency-pause-calls', event: pauseAssertion, profile: EMERGENCY_PAUSE_CALLS_PROFILE, ringBytes: ['b9', 'ba', 'bb', 'bc', 'bd', 'be', 'bf'], page: { minDistinctSigners: 4 } },
]

// The written form each page gives its subject, and each example's subject in it
const SUBJECT_FORMS: Array<{ id: string, event: EventTemplate, form: RegExp, subject: string }> = [
  { id: 'threshold-warrant-canaries', event: canaryAssertion, form: /^canary:[a-z0-9.-]+:\d{4}-(0[1-9]|1[0-2]):[0-9a-f]{32}$/, subject: `canary:mailhost.example:${new Date(exampleNow * 1000).toISOString().slice(0, 7)}:8d2ae5ece044ee5143cfe502f37bf6e1` },
  { id: 'dead-man-quorums', event: deadManAssertion, form: /^deadman:[a-z0-9.-]+:\d{4}-W(0[1-9]|[1-4]\d|5[0-3]):[0-9a-f]{32}$/, subject: 'deadman:archive.trust.example:2026-W19:2076469fd80817e0abf7f0c7b3736caf' },
  { id: 'circle-liveness', event: livenessAssertion, form: /^liveness:[a-z0-9.-]+:\d{4}-(0[1-9]|1[0-2]):[0-9a-f]{32}$/, subject: 'liveness:members.club.example:2026-04:760ae5f3707b961703391040d043833b' },
  { id: 'confidence-renewals', event: confidenceAssertion, form: /^confidence:[a-z0-9.-]+:[a-z0-9-]+:\d{4}-Q[1-4]:[0-9a-f]{32}$/, subject: 'confidence:board.coop.example:chair:2026-Q2:4e0d0b0db223b78ffb1eb1471125ad63' },
  { id: 'emergency-pause-calls', event: pauseAssertion, form: /^pause:[a-z0-9.-]+:\d{8}T\d{4}Z$/, subject: 'pause:payments.example:20260505T1650Z' },
]

const PUBLISHER = exampleKeys(['a9'])[0]
const OTHER_PUBLISHER = exampleKeys(['ab'])[0]

function tagValue(event: EventTemplate, name: string): string {
  const value = event.tags.find(tag => tag[0] === name)?.[1]
  if (value === undefined) throw new Error(`missing ${name} tag`)
  return value
}

function ring(event: EventTemplate): string[] {
  const members = event.tags.find(tag => tag[0] === 'veil-ring')?.slice(1)
  if (members === undefined) throw new Error('missing veil-ring tag')
  return members
}

function createdAt(event: EventTemplate): number {
  if (event.created_at === undefined) throw new Error('missing created_at')
  return event.created_at
}

/** The key image is the third element of each veil-sig tag */
function keyImages(event: EventTemplate): string[] {
  return event.tags.filter(tag => tag[0] === 'veil-sig').map(tag => tag[2])
}

function codes(verification: { issues?: Array<{ code: string }> }): string[] {
  return (verification.issues ?? []).map(issue => issue.code)
}

function metricOf(profile: UseCaseProfile): string {
  return profile.metrics[0].name
}

function verifyUnder(event: EventTemplate, profile: UseCaseProfile, options: VerifyUseCaseProfileOptions = {}) {
  return verifyUseCaseProfile(event, profile, {
    acceptedCircleIds: [computeCircleId(ring(event))],
    now: createdAt(event),
    expectedSubject: tagValue(event, 'd'),
    ...options,
  })
}

/**
 * Members at the given indexes of a ring of the given keys sign the subject,
 * each with the metrics given or the profile's count of 1, under the
 * profile's own k, aggregated under the profile's bound unless told not to be.
 */
function countUnder(
  profile: UseCaseProfile,
  subject: string,
  ringBytes: string[],
  signers: number[],
  options: { metrics?: (signer: number) => Record<string, number>, bounds?: ContributionBounds | null, expiration?: number } = {},
): EventTemplate & { created_at: number } {
  const members = exampleKeys(ringBytes)
  const circle = createTrustCircle(members.map(member => member.pub))
  const namespace = profile.subjectTagValue
  if (namespace === undefined) throw new Error(`${profile.id} has no k`)
  const metric = metricOf(profile)
  const bound = profile.metrics[0].contribution
  if (bound === undefined) throw new Error(`${profile.id} has no bound on ${metric}`)
  const contributions = signers.map((index, signer) => contributeIdentifierAssertion(
    circle,
    subject,
    namespace,
    options.metrics?.(signer) ?? { [metric]: 1 },
    members[index].priv,
    memberIndex(circle, members[index].pub),
    { proofVersion: 'v2' },
  ))
  const bounds = options.bounds === null ? undefined : options.bounds ?? { [metric]: bound }
  return {
    ...aggregateIdentifierContributions(circle, subject, namespace, contributions, {
      proofVersion: 'v2',
      aggregate: 'sum',
      ...(bounds === undefined ? {} : { contributionBounds: bounds }),
      ...(options.expiration === undefined ? {} : { expiration: options.expiration }),
    }),
    created_at: exampleNow,
  }
}

/** The deployment policy each page shows, around the event's own circle and subject */
function pagePolicy(
  event: EventTemplate,
  profile: UseCaseProfile,
  page: Partial<CreateDeploymentPolicyOptions>,
  options: Partial<CreateDeploymentPolicyOptions> = {},
) {
  return createDeploymentPolicy(profile, {
    acceptedCircleIds: [computeCircleId(ring(event))],
    expectedSubject: tagValue(event, 'd'),
    metricPolicies: { [metricOf(profile)]: { required: true, min: 0, max: 100, integer: true } },
    ...page,
    ...options,
  })
}

const indexes = (count: number) => Array.from({ length: count }, (_, index) => index)

describe('liveness and canary profiles', () => {
  it.each(SETTINGS)('$id keeps its title, kind, subject tag, k, subject formats, aggregate, metrics and group', expected => {
    const profile = getUseCaseProfile(expected.id)
    if (profile === undefined) throw new Error(`no profile ${expected.id}`)

    expect({
      id: profile.id,
      title: profile.title,
      kind: profile.kind,
      subjectTag: profile.subjectTag,
      subjectTagValue: profile.subjectTagValue ?? null,
      subjectFormats: profile.subjectFormats,
      aggregate: profile.aggregate,
      metrics: profile.metrics.map(({ name, direction, contribution }) => ({ name, direction, contribution: contribution ?? null })),
      group: profile.group,
    }).toStrictEqual(expected)
  })

  it.each(SETTINGS)('$id asks for proof v2, three signers and a 300-second window', ({ id }) => {
    const profile = getUseCaseProfile(id)

    expect([profile?.status, profile?.proofVersion, profile?.minDistinctSigners, profile?.maxAgeSeconds])
      .toStrictEqual(['supported', 'v2', 3, 300])
  })

  it.each(SETTINGS)('$id passes the definition check with no warnings', ({ id }) => {
    const profile = getUseCaseProfile(id)
    if (profile === undefined) throw new Error(`no profile ${id}`)

    expect(validateUseCaseProfileDefinition(profile)).toStrictEqual({ valid: true, errors: [], warnings: [] })
  })

  it.each(MEANINGS)('$id states what its count means', ({ id, meaning }) => {
    expect(getUseCaseProfile(id)?.metrics[0]?.meaning).toBe(meaning)
  })
})

describe('liveness and canary profile controls', () => {
  it.each(ADDED_SHARED_CONTROLS)('a control added with these profiles is held word for word by $holders', ({ holders, control }) => {
    for (const { id } of SETTINGS) {
      const held = getUseCaseProfile(id)?.requiredControls ?? []
      const holds = held.some(item => item.risk === control.risk && item.control === control.control)
      expect(holds, id).toBe(holders.includes(id))
    }
  })

  it.each(SETTINGS)('$id holds the own-circle control word for word', ({ id }) => {
    expect(getUseCaseProfile(id)?.requiredControls).toContainEqual(OWN_CIRCLE)
  })

  it.each(SPECIFIC_CONTROLS)('$id holds its own controls word for word, $total controls in all', ({ id, total, controls }) => {
    const held = getUseCaseProfile(id)?.requiredControls ?? []

    for (const control of controls) expect(held).toContainEqual(control)
    expect(held).toHaveLength(total)
  })

  it.each(OWN_LIMITS)('$id holds its own limitations, and the common failure policy then its own, word for word', ({ id, limitations, failure }) => {
    const profile = getUseCaseProfile(id)

    expect(profile?.proofLimitations?.slice(-limitations.length)).toStrictEqual(limitations)
    expect(profile?.proofLimitations).toHaveLength(5 + limitations.length)
    expect(profile?.failurePolicy).toStrictEqual([...COMMON_FAILURE, failure])
  })

  it.each(OWN_CLAIMS)('$id holds the common proof claims, then its own two, word for word', ({ id, claims }) => {
    expect(getUseCaseProfile(id)?.proofClaims).toStrictEqual([...COMMON_CLAIMS, ...claims])
  })

  it.each(OWN_CLAIMS)('$id holds its recommended actions word for word', ({ id, actions }) => {
    expect(getUseCaseProfile(id)?.recommendedActions).toStrictEqual(actions)
  })
})

describe('liveness and canary examples', () => {
  it.each(EXAMPLES)('the $id example verifies under its own profile', ({ event, profile }) => {
    const verification = verifyUnder(event, profile)

    expect(verification.errors).toStrictEqual([])
    expect(verification.valid).toBe(true)
  })

  it.each(EXAMPLES)('the $id example signs fewer than its ring, and its count equals its signers', ({ event, profile, ringBytes }) => {
    const proof = verifyProof(event, { requireProofVersion: 'v2', requireAggregate: 'sum' })

    expect(proof.valid, proof.errors.join('; ')).toBe(true)
    expect(proof.circleSize).toBe(ringBytes.length)
    expect(proof.distinctSigners).toBeLessThan(proof.circleSize)
    expect(proof.subjectInRing).toBe(false)
    expect(Number(tagValue(event, metricOf(profile)))).toBe(proof.distinctSigners)
    expect(event.tags.find(tag => tag[0] === 'veil-threshold'))
      .toStrictEqual(['veil-threshold', String(proof.distinctSigners), String(proof.circleSize)])
  })

  it.each(EXAMPLES)('the $id example publishes its count metric and no other', ({ event, profile }) => {
    const metrics = event.tags.map(tag => tag[0]).filter(name => !['d', 'p', 'e', 'a', 'k'].includes(name) && !name.startsWith('veil-'))

    expect(metrics).toStrictEqual([metricOf(profile)])
  })

  it.each(EXAMPLES)('the $id example publishes under its profile\'s k', ({ event, profile }) => {
    expect(tagValue(event, 'k')).toBe(profile.subjectTagValue)
  })

  it.each(SUBJECT_FORMS)('the $id example subject is written in its page\'s form', ({ event, form, subject }) => {
    expect(tagValue(event, 'd')).toBe(subject)
    expect(subject).toMatch(form)
  })

  it('the dead-man example names the ISO week of its own date', () => {
    const date = new Date(createdAt(deadManAssertion) * 1000)
    const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + 4 - (date.getUTCDay() || 7)))
    const week = Math.ceil(((thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / DAY / 1000 + 1) / 7)

    expect(tagValue(deadManAssertion, 'd').split(':')[2]).toBe(`${thursday.getUTCFullYear()}-W${String(week).padStart(2, '0')}`)
  })

  it('dates each periodic example on the day its page\'s schedule publishes the count', () => {
    const day = (event: EventTemplate) => new Date(createdAt(event) * 1000).toISOString().slice(0, 10)

    // The fifth of the month attested for, a Wednesday in the week checked in for, the first of
    // the month after the month counted, and the fifteenth day of the quarter renewed for
    expect(day(canaryAssertion)).toBe('2026-05-05')
    expect(day(deadManAssertion)).toBe('2026-05-06')
    expect(new Date(createdAt(deadManAssertion) * 1000).getUTCDay()).toBe(3)
    expect(day(livenessAssertion)).toBe('2026-05-01')
    expect(day(confidenceAssertion)).toBe('2026-04-15')
  })

  it.each(EXAMPLES)('the $id example is turned away when the verifier expects another subject', ({ event, profile }) => {
    const subject = tagValue(event, 'd')
    const other = profile.id === 'emergency-pause-calls'
      ? subject.replace('payments.example', 'ledger.example')
      : subject.replace(/:[0-9a-f]{32}$/, `:${'0'.repeat(32)}`)
    const verification = verifyUnder(event, profile, { expectedSubject: other })

    expect(verification.valid).toBe(false)
    expect(codes(verification)).toContain('profile.subject_mismatch')
  })
})

describe('each liveness and canary count is exactly 1 per signer', () => {
  it.each(EXAMPLES)('the $id profile turns away a contribution of 0 or 2', ({ event, profile, ringBytes }) => {
    const metric = metricOf(profile)

    for (const last of [0, 2]) {
      const counted = countUnder(profile, tagValue(event, 'd'), ringBytes, [0, 1, 2], { metrics: signer => ({ [metric]: signer === 2 ? last : 1 }), bounds: null })
      const verification = verifyUnder(counted, profile)
      expect(verification.valid, `${profile.id} with ${last}`).toBe(false)
      expect(codes(verification), `${profile.id} with ${last}`).toContain('proof.contribution_out_of_bounds')
    }
  })

  it.each(EXAMPLES)('the $id profile turns away a signer who left the count out', ({ event, profile, ringBytes }) => {
    const metric = metricOf(profile)
    const other = metric === 'rank' ? 'reaction_cnt' : 'comment_cnt'
    const counted = countUnder(profile, tagValue(event, 'd'), ringBytes, [0, 1, 2, 3], { metrics: signer => (signer === 0 ? { [other]: 1 } : { [metric]: 1 }), bounds: null })
    const verification = verifyUnder(counted, profile, { knownMetrics: [other] })

    expect(verification.valid).toBe(false)
    expect(codes(verification)).toContain('proof.contribution_out_of_bounds')
  })

  it.each(EXAMPLES)('aggregating under the $id profile\'s bound refuses a contribution of 2', ({ event, profile, ringBytes }) => {
    const metric = metricOf(profile)

    expect(() => countUnder(profile, tagValue(event, 'd'), ringBytes, [0, 1, 2], { metrics: signer => ({ [metric]: signer === 2 ? 2 : 1 }) }))
      .toThrow('Contribution index 2')
  })

  it.each(EXAMPLES)('a bare verifyProof checks the $id bound only when passed it with the sum aggregate', ({ event, profile, ringBytes }) => {
    const metric = metricOf(profile)
    const bound = profile.metrics[0].contribution
    if (bound === undefined) throw new Error(`${profile.id} has no bound on ${metric}`)
    const heavy = countUnder(profile, tagValue(event, 'd'), ringBytes, [0, 1, 2], { metrics: signer => ({ [metric]: signer === 2 ? 2 : 1 }), bounds: null })

    expect(verifyProof(heavy, { requireProofVersion: 'v2', requireAggregate: 'sum' }).valid).toBe(true)
    expect(verifyProof(heavy, { requireProofVersion: 'v2', requireAggregate: 'sum', contributionBounds: { [metric]: bound } }).valid).toBe(false)
  })
})

describe('the deployment policy each page shows', () => {
  it.each(EXAMPLES)('the $id page\'s threshold accepts that many signers and refuses one fewer', ({ event, profile, ringBytes, page }) => {
    const threshold = page.minDistinctSigners ?? profile.minDistinctSigners
    const at = countUnder(profile, tagValue(event, 'd'), ringBytes, indexes(threshold))
    const below = countUnder(profile, tagValue(event, 'd'), ringBytes, indexes(threshold - 1))
    const accepted = verifyDeploymentPolicy(at, pagePolicy(at, profile, page), { now: exampleNow })
    const refused = verifyDeploymentPolicy(below, pagePolicy(below, profile, page), { now: exampleNow })

    expect(accepted.errors).toStrictEqual([])
    expect(accepted.decision).toBe('accept')
    expect(refused.decision).toBe('reject')
    expect(codes(refused)).toContain('proof.threshold_not_met')
  })

  it('the canary page\'s threshold is the size of the ring, so the example\'s three of five read as tripped', () => {
    const decision = verifyDeploymentPolicy(canaryAssertion, pagePolicy(canaryAssertion, THRESHOLD_WARRANT_CANARIES_PROFILE, { minDistinctSigners: 5 }), { now: createdAt(canaryAssertion) })

    expect(ring(canaryAssertion)).toHaveLength(5)
    expect(decision.decision).toBe('reject')
    expect(codes(decision)).toContain('proof.threshold_not_met')
    expect(verifyUnder(canaryAssertion, THRESHOLD_WARRANT_CANARIES_PROFILE).valid).toBe(true)
  })

  it.each(EXAMPLES.filter(example => example.id !== 'threshold-warrant-canaries'))('the $id example meets its page\'s policy', ({ event, profile, page }) => {
    const decision = verifyDeploymentPolicy(event, pagePolicy(event, profile, page, { rejectUnknownMetrics: true }), { now: createdAt(event) })

    expect(decision.errors).toStrictEqual([])
    expect(decision.decision).toBe('accept')
  })

  it('the confidence page\'s threshold raised by one, for a holder who may hold a ring key, needs five of the seven', () => {
    const four = countUnder(CONFIDENCE_RENEWALS_PROFILE, tagValue(confidenceAssertion, 'd'), EXAMPLES[3].ringBytes, indexes(4))
    const raised = { minDistinctSigners: 5, maxAgeSeconds: 94 * DAY }

    expect(verifyDeploymentPolicy(confidenceAssertion, pagePolicy(confidenceAssertion, CONFIDENCE_RENEWALS_PROFILE, raised), { now: createdAt(confidenceAssertion) }).decision).toBe('accept')
    expect(verifyDeploymentPolicy(four, pagePolicy(four, CONFIDENCE_RENEWALS_PROFILE, raised), { now: exampleNow }).decision).toBe('reject')
  })

  it.each(EXAMPLES)('the $id policy accepts the publisher it names and refuses another', ({ event, profile, ringBytes, page }) => {
    const full = countUnder(profile, tagValue(event, 'd'), ringBytes, indexes(page.minDistinctSigners ?? 3))
    const signed = signEvent(full, PUBLISHER.priv)
    const named = verifyDeploymentPolicy(signed, pagePolicy(full, profile, page, { acceptedPublishers: [PUBLISHER.pub] }), { now: exampleNow })
    const other = verifyDeploymentPolicy(signed, pagePolicy(full, profile, page, { acceptedPublishers: [OTHER_PUBLISHER.pub] }), { now: exampleNow })

    expect(named.errors).toStrictEqual([])
    expect(named.decision).toBe('accept')
    expect(other.decision).toBe('reject')
    expect(codes(other)).toContain('event.publisher_unaccepted')
  })

  it.each(EXAMPLES)('the $id policy that refuses unknown metrics must name the count metric in metricPolicies', ({ event, profile, ringBytes, page }) => {
    const full = countUnder(profile, tagValue(event, 'd'), ringBytes, indexes(page.minDistinctSigners ?? 3))
    const named = verifyDeploymentPolicy(full, pagePolicy(full, profile, page, { rejectUnknownMetrics: true }), { now: exampleNow })
    const alone = verifyDeploymentPolicy(full, pagePolicy(full, profile, page, { metricPolicies: {}, rejectUnknownMetrics: true }), { now: exampleNow })

    expect(named.decision).toBe('accept')
    expect(alone.decision).toBe('reject')
  })

  it.each(EXAMPLES)('the $id policy refuses a signed metric the profile does not list, unless metricPolicies names it', ({ event, profile, ringBytes, page }) => {
    const metric = metricOf(profile)
    const other = metric === 'rank' ? 'reaction_cnt' : 'comment_cnt'
    const extra = countUnder(profile, tagValue(event, 'd'), ringBytes, indexes(page.minDistinctSigners ?? 3), {
      metrics: signer => (signer === 0 ? { [metric]: 1, [other]: 1 } : { [metric]: 1 }),
    })
    const refused = verifyDeploymentPolicy(extra, pagePolicy(extra, profile, page), { now: exampleNow })
    const named = verifyDeploymentPolicy(extra, pagePolicy(extra, profile, page, {
      metricPolicies: { [metric]: { required: true, min: 0, max: 100, integer: true }, [other]: { min: 0, max: 100, integer: true } },
    }), { now: exampleNow })

    expect(refused.decision).toBe('reject')
    expect(codes(refused)).toContain('metric.unknown')
    expect(named.errors).toStrictEqual([])
    expect(named.decision).toBe('accept')
  })

  it.each(EXAMPLES)('the $id count goes stale after five minutes unless the policy raises maxAgeSeconds', ({ event, profile, ringBytes, page }) => {
    const full = countUnder(profile, tagValue(event, 'd'), ringBytes, indexes(page.minDistinctSigners ?? 3))
    const window = { minDistinctSigners: page.minDistinctSigners ?? 3 }
    const inWindow = verifyDeploymentPolicy(full, pagePolicy(full, profile, window), { now: exampleNow + 300 })
    const stale = verifyDeploymentPolicy(full, pagePolicy(full, profile, window), { now: exampleNow + 301 })

    expect(inWindow.decision).toBe('accept')
    expect(stale.decision).toBe('reject')
    expect(codes(stale)).toContain('assertion.stale')
    if (page.maxAgeSeconds !== undefined) {
      const atEnd = verifyDeploymentPolicy(full, pagePolicy(full, profile, page), { now: exampleNow + page.maxAgeSeconds })
      const after = verifyDeploymentPolicy(full, pagePolicy(full, profile, page), { now: exampleNow + page.maxAgeSeconds + 1 })
      expect(atEnd.decision).toBe('accept')
      expect(after.decision).toBe('reject')
    }
  })
})

describe('a periodic count and its period', () => {
  const PERIODIC_EXAMPLES = EXAMPLES.filter(example => PERIODIC.includes(example.id))

  it.each(PERIODIC_EXAMPLES)('the $id policy does not let an earlier period\'s count stand for the one pinned', ({ event, profile, ringBytes, page }) => {
    const subject = tagValue(event, 'd')
    const earlier = countUnder(profile, subject.replace(/:[0-9a-f]{32}$/, `:${'1'.repeat(32)}`), ringBytes, indexes(page.minDistinctSigners ?? 3))
    const decision = verifyDeploymentPolicy(earlier, pagePolicy(earlier, profile, page, { expectedSubject: subject }), { now: exampleNow })

    expect(decision.decision).toBe('reject')
    expect(codes(decision)).toContain('profile.subject_mismatch')
  })

  it.each(PERIODIC_EXAMPLES)('the $id policy refuses the period\'s subject signed by another period\'s ring', ({ event, profile, ringBytes, page }) => {
    const subject = tagValue(event, 'd')
    const otherRing = countUnder(profile, subject, ['81', '82', '83', '84', '85', '86', '87', '88'].slice(0, ringBytes.length), indexes(page.minDistinctSigners ?? 3))
    const decision = verifyDeploymentPolicy(otherRing, pagePolicy(event, profile, page), { now: exampleNow })

    expect(decision.decision).toBe('reject')
    expect(codes(decision)).toContain('circle.unaccepted')
  })

  it.each(PERIODIC_EXAMPLES)('the $id count holds its NIP-40 expiration only where the publisher is pinned', ({ event, profile, ringBytes, page }) => {
    const due = exampleNow + 7 * DAY
    const counted = countUnder(profile, tagValue(event, 'd'), ringBytes, indexes(page.minDistinctSigners ?? 3), { expiration: due })
    const published = signEvent(counted, PUBLISHER.priv)
    const stripped = signEvent({
      kind: published.kind,
      content: published.content,
      created_at: due + 10,
      tags: published.tags.filter(tag => tag[0] !== 'expiration'),
    }, OTHER_PUBLISHER.priv)
    const pinned = pagePolicy(counted, profile, page, { acceptedPublishers: [PUBLISHER.pub] })

    expect(verifyDeploymentPolicy(published, pinned, { now: due - 1 }).decision).toBe('accept')
    expect(codes(verifyDeploymentPolicy(published, pinned, { now: due }))).toContain('assertion.expired')
    expect(verifyDeploymentPolicy(stripped, pagePolicy(counted, profile, page), { now: due + 20 }).decision).toBe('accept')
    expect(codes(verifyDeploymentPolicy(stripped, pinned, { now: due + 20 }))).toContain('event.publisher_unaccepted')
  })

  it('the canary policy with the publisher pinned refuses a subset of a full count published by another key', () => {
    const { ringBytes, page } = EXAMPLES[0]
    const subject = tagValue(canaryAssertion, 'd')
    const subset = signEvent(countUnder(THRESHOLD_WARRANT_CANARIES_PROFILE, subject, ringBytes, [0, 1, 2, 3]), OTHER_PUBLISHER.priv)
    const decision = verifyDeploymentPolicy(subset, pagePolicy(subset, THRESHOLD_WARRANT_CANARIES_PROFILE, page, { acceptedPublishers: [PUBLISHER.pub] }), { now: exampleNow })

    expect(decision.decision).toBe('reject')
    expect(codes(decision)).toContain('event.publisher_unaccepted')
  })

  it.each(PERIODIC_EXAMPLES)('the $id profile gives one ring the same key images for one subject, and none in common for the next period or a fresh ring', ({ event, profile, ringBytes }) => {
    const subject = tagValue(event, 'd')
    const next = subject.replace(/:[0-9a-f]{32}$/, `:${'2'.repeat(32)}`)
    const first = countUnder(profile, subject, ringBytes, [0, 1, 2])
    const again = countUnder(profile, subject, ringBytes, [0, 1, 2])
    const nextPeriod = countUnder(profile, next, ringBytes, [0, 1, 2])
    const freshRing = countUnder(profile, next, ['91', '92', '93', '94', '95', '96'], [0, 1, 2])

    expect(keyImages(again)).toStrictEqual(keyImages(first))
    expect(keyImages(nextPeriod).filter(image => keyImages(first).includes(image))).toStrictEqual([])
    expect(keyImages(freshRing).filter(image => keyImages(first).includes(image))).toStrictEqual([])
  })

  it('lists the contributions in key-image order, whatever order they are passed in', () => {
    const members = exampleKeys(EXAMPLES[2].ringBytes)
    const circle = createTrustCircle(members.map(member => member.pub))
    const subject = tagValue(livenessAssertion, 'd')
    const namespace = CIRCLE_LIVENESS_PROFILE.subjectTagValue as string
    const contributions = [0, 2, 3, 5, 6].map(index => contributeIdentifierAssertion(
      circle, subject, namespace, { rank: 1 }, members[index].priv, memberIndex(circle, members[index].pub), { proofVersion: 'v2' },
    ))
    const listed = (given: typeof contributions) => keyImages(aggregateIdentifierContributions(circle, subject, namespace, given, { proofVersion: 'v2', aggregate: 'sum' }))

    expect(listed([...contributions].reverse())).toStrictEqual(listed(contributions))
    expect(listed(contributions)).toStrictEqual([...listed(contributions)].sort())
  })
})

describe('a canary verifier that records each month\'s ring and threshold from the schedule', () => {
  const { ringBytes, page } = EXAMPLES[0]
  const subject = tagValue(canaryAssertion, 'd')
  const recorded = { circleId: computeCircleId(ring(canaryAssertion)), threshold: ring(canaryAssertion).length }
  const decide = (event: EventTemplate) => verifyDeploymentPolicy(event, createDeploymentPolicy(THRESHOLD_WARRANT_CANARIES_PROFILE, {
    acceptedCircleIds: [recorded.circleId],
    expectedSubject: subject,
    metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
    ...page,
    minDistinctSigners: recorded.threshold,
  }), { now: exampleNow })

  it('accepts the recorded ring when every member attests', () => {
    const full = decide(countUnder(THRESHOLD_WARRANT_CANARIES_PROFILE, subject, ringBytes, [0, 1, 2, 3, 4]))

    expect(full.errors).toStrictEqual([])
    expect(full.decision).toBe('accept')
  })

  it('reads the recorded ring with one member silent as tripped', () => {
    const short = decide(countUnder(THRESHOLD_WARRANT_CANARIES_PROFILE, subject, ringBytes, [0, 1, 2, 3]))

    expect(short.decision).toBe('reject')
    expect(codes(short)).toContain('proof.threshold_not_met')
  })

  it('refuses the month\'s subject from a ring of four drawn from the recorded five', () => {
    const dropped = decide(countUnder(THRESHOLD_WARRANT_CANARIES_PROFILE, subject, ringBytes.slice(0, 4), [0, 1, 2, 3]))

    expect(dropped.decision).toBe('reject')
    expect(codes(dropped)).toContain('circle.unaccepted')
  })

  it('refuses the month\'s subject from a ring of five that differs from the recorded one by one key', () => {
    const otherFive = [...ringBytes.slice(0, 4), '3f']
    const differing = decide(countUnder(THRESHOLD_WARRANT_CANARIES_PROFILE, subject, otherFive, [0, 1, 2, 3, 4]))

    expect(differing.decision).toBe('reject')
    expect(codes(differing)).toContain('circle.unaccepted')
  })
})

describe('a pause call checked as the page describes', () => {
  const WINDOW = 30 * 60
  /** As much as the verifier allows a created_at ahead of its clock */
  const AHEAD = 60
  const { ringBytes, page } = EXAMPLES[4]
  const council = computeCircleId(ring(pauseAssertion))

  /** The guard the page describes: read d, check the system and the minute, refuse a call acted on, then pin */
  function guard(acted: Set<string>, event: EventTemplate, now: number): string {
    const subject = tagValue(event, 'd')
    const parts = /^pause:([a-z0-9.-]+):(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})Z$/.exec(subject)
    if (parts === null || parts[1] !== 'payments.example') return 'not this system'
    const minute = Date.UTC(Number(parts[2]), Number(parts[3]) - 1, Number(parts[4]), Number(parts[5]), Number(parts[6])) / 1000
    // Written back from the time it parses to, a minute such as T1590Z or 20260431 differs from itself
    if (`${new Date(minute * 1000).toISOString().slice(0, 16).replace(/[-:]/g, '')}Z` !== subject.split(':')[2]) return 'not a minute'
    if (minute > now + AHEAD || minute < now - WINDOW) return 'outside the window'
    if (acted.has(subject)) return 'acted on'
    const decision = verifyDeploymentPolicy(event, createDeploymentPolicy(EMERGENCY_PAUSE_CALLS_PROFILE, {
      acceptedCircleIds: [council],
      acceptedPublishers: [PUBLISHER.pub],
      expectedSubject: subject,
      ...page,
    }), { now })
    if (decision.decision !== 'accept') return [...new Set(codes(decision))].join(',')
    acted.add(subject)
    return 'pause'
  }

  const callAt = (minute: string, signers: number[], key = PUBLISHER.priv) =>
    signEvent(countUnder(EMERGENCY_PAUSE_CALLS_PROFILE, `pause:payments.example:${minute}`, ringBytes, signers), key)

  it('pauses once on the example call and refuses it after that', () => {
    const acted = new Set<string>()
    const call = signEvent(pauseAssertion, PUBLISHER.priv)

    expect(guard(acted, call, exampleNow)).toBe('pause')
    expect(guard(acted, call, exampleNow + 10)).toBe('acted on')
  })

  it('refuses a call whose minute is outside the window, ahead of the clock, or on another system', () => {
    const acted = new Set<string>()
    const elsewhere = signEvent(countUnder(EMERGENCY_PAUSE_CALLS_PROFILE, 'pause:ledger.example:20260505T1650Z', ringBytes, [0, 1, 2, 3]), PUBLISHER.priv)

    expect(guard(acted, callAt('20260505T1530Z', [0, 1, 2, 3]), exampleNow)).toBe('outside the window')
    expect(guard(acted, callAt('20260505T1700Z', [0, 1, 2, 3]), exampleNow)).toBe('outside the window')
    expect(guard(acted, elsewhere, exampleNow)).toBe('not this system')
  })

  it('refuses a minute written as another minute', () => {
    const acted = new Set<string>()

    expect(guard(acted, callAt('20260505T1590Z', [0, 1, 2, 3]), exampleNow)).toBe('not a minute')
    expect(guard(acted, callAt('20260431T1650Z', [0, 1, 2, 3]), Date.UTC(2026, 4, 1, 16, 53, 20) / 1000)).toBe('not a minute')
    expect(guard(acted, callAt('20260505T1630Z', [0, 1, 2, 3]), exampleNow)).toBe('pause')
  })

  it('acts on a call signed before its minute, once the minute is in its window', () => {
    const later = Date.UTC(2026, 4, 5, 18, 0, 30) / 1000
    const signedEarly = signEvent({ ...countUnder(EMERGENCY_PAUSE_CALLS_PROFILE, 'pause:payments.example:20260505T1800Z', ringBytes, [0, 1, 2, 3]), created_at: later }, PUBLISHER.priv)

    expect(guard(new Set<string>(), signedEarly, later)).toBe('pause')
  })

  it('allows a call whose minute is up to 60 seconds ahead of its clock, and no more', () => {
    const acted = new Set<string>()
    // 16:54:00 is 30 seconds ahead of 16:53:30, and 16:55:00 is 61 seconds ahead of 16:53:59
    const thirtyBehind = Date.UTC(2026, 4, 5, 16, 53, 30) / 1000
    const sixtyOneBehind = Date.UTC(2026, 4, 5, 16, 53, 59) / 1000

    expect(guard(acted, callAt('20260505T1654Z', [0, 1, 2, 3]), thirtyBehind)).toBe('pause')
    expect(guard(acted, callAt('20260505T1655Z', [0, 1, 2, 3]), sixtyOneBehind)).toBe('outside the window')
  })

  it('refuses a call below the threshold, from another publisher, or published more than five minutes before', () => {
    const acted = new Set<string>()
    const stale = signEvent({ ...countUnder(EMERGENCY_PAUSE_CALLS_PROFILE, 'pause:payments.example:20260505T1645Z', ringBytes, [0, 1, 2, 3]), created_at: exampleNow - 400 }, PUBLISHER.priv)

    expect(guard(acted, callAt('20260505T1651Z', [0, 1, 2]), exampleNow)).toContain('proof.threshold_not_met')
    expect(guard(acted, callAt('20260505T1652Z', [0, 1, 2, 3], OTHER_PUBLISHER.priv), exampleNow)).toContain('event.publisher_unaccepted')
    expect(guard(acted, stale, exampleNow)).toContain('assertion.stale')
  })
})
