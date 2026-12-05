# Threshold warrant canaries

Use this when an organisation wants to show, each month, that the staff who
would know of a certain kind of order, such as a demand for users' data that
comes with a bar on saying so, have attested that they know of none, and wants
the canary to trip when any one of them stops attesting, without the proof
showing which. A canary shows only what members signed, so read what it cannot
show first.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion, with `k = 40011`.
- Subject: one organisation's canary for one month, as
  `canary:<organisation id>:<YYYY-MM>:<opening value>`.
- Canonical helper: none. Copy the subject from the curator's announcement when
  the month opens.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `rank` as an attestation. A member who knows of no order of the kind
  the canary names contributes exactly 1, so the published `rank` is the number
  of attestations and equals `distinctSigners`. Refuse a contribution that
  carries any other metric when collecting. The profile verifier refuses an
  assertion that holds one, as it refuses any signed metric the profile does
  not list unless the deployment policy names it in `metricPolicies`.
- Threshold: three distinct signers in the profile. A deployment sets it to the
  size of the month's ring, as below.

This is not a [co-signed statement](./co-signed-advisories-statements.md),
where a body stands behind one event once, nor a
[misconduct report](./misconduct-reports-threshold.md), which surfaces once
enough members have flagged a person. A canary repeats every month under a new
subject, and its message is the count that stops reaching the threshold: it
trips on silence, not on a signature.

Of the other liveness pages, a [dead-man quorum](./dead-man-quorums.md) trips
only once too few trustees check in for its arrangement to act,
[circle liveness](./circle-liveness.md) is a count to read rather than a trip,
a [confidence renewal](./confidence-renewals.md) lapses below a body's own
rule, and an [emergency pause call](./emergency-pause-calls.md) counts one call
rather than a period.

The `k` value is `40011`, a nostr-veil profile namespace from its block of
40000 upwards, with no meaning outside this profile. No kind in the NIPs
registry names a warrant canary, and NIP-73 has no type for an organisation's
attestations by month. No other built-in profile uses `40011`, and proof v2
binds `k`.

## What a canary can show

- A canary shows only what members signed. It does not show that no order was
  served. Whoever serves an order knows whom it served, and can make a member
  keep attesting, or watch them attest: a ring signature hides which member
  signed, not whether a member was made to sign.
- Whether a canary may lawfully be kept up, or let lapse, once an order is
  served depends on the law that applies to the organisation and its staff.
- A count shows how many members attested, not who. A count below the size of
  the ring shows that someone stopped, and anyone who knows who was away can
  point at them. Whoever holds a member's key can check from the key images
  whether that member attested.
- Anyone or anything holding a member's key can sign with it, so a count shows
  that keys signed, not that people did.
- A live canary speaks for the days its attestations were open. Under the
  example schedule below, an order served on the fifth of a month first shows
  when the next month's count is due, on the sixth of the next, up to 32 days
  later.
- A contribution signs no time. The subject ends with an opening value that the
  curator publishes only once the month opens, so a member cannot sign a later
  month's subject before the curator releases its value. That the value was kept
  back until the month opened is the curator's promise, which a verifier cannot
  check.

## The trip point

- Alive: the verifier holds, from the publisher named in `acceptedPublishers`,
  a count for the latest month whose count is due, under that month's subject
  and from that month's ring, which meets the deployment's threshold, is fresh
  under its window, and has not expired.
- Tripped: anything else, whether the count is short, stale, expired, from
  another circle or publisher, or missing.
- Set `minDistinctSigners` in the deployment policy to the size of the month's
  ring. Then any one member who stops attesting trips the canary, which is the
  only setting under which it is a canary for every member. It costs false
  trips: a member who is away, ill, or has lost their key trips it too. So read
  a trip as a reason to ask, not as a finding.
- Take each month's circle id and threshold from the run's schedule, recorded
  when it is published, never from the ring in hand, and read any change to a
  month's ring or threshold as a trip to ask about, whatever reason is given, a
  new run of rings included. Once the ask is answered, take up a new run by
  recording its schedule as the new record.
- Under a threshold below the size of the ring, the canary trips only once
  enough members stop attesting to take the count below it. One member's
  silence then cannot trip it, so it is not a canary for that member, only for
  an order that many members learn of.
