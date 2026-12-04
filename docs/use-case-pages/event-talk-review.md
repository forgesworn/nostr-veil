# Events and talks

Use this when the people who held tickets for an event want to score how it
was run, or how a talk at it was given, without the proof showing which of
them gave which score. The organiser knows who bought tickets, and in a small
scene everyone knows everyone, so most of this page is about what the proof
cannot hide.

## Fit

- Status: supported today, for an event or a talk with a NIP-52 calendar
  event.
- NIP-85 kind: 30384 addressable event assertion.
- Subject: the address of the NIP-52 calendar event, time-based (kind 31923)
  or date-based (kind 31922): `31923:<publisher-pubkey>:<d-tag>`.
- Canonical helper: `canonicalAddressSubject`.
- Helpers: `contributeAddressableAssertion`,
  `aggregateAddressableContributions`.
- Proof version: v2.
- Metric: `rank` in coarse steps, aggregated by median: 100 run as described,
  50 fell short in places, 0 not as described.
- Threshold: three distinct signers.

An event is scored by the calendar event its organiser publishes. A talk is
scored by a calendar event its speaker publishes for it. A speaker is a person,
and a session record the organiser publishes is not an identifier the speaker
published, so this page does not score a talk by the organiser's record of it,
or a speaker who has published none. Each score is about one event or one talk,
not about the organiser or the speaker as a person.

## Subject design

- Build the subject with `canonicalAddressSubject(31923, publisherPubkey,
  dTag)`, or with `31922` for a date-based event. It lower-cases and checks the
  pubkey, and trims the `d` tag without changing its case, so copy the `d` tag
  from the calendar event as published. Pin the exact address as
  `expectedSubject`: the profile's address format accepts an address of any
  kind.
- The calendar event is replaceable: its publisher can change the time, the
  place, or the programme without changing the address. Record the event id of
  the revision the attendees scored, and treat a later revision as unscored.
  Keep a copy of the scored revision, as relays may drop an old one, and ask
  more than one relay for the current one.
- The ring is formed for this event's ticket holders, or for a talk's audience.
  A curator other than the organiser checks each member's ticket and admits a
  fresh random key used in this ring only. Accept only the circle formed for
  this event or this talk, in a deployment policy for its address.
- The verifier sets no signature aside for an address subject. It does not look
  for the calendar event's publisher, the organiser of an event or the speaker
  of a talk, among the ring keys, though the builders let that publisher score
  their own calendar event, and it cannot tell when a ring key belongs to
  anyone else who ran the event, such as the organiser's crew. Keep the
  organiser and its crew out of an event's ring, and the speaker out of their
  talk's. Where the curator cannot be sure, raise `minDistinctSigners` by one
  for each ring key that may be theirs. With one such key and the threshold
  raised to four, a ring of six leaves one member besides that key who has not
  scored: keep it well above that.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Name the publisher in the deployment policy's
  `acceptedPublishers`.

## What the organiser and the speaker can tell

The organiser knows who bought tickets, and whom it dealt with: who asked for a
refund, who complained, who needed access arranged. A NIP-52 RSVP (kind 31925)
is signed by the person who sends it, so anyone who reads it knows who meant to
go. A speaker at a small session can know its audience. It follows that:

- A ring formed for one event is a list of the ticket holders who enrolled.
  With keys used in this ring only, it shows how many enrolled, not who, but
  the organiser knows who could have.
- A score from a few attendees points at those few, and a small scene keeps
  long memories.
- Coarse steps hide a value only from those who do not know the facts behind
  it. The organiser can match a 0 to the attendee whose complaint it turned
  away.
- A score from every member of the ring shows that each took part, and a
  collector that sees who sends each score knows who gave it.
- A ring key is a receipt: it shows whether its holder scored and what they
  gave, so an organiser that can press members to show their keys can find who
  scored. Nobody can check that a key was destroyed, and a key derived from one
  the member keeps can be derived again.

So publish nothing until the ring is well above the threshold, collect scores
over a channel that does not show the sender, and treat every value as visible
to the organiser and the speaker. Have each member score with a fresh random
key for the round, not one derived from a key they keep, and destroy it once
the scores are collected. That protects those who scored only while those who
did not score destroy theirs too: a member who keeps a key can clear
themselves, which narrows down the rest.

## What to publish

- A kind 30384 assertion created with `aggregateAddressableContributions`, with
  the calendar event's address in `d` and `a`.
- A `rank` in the coarse steps above, stated before anyone scores. Collectors
  refuse any rank but 0, 50, or 100, and a contribution that carries any other
  metric. Every value is public and the profile's bound checks only the range,
  so a rank between the steps, such as 37, or a second metric can single out
  its author, and shows a subject that told a member which value to give
  whether they gave it. With an even number of scores the median can fall
  between two steps: 100, 100, 50, and 0 publish 75.
- The score is the attendees' opinion, not a finding about the organiser or
  the speaker. Hand it to the process the community runs for its events, and
  publish it on public relays only where that process decides to.
- Publish under a key used for this profile only. A NIP-85 assertion is
  addressed by its kind, its publisher, and its `d` tag, so one publisher's
  scores of the same calendar event under two profiles would replace one
  another.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a score should stand. A NIP-40 `expiration` bounds a score's life
  only while the publisher is named in `acceptedPublishers`, as the circle does
  not sign the tag.
- The reviewed revision's event id in the circle's published review record.
  An outside verifier reads it there, or from the assertion's `content` under
  a publisher pinned in `acceptedPublishers`, where it is the publisher's claim
  and not the circle's.
