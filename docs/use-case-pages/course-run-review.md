# Courses and teachers

Use this when the cohort of one run of a course wants to score how it was
taught and marked, without the proof showing which member gave which score.
The teacher marks the cohort and writes its references, and knows how it
treated each member, so most of this page is about what the proof cannot hide.

## Fit

- Status: supported today, for a course run whose teacher or school publishes
  a calendar for it.
- NIP-85 kind: 30384 addressable event assertion.
- Subject: the address of the NIP-52 calendar (kind 31924) published for one
  run of the course, `31924:<publisher-pubkey>:<d-tag>`.
- Canonical helper: `canonicalAddressSubject`.
- Helpers: `contributeAddressableAssertion`,
  `aggregateAddressableContributions`.
- Proof version: v2.
- Metric: `rank` in coarse steps, aggregated by median: 100 taught as described
  and marked consistently, 50 fell short in its teaching or its marking, 0 not
  taught as described or not marked consistently.
- Threshold: three distinct signers.

No NIP defines a course record. NIP-52 defines a calendar (kind 31924) as a
collection of calendar events that a user can make for a purpose of their own,
and a calendar for one run of a course, listing its sessions, is a record the
teacher or the school publishes for that run. This page scores that record.
Its score is about one run, as taught and marked, not about the teacher as a
person.

This page does not cover supervisors. One-to-one supervision, or a group of a
few students, makes a ring of the few people the supervisor knows best, and no
ring of them can hide who scored.

## Subject design

- Build the subject with `canonicalAddressSubject(31924, publisherPubkey,
  dTag)`. It lower-cases and checks the pubkey, and trims the `d` tag without
  changing its case, so copy the `d` tag from the calendar as published. Pin
  the exact address as `expectedSubject`: the profile's address format accepts
  an address of any kind.
- Name the run only by that calendar. Where the teacher publishes it, it is an
  identifier the teacher published. A calendar the school publishes names the
  school's key, and the score is of the run as the school ran it. Do not score
  a teacher by a name, or by a record someone else published about them.
- The calendar is replaceable: its publisher can change it without changing the
  address. Record the event id of the revision the cohort scored, and treat a
  later revision as unscored. Keep a copy of the scored revision, as relays may
  drop an old one, and ask more than one relay for the current one. A revision
  pins the calendar and its list of sessions, not the session events it lists:
  each is an addressable record its publisher can change.
- One run, one calendar, one subject. Score each run as its own.
- The ring is formed for this run's cohort. A curator the cohort trusts, such
  as its elected representatives, and not the teacher or the school, checks
  each member's enrolment and admits a fresh random key used in this ring only.
  Accept only the circle formed for this run, in a deployment policy for this
  address.
- The verifier sets no signature aside for an address subject. It does not look
  for the calendar's publisher among the ring keys, though the builders let
  that publisher score their own calendar, and it cannot tell when a ring key
  belongs to a marker or a teaching assistant. Keep everyone who teaches or
  marks the run out of the ring. Where the curator cannot be sure, raise
  `minDistinctSigners` by one for each ring key that may be theirs. With one
  such key and the threshold raised to four, a ring of six leaves one member
  besides that key who has not scored: keep it well above that.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Name the publisher in the deployment policy's
  `acceptedPublishers`.

## What the teacher can tell

The teacher knows the cohort, and how it taught and marked each member. It
also holds the marks and writes the references. It follows that:

- A ring formed for the cohort is a list of the members who enrolled. With
  keys used in this ring only, it shows how many enrolled, not who, but the
  teacher knows who could have.
- A score from a small cohort points at its members.
- Coarse steps hide a value only from those who do not know the facts behind
  it. The teacher can match a 0 to a member whose work it marked down, or
  whose complaint it turned away.
- A score from every member of the ring shows that each took part, and a
  collector that sees who sends each score knows who gave it.