- The profile's own threshold is three, so a bare profile check passes three
  attestations from a ring of five. The trip point is in the deployment policy,
  not in the profile.
- The ring needs at least three members, the profile's threshold, and holds at
  most 25 on a relay that takes events of up to 64 KiB, as below. A member who
  stops attesting hides only among the ring, so use as many of the staff who
  would know as can attest each month, up to that limit.
- The collector publishes the month's count once, after attestations close,
  where at least three members attested. A published short count shows how
  many stopped. A circle that would rather show less publishes nothing below
  its threshold, which trips the canary just the same.

## Subject design

- Build the subject as `canary:<organisation id>:<YYYY-MM>:<opening value>`.
  The organisation id is a name for the organisation under a domain it holds,
  in lower case, such as `mailhost.example`, with no colon. The month is the
  UTC month in which members attest. The opening value is 32 lower-case hex
  characters that the curator draws at random and publishes, signed by its key,
  only once the month opens.
- Members copy the whole subject from the curator's announcement. Without the
  opening value a member could sign next month's subject today, and the count
  would not show that its signers attested during the month.
- Each month is a new subject with key images of its own, so a member's
  attestations in two months are not linked by key image, and an earlier
  month's count cannot stand for this one.
- The identifier format accepts any string, so the verifier pins the expected
  subject: the organisation, the latest month whose count is due, and that
  month's opening value from the curator's announcement.
- Form the ring from the staff who would know of an order of the kind the
  canary names. Each member enrols, before a run of months opens, a fresh
  random key for each month, used in that month's ring only, so that, within
  the run, enrolling is not itself an attestation. The curator publishes each
  month's ring and threshold before the run opens. A verifier records each
  month's circle id and threshold from that schedule when it is published,
  accepts only that ring for the month, and reads any change to either as a
  trip to ask about.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the circle member keys that no other circle uses, and name
  the publisher in the deployment policy's `acceptedPublishers`.

## Who can see what

- The ring is public. It lists every member's key for the month, so it shows
  how many staff would know of an order, and, with keys used in that ring only,
  not who they are. Publish who curates the ring rather than who is on it.
- A live canary under the threshold above has every member attesting, so its
  count equals the size of the ring and shows that each of them attested. What
  the ring hides is which member stopped.
- A collector that sees who sends each attestation knows who attested and when,
  and so who did not. Collect attestations over a channel that does not show
  the sender, keep no record of senders, network addresses, or arrival times,
  have members attest at varied times while the month is open, and publish the
  count once, after attestations close.
- Fetching the opening value can show who is taking part. The curator publishes
  it where anyone can read it, such as a public relay, and members fetch it over
  a channel that does not show the reader.
- A ring key is a receipt: whoever holds a member's key can tell from the key
  images which months that member attested, and so which they did not, and a
  member who keeps one can show either. Have members destroy each month's key
  once that month's count is published. Destroying keys protects a member who
  stopped only while every member destroys theirs, as a member who keeps one
  can show that they attested, which narrows down the rest. Nobody can check
  that a key was destroyed, and a key derived from one the member keeps can be
  derived again, so ring keys are fresh and random.

## Size

Each signature carries one ring-signature response for every ring member, so the
event grows with the ring's size times the number of members who attest, and
relays cap event size: a stock strfry relay turns away an event over 64 KiB. A
live canary has every member attesting, so the whole ring must fit one event.
With this page's example subject, 25 attestations from a ring of 25 came to
62,782 bytes as a signed event, within that cap, and 26 from a ring of 26 to
67,065 bytes, over it, and a longer subject lowers that. So on such a relay a
canary's ring holds at most 25 members: a larger one could never publish a live
count. The count rides on `rank`, which strict validation caps at 100, so a
count of 101 fails NIP-85 validation, though one event reaches the relay's limit
long before that. Size the ring to the event limit of the relays in use, and do
not promise a canary that one event cannot carry.

## What to publish

- Before a run of months opens, the curator publishes the schedule: each
  month's ring and threshold, when attestations close, when the count is
  published, and when it is due, the time from which verifiers pin that month.
  When each month opens, it publishes that month's opening value, signed by its
  key.