- No names, no account of what happened, and no location in the assertion.

## Implementation recipe

1. A curator other than the organiser forms a ring for the event, or for a
   talk: it checks each member's ticket and admits a fresh random key used in
   this ring only, leaving out the organiser, its crew, and a talk's speaker.
2. After the event, a member contributes one coarse score with
   `contributeAddressableAssertion`, over a channel that does not show the
   sender. The collector refuses any rank but 0, 50, or 100.
3. Once the ring is well above the threshold, the publisher aggregates with
   proof v2 and
   `contributionBounds: { rank: EVENT_TALK_REVIEW_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, records the revision scored, and hands the assertion to the
   community's process.
4. That process decides whether to publish, and gives the organiser or the
   speaker a route to answer.
5. An attendee's app verifies the assertion under a deployment policy for that
   address, then fetches the current calendar event and checks its event id is
   the one the attendees scored before showing the score beside the answer.
   `fetchAddressableEventFromRelay()` returns the newest revision a relay sends
   for the address: check its signature with `verifySignedEvent()` before
   comparing ids, and ask more than one relay.

## Worked example

The organiser's key in this example is a stand-in, which is why the example can
go to a public relay. A real score stays with the community's process until it
decides to publish.

<!-- use-case-example: event-talk-review -->

## Deployment policy

A verifier names the event's circle, the publisher, the calendar event's
address, how long a score stands, and the one metric it accepts:

```ts
const policy = createDeploymentPolicy(EVENT_TALK_REVIEW_PROFILE, {
  acceptedCircleIds: [ticketHolderCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: canonicalAddressSubject(31923, organiserPubkey, dTag),
  maxAgeSeconds: 180 * 24 * 60 * 60,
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
- Kind 30384, with `d` and `a` equal to the calendar event's address.
- The circle is the one formed for this event or this talk, and the assertion
  came from the publisher named in `acceptedPublishers`.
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
- The current calendar event is the revision the attendees scored, or the score
  is shown as one of an earlier revision. Fetch the current calendar event from
  more than one relay, and check its signature with `verifySignedEvent()`
  before comparing ids.

## What this proves

- Distinct members of the ring formed for the event's ticket holders, or a
  talk's audience, scored the same calendar event address.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds each contribution to kind 30384 and the `a` subject hint.

## What not to claim

- Do not claim the event was run, or the talk given, well or badly. The score
  is the attendees' opinion.
- Do not claim anything about the organiser or the speaker as a person, or
  about their other events.
- Do not claim the members who scored attended. That rests on the curator who
  admitted their keys.
- Do not claim the organiser cannot tell who scored. It knows who bought
  tickets and whom it dealt with, so a score from a few points at those few,
  and it can match a low value to an attendee whose complaint it turned away.
- Do not claim the proof hides who took part when every member of the ring
  scores, or from a collector that sees who sends each score.

## Personal data and appeal

The subject carries the key of whoever published the calendar event. Where that
is a person, an organiser or a speaker, a score of the event or the talk is
personal data about them, and a low score can read as an accusation. Keep the
evidence behind a score, and any appeal, in the community's own process, give
the organiser or the speaker a route to answer a score there, and publish on
public relays only where that process decides to. Conduct at an event is a
matter for its code of conduct, not for this score: see
[misconduct reports](./misconduct-reports-threshold.md).

## Failure handling

- Reject assertions about another address, from another event's circle or an
  unknown one, below the threshold, from an unnamed publisher, or stale.
- Show a score of an earlier revision of the calendar event as such.
- Treat a low score as a reason to ask the organiser or the speaker about it,
  not as a finding.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score names an event or a talk and, through its calendar event, a person, and can read as an accusation. | Present it as the attendees' opinion, keep evidence and appeal in a governed process, publish on public relays only where that process decides to, and give the organiser or the speaker a route to respond. |
| The organiser knows who bought tickets, and a speaker can know a small audience. | Publish only once the ring is well above the threshold, and treat every value as visible to them. |
| A ring key is a receipt: it shows whether its holder scored and what they gave. Nobody can check that a key was destroyed, and a key derived from one the member keeps can be derived again. | Have each member score with a fresh random key for each round and destroy it once the scores are collected, which protects those who scored only while those who did not destroy theirs too. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a key as retaliation. |
| A talk's score names its speaker. | Score a talk only by a calendar event its speaker publishes, never by the organiser's record of the session. |
| A ring formed for one event lists the ticket holders who enrolled. | Accept only the circle formed for this event or talk, with keys used in that ring only. |
| The verifier sets no signature aside for an address subject: it does not look for the calendar event's publisher in the ring, and cannot tell the key of anyone else who ran the event. | Have a curator other than the organiser admit keys, keep the organiser, its crew, and a talk's speaker out, and raise `minDistinctSigners` by one for each ring key that may be theirs. |
| The calendar event can change after it is scored, and the address format accepts any kind. | Pin the exact 31922 or 31923 address, record the revision scored, keep a copy, ask more than one relay for the current one, and treat a later revision as unscored. |
| Every value is public, and the bound checks only the range, so a second metric or a rank between the steps can single out its author. | Refuse any metric but `rank` and any rank but 0, 50, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A score goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| A score from every member shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Who curates the ring, and how does it check a ticket without telling the
  organiser who enrolled?
- Are talks scored at all, and only those whose speakers publish their own
  calendar event?
- How large must an audience be before its event or talk is scored?
- How long does a score stand, and who decides whether it is published?