- A ring key is a receipt: it shows whether its holder scored and what they
  gave, so a teacher that can press members to show their keys can find who
  scored. Nobody can check that a key was destroyed, and a key derived from one
  the member keeps can be derived again.

So collect scores only once the run's marks are final, publish nothing until
the ring is well above the threshold, collect over a channel that does not show
the sender, and treat every value as visible to the teacher. Waiting for final
marks protects the marks, not the references, which the teacher may write long
after the run ends. Have each member score with a fresh random key for the
round, not one derived from a key they keep, and destroy it once the scores are
collected. That protects those who scored only while those who did not score
destroy theirs too: a member who keeps a key can clear themselves, which
narrows down the rest.

## What to publish

- A kind 30384 assertion created with `aggregateAddressableContributions`, with
  the calendar's address in `d` and `a`.
- A `rank` in the coarse steps above, stated before anyone scores. Collectors
  refuse any rank but 0, 50, or 100, and a contribution that carries any other
  metric. Every value is public and the profile's bound checks only the range,
  so a rank between the steps, such as 37, or a second metric can single out
  its author, and shows a subject that told a member which value to give
  whether they gave it. With an even number of scores the median can fall
  between two steps: 100, 100, 50, and 0 publish 75.
- The score is the cohort's opinion, not a finding about the teaching or the
  marking. Hand it to the school's or the cohort's own review, and publish it
  on public relays only where that review decides to.
- Publish under a key used for this profile only. A NIP-85 assertion is
  addressed by its kind, its publisher, and its `d` tag, so one publisher's
  scores of the same calendar under two profiles would replace one another.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a score should stand. A NIP-40 `expiration` bounds a score's life
  only while the publisher is named in `acceptedPublishers`, as the circle does
  not sign the tag.
- The reviewed revision's event id in the circle's published review record.
  An outside verifier reads it there, or from the assertion's `content` under
  a publisher pinned in `acceptedPublishers`, where it is the publisher's claim
  and not the circle's.
- No marks, no names, and no account of what happened in the assertion.

## Implementation recipe

1. The cohort's representatives form a ring for the run: they check each
   member's enrolment and admit a fresh random key used in this ring only,
   leaving out everyone who teaches or marks the run.
2. Once the run's marks are final, a member contributes one coarse score with
   `contributeAddressableAssertion`, over a channel that does not show the
   sender. The collector refuses any rank but 0, 50, or 100.