- A kind 30385 assertion for each month from
  `aggregateIdentifierContributions`, with the subject in `d`, `40011` in `k`,
  `veil-agg` set to `sum`, and `rank` equal to the number of attestations. The
  aggregator lists the contributions in key-image order.
- Published once, after attestations close, under a key used for this profile
  only, named in the deployment policy's `acceptedPublishers`. `k` is not part
  of an event's relay address, which is its kind, its publisher, and its `d`
  tag.
- A NIP-40 `expiration` at the time the next month's count is due. It bounds
  the count's life only while the publisher is named in `acceptedPublishers`,
  as the circle does not sign the tag.
- No names, no comments, and no free text in the subject, the content, or the
  tags.

## Implementation recipe

1. The organisation names the kind of order the canary covers, a curator, and
   the staff who would know of one. Before a run of months opens, each member
   enrols a fresh random key for each month, and the curator publishes each
   month's ring and threshold and the schedule: for example, attestations close
   at the end of the fourth day of the month, the count is published on the
   fifth, and it is due from the start of the sixth, when verifiers pin the
   month.
2. When a month opens, the curator publishes its opening value. A member who
   knows of no order of the kind named contributes `{ rank: 1 }` with
   `contributeIdentifierAssertion` under the profile's `k`, over a channel that
   does not show the sender.
3. Once attestations close, the collector aggregates them with
   `{ aggregate: 'sum' }` and
   `contributionBounds: { rank: THRESHOLD_WARRANT_CANARIES_PROFILE.metrics[0].contribution }`,
   which refuses an attestation other than 1 rather than let it void the
   proof, and publishes the count once.
4. A verifier records each month's circle id and threshold when the schedule is
   published, pins the latest month whose count is due, and reads the canary as
   alive only while that month's count meets the threshold recorded for it, the
   size of its ring.
5. Members destroy each month's key once its count is published.

## Worked example

The organisation, its id, the opening value, and the keys in this example are
stand-ins, which is why the example can go to a public relay. Three of the
ring's five attest. That meets the profile's threshold of three, so the bare
profile check passes, but under the deployment policy below, whose threshold
is the size of the ring, this month's canary reads as tripped.

<!-- use-case-example: threshold-warrant-canaries -->

## Deployment policy

A verifier names the month's circle, the publisher, the subject, how long a
count stands, the one metric it accepts, and the threshold, which here is the
size of the month's ring, taking the circle and the threshold from the
schedule it recorded:

```ts
const policy = createDeploymentPolicy(THRESHOLD_WARRANT_CANARIES_PROFILE, {
  acceptedCircleIds: [mayCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: 'canary:mailhost.example:2026-05:8d2ae5ece044ee5143cfe502f37bf6e1',
  maxAgeSeconds: 33 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 5,
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

The worked example's three attestations fail this policy with
`proof.threshold_not_met`: the canary is tripped. Five of five pass it, and
four of five fail it, and a count from any ring but the one recorded fails it
with `circle.unaccepted`. A count
published on the fifth of a month stands until the next month's count is due on
the sixth of the next, so `maxAgeSeconds` of 33 days covers the longest month
with a day to spare. `rejectUnknownMetrics: true` refuses every metric that
`metricPolicies` does not name, so `rank` must be named there: set alone, it
refuses the profile's own metric too. The profile verifier refuses an assertion
that holds a signed metric the profile does not list, unless `metricPolicies`
names it, whether or not the switch is set. The policy reads `k` from the
profile. Each month has its own ring: take its circle id and threshold from the
schedule recorded when the run was published, never from the ring in hand, and
pin its subject when its count is due.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the organisation's subject for the latest month
  whose count is due, with the opening value from the curator's announcement,
  and `k` equal to `40011`.
- The ring and the threshold are the ones recorded for that month from the
  run's schedule, and the assertion came from the publisher named in
  `acceptedPublishers`.
- `veil-agg` is `sum`, every attestation is exactly 1, and `rank` matches the
  recomputed sum. The profile bounds each attestation and requires it, so it
  turns away the whole proof when any signature lacks a `rank` or gives another
  value. A bare `verifyProof` checks that only when passed the same
  `contributionBounds` and `requireAggregate: 'sum'`.
- The count meets the deployment's threshold, the size of the ring, and the
  assertion is fresh under the policy's window and has not expired.

## What this proves

- At least the threshold of distinct members of the month's ring signed the
  month's subject, opening value included, each counted once. Where the curator
  kept that value back until the month opened, they signed after it opened:
  that is the curator's promise, not the proof's.
- The published count matches the signed attestations.
- Proof v2 binds each attestation to kind 30385, the `40011` namespace, and the
  subject.

## What not to claim

- Do not claim that no order was served. A canary shows what members signed,
  and whoever serves an order can make a member attest anyway, or watch them
  attest.
- Do not claim the canary covers an order served on one member when its
  threshold is below the size of the ring.
- Do not claim a tripped canary means an order was served. A member who is
  away, ill, or has lost their key trips it too.
- Do not claim nobody can tell who stopped attesting. Anyone who knows who was
  away can point at them, a collector that sees who sends each attestation
  knows, and whoever holds a member's key can check.
- Do not claim that a person attested. Anyone or anything holding a member's
  key can sign with it.
- Do not claim a live canary speaks for today. It speaks for the days its
  attestations were open.

## Failure handling

- Read the canary as tripped when the count for the latest month whose count is
  due is short, stale, expired, missing, from another circle or an unknown one,
  or from a publisher not in `acceptedPublishers`.
- Treat a trip as a reason to ask the organisation, not as a finding.
- When a member leaves, form a new run of rings and publish why. A verifier
  reads that, like any change to a month's ring or threshold, as a trip to ask
  about, and once the ask is answered records the new run's schedule as the
  new record.
- If a member's key is seized or leaks, assume the months it attested are
  known, and form a new run of rings: the member holds the rest of the run's
  keys.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A canary that one member's silence cannot trip is not a canary for that member. | Set `minDistinctSigners` to the size of the month's ring, and read a trip as a reason to ask, since a member who is away trips it too. |
| Whoever serves an order can make a member attest, or watch them attest. | Read a live canary as what members signed, not as evidence that no order was served, and do not rely on it where members can be made to sign or to show their keys. |
| A contribution signs no time, so a member could sign a later month ahead of time. | End each month's subject with an opening value the curator publishes only once the month opens, and pin the subject with that value. |
| A count below the size of the ring shows that someone stopped, and to anyone who knows who was away it points at them. | Use as many of the staff who would know as can attest, and choose whether a short count is published or nothing below the threshold. |
| A month's ring or threshold can change after the run's schedule is published. | Publish each month's ring and threshold before the run opens, record them from that schedule, and read any change to them as a trip to ask about, whatever reason is given, a new run included. |
| A live canary speaks only for the days its attestations were open. | Say beside the canary when its attestations were open and when the next count is due. |
| A collector that sees who sends each attestation knows who stopped, and when each member attested, and fetching the opening value can show who is taking part. | Collect over a channel that does not show the sender, publish the opening value where anyone can read it and have members fetch it over a channel that does not show the reader, keep no record of senders, addresses, or arrival times, and publish the count once, after attestations close. |
| A ring key is a receipt of the months its holder attested, and a key derived from one the member keeps can be derived again. | Use a fresh random key for each month, used in that month's ring only, have every member destroy it once the count is published, and form a new run when a key is seized or leaks. |
| Every member signs a live canary, and the event grows with the ring's size times the signers. | Keep the ring to 25 members or fewer on a relay that takes events of up to 64 KiB, and do not promise a canary that one event cannot carry. |
| The count rides on `rank`, which strict validation caps at 100. | One event reaches a 64 KiB relay limit long before that. A count above 100 fails NIP-85 validation. |
| A count goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Pin the latest month whose count is due, raise `maxAgeSeconds` until the next is due, set a NIP-40 `expiration`, and name the publisher in `acceptedPublishers`. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Which kind of order does the canary name, and which staff would know of one,
  in a ring of up to 25, as one event can carry no more?
- Is the threshold the size of the ring, and what does the organisation do when
  the canary trips?
- Is a short count published, or nothing below the threshold?
- When do attestations close each month, and when is the count published?