3. Once the ring is well above the threshold, the publisher aggregates with
   proof v2 and
   `contributionBounds: { rank: COURSE_RUN_REVIEW_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, records the calendar revision scored, and hands the assertion to the
   review.
4. The review decides whether to publish, and gives the teacher or the school a
   route to answer.
5. A student's app verifies the assertion under a deployment policy for that
   address, then fetches the current calendar and checks its event id is the
   one the cohort scored before showing the score beside the answer.
   `fetchAddressableEventFromRelay()` returns the newest revision a relay sends
   for the address: check its signature with `verifySignedEvent()` before
   comparing ids, and ask more than one relay.

## Worked example

The teacher's key in this example is a stand-in, which is why the example can
go to a public relay. A real score stays with the review until it decides to
publish.

<!-- use-case-example: course-run-review -->

## Deployment policy

A verifier names the run's circle, the publisher, the calendar's address, how
long a score stands, and the one metric it accepts:

```ts
const policy = createDeploymentPolicy(COURSE_RUN_REVIEW_PROFILE, {
  acceptedCircleIds: [cohortCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: canonicalAddressSubject(31924, calendarPublisherPubkey, dTag),
  maxAgeSeconds: 365 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

`rejectUnknownMetrics: true` refuses every metric that `metricPolicies` does not
name, so `rank` must be named there: set alone, it refuses the profile's own
metric too. The profile verifier refuses an assertion that holds a signed metric
the profile does not list, unless `metricPolicies` names it, whether or not the
switch is set. Each round uses fresh ring keys, so the next round's ring is a
new circle: name it in `acceptedCircleIds` when its scores are published.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30384, with `d` and `a` equal to the run's calendar address.
- The circle is the one formed for this run, and the assertion came from the
  publisher named in `acceptedPublishers`.
- The signers meet the threshold. The verifier sets nothing aside for an
  address subject.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks a rank. Aggregate with the same bound, which refuses
  such a contribution, naming its index, before anything is published. The
  bound checks only the range, not the steps. A bare `verifyProof` checks it
  only when passed the same `contributionBounds`.
- The current calendar is the revision the cohort scored, or the score is shown
  as one of an earlier revision. Fetch the current calendar from more than one
  relay, and check its signature with `verifySignedEvent()` before comparing
  ids.

## What this proves

- Distinct members of the ring formed for the run's cohort scored the same
  calendar address.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds each contribution to kind 30384 and the `a` subject hint.

## What not to claim

- Do not claim the course was taught or marked well or badly. The score is the
  cohort's opinion.
- Do not claim anything about the teacher as a person, or about another run.
- Do not claim the members who scored were enrolled. That rests on the curator
  who admitted their keys.
- Do not claim the teacher cannot tell who scored. It knows the cohort and how
  it taught and marked each member, so a score from a small cohort points at
  its members, and it can match a low value to a member it marked down.
- Do not claim the proof hides who took part when every member of the ring
  scores, or from a collector that sees who sends each score.

## Personal data and appeal

Where the teacher publishes the calendar, the subject carries the teacher's
key, so a score of the run is personal data about the teacher, and a low score
can read as an accusation. Keep the evidence behind a score, and any appeal,
in the school's or the cohort's own review, give the teacher a route to answer
a score there, and publish on public relays only where that review decides to.
A score does not replace a complaint or an appeal against a mark.

## Failure handling

- Reject assertions about another address, from another run's circle or an
  unknown one, below the threshold, from an unnamed publisher, or stale.
- Show a score of an earlier revision of the calendar as such.
- Treat a low score as a reason to review the run, not as a finding.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score names a run and, through the calendar, its teacher, and can read as an accusation. | Present it as the cohort's opinion, keep evidence and appeal in a governed process, publish on public relays only where that process decides to, and give the teacher a route to respond. |
| The teacher knows the cohort, holds its marks, and writes its references. | Collect only once marks are final, publish only once the ring is well above the threshold, treat every value as visible to the teacher, and leave out one-to-one supervision and small groups. |
| A ring key is a receipt: it shows whether its holder scored and what they gave. Nobody can check that a key was destroyed, and a key derived from one the member keeps can be derived again. | Have each member score with a fresh random key for each round and destroy it once the scores are collected, which protects those who scored only while those who did not destroy theirs too. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a key as retaliation. |
| A ring formed for one run lists the members who enrolled. | Accept only the circle formed for this run, with keys used in that ring only. |
| The verifier sets no signature aside for an address subject: it does not look for the calendar's publisher in the ring, and cannot tell a marker's key. | Have a curator the cohort trusts admit keys, keep everyone who teaches or marks out, and raise `minDistinctSigners` by one for each ring key that may be theirs. |
| The calendar can change after the run is scored, a revision pins its list of sessions but not the session events, and the address format accepts any kind. | Pin the exact 31924 address, record the revision scored, keep a copy, ask more than one relay for the current one, and treat a later revision as unscored. |
| Every value is public, and the bound checks only the range, so a second metric or a rank between the steps can single out its author. | Refuse any metric but `rank` and any rank but 0, 50, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A score goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| A score from every member shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Who curates the ring, and how does it check enrolment without telling the
  teacher who enrolled?
- How large must a cohort be before its run is scored at all?
- How long after marks are final are scores collected, and for how long does a
  score stand?
- Who decides whether a score is published, and how does the teacher answer?
