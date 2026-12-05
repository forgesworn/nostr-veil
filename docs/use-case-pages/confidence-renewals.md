# Confidence renewals

Use this when a body, such as a board, wants its confidence in a mandate, such
as its chair's, to lapse unless enough of its members renew it each quarter,
without the proof showing who renewed. A board is small and its members know
one another, so most of this page is about what a count still shows.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion, with `k = 40014`.
- Subject: one body's renewal of one mandate for one quarter, as
  `confidence:<body id>:<mandate id>:<YYYY-Qn>:<opening value>`.
- Canonical helper: none. Copy the subject from the curator's announcement when
  the quarter opens.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `rank` as a renewal. A member who renews their confidence contributes
  exactly 1, so the published `rank` is the number of renewals and equals
  `distinctSigners`. Refuse a contribution that carries any other metric when
  collecting. The profile verifier refuses an assertion that holds one, as it
  refuses any signed metric the profile does not list unless the deployment
  policy names it in `metricPolicies`.
- Threshold: three distinct signers in the profile. A deployment sets it to the
  body's own rule, such as a majority of the members in the ring.

This page counts renewals only. A member who withdraws confidence does not
sign, so withdrawal, abstention, and absence read the same, and confidence
lapses unless enough members renew it. A count of one value cannot carry a
vote against. For a vote with ayes and noes, the tally in
[anonymous group decisions](./anonymous-group-decisions.md) takes ballots of 0
or 1 on one motion, once: the tally works today, while its profile is still to
come, and it shows how many voted against, which in a body this small points
harder at those who did. This page is for a mandate that lapses unless renewed.

Of the other liveness pages, a [warrant canary](./threshold-warrant-canaries.md)
trips when any one member stops attesting, a
[dead-man quorum](./dead-man-quorums.md) trips once too few trustees check in
for its arrangement to act, [circle liveness](./circle-liveness.md) is a count
to read rather than a trip, and an
[emergency pause call](./emergency-pause-calls.md) counts one call rather than
a period. Here the members judge a mandate.

The `k` value is `40014`, a nostr-veil profile namespace. NIP-73 has no type
for a renewal of a mandate by quarter. NIP-88's poll kind is the namespace of
the team pulse profile, whose subjects overlap these, and its poll response kind
names a response rather than a mandate, so the profile takes the next number in
nostr-veil's block from 40000. No other built-in profile uses `40014`, and proof
v2 binds `k`.

## What a count shows in a small body

A body is small, and its members know one another, often including who is
unhappy with whoever holds the mandate, and who was away. It follows that:

- A count one short of the size of the ring shows that one member did not
  renew, and members who know who is unhappy, or who was away, can point at
  them. A count equal to the size of the ring shows that every member renewed.
- Whoever holds the mandate knows the body too, and can press members to renew,
  or to show their keys. A ring key is a receipt: it shows whether its holder
  renewed.
- Whoever holds the mandate may sit on the body. The subject is an identifier,
  so the verifier cannot tell when they hold a ring key, and sets no signature
  aside. Form the ring from the body's members without them. Where they may
  hold a ring key, raise `minDistinctSigners` by one.
- The ring needs at least one member more than the threshold, or any one
  member's silence ends the mandate, and well more in practice. Publish the
  count within the body, or on its own relay, and read it against the body's
  rule rather than member by member.

## The trip point

- Confidence holds while the verifier holds, from the publisher named in
  `acceptedPublishers`, a count for the latest quarter whose count is due,
  under that quarter's subject and from that quarter's ring, which meets the
  body's threshold, is fresh under its window, and has not expired.
- It lapses otherwise, whether the count is short, stale, expired, from another
  circle or publisher, or missing. The body then follows its own procedure,
  such as a recorded vote, rather than acting on the count alone.
- Set `minDistinctSigners` in the deployment policy to the body's own rule,
  such as a majority of the members in the ring, and keep it below the size of
  the ring. One member's silence then does not end the mandate while enough
  others renew. A threshold equal to the size of the ring would let any one
  member's silence end it.
- The profile's own threshold is three, so a bare profile check passes three
  renewals however large the body. The trip point is in the deployment policy,
  not in the profile.
- The collector publishes the quarter's count once, after renewals close,
  where at least three members renewed, so a short count is published within
  the body.

## Subject design

- Build the subject as
  `confidence:<body id>:<mandate id>:<YYYY-Qn>:<opening value>`. The body id is
  a name for the body under a domain it holds, in lower case, such as
  `board.coop.example`. The mandate id names the office, such as `chair`, never
  the person who holds it. Neither holds a colon. The quarter is the UTC
  quarter, as `YYYY-Qn`, where `Q1` runs from January to March. The opening
  value is 32 lower-case hex characters that the curator draws at random and
  publishes, signed by its key, only once the quarter opens.
- Members copy the whole subject from the curator's announcement. Without the
  opening value a member could sign a later quarter's renewal ahead of time,
  and the count would not show that its signers renewed during the quarter.
- Each quarter is a new subject with key images of its own, so a member's
  renewals in two quarters are not linked by key image, and an earlier
  quarter's count cannot stand for this one.
- The identifier format accepts any string, so the verifier pins the expected
  subject: the body, the mandate, the latest quarter whose count is due, and
  that quarter's opening value from the curator's announcement.
- Each member enrols, before a run of quarters opens, a fresh random key for
  each quarter, used in that quarter's ring only, so that, within the run,
  enrolling is not itself a renewal. The curator publishes each quarter's ring
  before the run opens, and a verifier accepts only the ring formed for the
  quarter in hand.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the circle member keys that no other circle uses, and name
  the publisher in the deployment policy's `acceptedPublishers`.

## Who can see what

- The ring is public, and a board is usually named, so the ring shows how many
  members can renew, and the body knows who they are.
- A collector that sees who sends each renewal knows who renewed. Collect
  renewals over a channel that does not show the sender, keep no record of
  senders, network addresses, or arrival times, have members renew at varied
  times while renewals are open, keep whoever holds the mandate out of the
  collector role, and publish the count once, after renewals close.
- Fetching the opening value can show who is taking part. The curator publishes
  it where anyone can read it, such as a public relay, and members fetch it over
  a channel that does not show the reader.
- A ring key is a receipt: whoever holds a member's key can tell from the key
  images which quarters that member renewed, and a member who keeps one can
  show either. Have members destroy each quarter's key once that quarter's
  count is published. Destroying keys protects a member who did not renew only
  while every member destroys theirs, as a member who keeps one can show that
  they renewed, which narrows down the rest. Nobody can check that a key was
  destroyed, and a key derived from one the member keeps can be derived again,
  so ring keys are fresh and random. Treat a demand to show a ring key, or to
  say whether one renewed, as pressure under the body's own conduct rules.

## Size

Each signature carries one ring-signature response for every ring member, so the
event grows with the ring's size times the number of members who renew, and
relays cap event size: a stock strfry relay turns away an event over 64 KiB.
With this page's example subject, 25 renewals from a ring of 25 came to 63,394
bytes as a signed event, within that cap, and 26 from a ring of 26 to 67,701
bytes, over it, and a longer subject lowers that. A board is far smaller, but a
larger body holds fewer renewals in one event: 22 from a ring of 30, 14 from a
ring of 50. The count rides on `rank`, which strict validation caps at 100, so a
count of 101 fails NIP-85 validation, though one event reaches the relay's limit
long before that. Size the ring to the event limit of the relays in use, and do
not promise a count that one event cannot carry.

## What to publish

- Before a run of quarters opens, the curator publishes the schedule: each
  quarter's ring, when renewals close, when the count is published, and when it
  is due, the time from which verifiers pin that quarter. When each quarter
  opens, it publishes that quarter's opening value, signed by its key.
- A kind 30385 assertion for each mandate and quarter from
  `aggregateIdentifierContributions`, with the subject in `d`, `40014` in `k`,
  `veil-agg` set to `sum`, and `rank` equal to the number of renewals. The
  aggregator lists the contributions in key-image order.
- Published once, after renewals close, under a key used for this profile
  only, named in the deployment policy's `acceptedPublishers`. `k` is not part
  of an event's relay address, which is its kind, its publisher, and its `d`
  tag.
- A NIP-40 `expiration` at the time the next quarter's count is due. It bounds
  the count's life only while the publisher is named in `acceptedPublishers`,
  as the circle does not sign the tag.
- No names, no comments, and no free text in the subject, the content, or the
  tags: the count is about an office, and a member's own words can show who
  wrote them.

## Implementation recipe

1. The body agrees which mandates it renews, its rule for confidence to hold, a
   curator other than whoever holds a mandate, and the schedule: for example,
   renewals close at the end of the quarter's fourteenth day, the count is
   published on the fifteenth, and it is due from the start of the sixteenth,
   when verifiers pin the quarter. Before a run of quarters opens, each member
   enrols a fresh random key for each quarter, and the curator publishes each
   quarter's ring, leaving out whoever holds the mandate.
2. When a quarter opens, the curator publishes its opening value. A member who
   renews their confidence contributes `{ rank: 1 }` with
   `contributeIdentifierAssertion` under the profile's `k`, over a channel that
   does not show the sender.
3. Once renewals close, the collector aggregates them with
   `{ aggregate: 'sum' }` and
   `contributionBounds: { rank: CONFIDENCE_RENEWALS_PROFILE.metrics[0].contribution }`,
   and publishes the count once, within the body.
4. The body reads the count against its rule. Where confidence lapses, it
   follows its own procedure, such as a recorded vote.
5. Members destroy each quarter's key once its count is published.

## Worked example

The body, its ids, the opening value, and the keys in this example are
stand-ins, which is why the example can go to a public relay. A real body
keeps its count within the body. Five of the seven members other than the
chair renew, and the body's rule is a majority of the seven, so confidence
holds this quarter under the deployment policy below. The shortfall of two is
visible to every member, and to the chair. The count is dated on the quarter's
fifteenth day, when the schedule publishes it.

<!-- use-case-example: confidence-renewals -->

## Deployment policy

A verifier names the quarter's circle, the publisher, the subject, how long a
count stands, the one metric it accepts, and the threshold, which here is the
body's rule:

```ts
const policy = createDeploymentPolicy(CONFIDENCE_RENEWALS_PROFILE, {
  acceptedCircleIds: [quarterCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: 'confidence:board.coop.example:chair:2026-Q2:4e0d0b0db223b78ffb1eb1471125ad63',
  maxAgeSeconds: 94 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 4,
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

The worked example's five renewals pass this policy, and three fail it with
`proof.threshold_not_met`: confidence has lapsed. Where the chair may hold a
ring key, the threshold rises to five, which the example's five still meet and
four do not. A count published on a quarter's fifteenth day stands until the
next quarter's count is due on its sixteenth, at most 93 days, so
`maxAgeSeconds` of 94 days covers it with a day to spare.
`rejectUnknownMetrics: true` refuses every metric that `metricPolicies` does
not name, so `rank` must be named there: set alone, it refuses the profile's
own metric too. The profile verifier refuses an assertion that holds a signed
metric the profile does not list, unless `metricPolicies` names it, whether or
not the switch is set. The policy reads `k` from the profile. Each quarter has
its own ring, so name the next quarter's circle in `acceptedCircleIds`, and pin
its subject, when its count is due.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the body's subject for the mandate and the
  latest quarter whose count is due, with the opening value from the curator's
  announcement, and `k` equal to `40014`.
- The ring is the one published for that quarter, and the assertion came from
  the publisher named in `acceptedPublishers`.
- `veil-agg` is `sum`, every renewal is exactly 1, and `rank` matches the
  recomputed sum. The profile bounds each renewal and requires it, so it turns
  away the whole proof when any signature lacks a `rank` or gives another
  value.
- The count meets the body's rule, and the assertion is fresh under the
  policy's window and has not expired.

## What this proves

- At least the threshold of distinct members of the quarter's ring signed the
  quarter's subject for the mandate, opening value included, each counted once.
  Where the curator kept that value back until the quarter opened, they signed
  after it opened: that is the curator's promise, not the proof's.
- The published count matches the signed renewals.
- Proof v2 binds each renewal to kind 30385, the `40014` namespace, and the
  subject.

## What not to claim

- Do not claim the count shows how many members withdrew confidence. A member
  who withdraws it, abstains, or is away does not sign.
- Do not claim the count hides who did not renew from the body. Members of a
  small body who know one another's views, or who was away, can point at them.
- Do not claim the count is receipt-free. A member can show whether they
  renewed, and whoever holds the mandate can press them to.
- Do not claim a renewal from whoever holds the mandate is kept out. The
  verifier cannot tell when they hold a ring key.
- Do not claim the proof hides who renewed when every member of the ring did,
  or from a collector that sees who sends each renewal.

## Failure handling

- Read confidence as lapsed when the count for the latest quarter whose count
  is due is short, stale, expired, missing, from another circle or an unknown
  one, or from a publisher not in `acceptedPublishers`.
- Follow the body's own procedure once confidence lapses, rather than acting on
  the count alone.
- When the body's membership changes, form the next run's rings from the body
  as it then stands, without whoever holds the mandate.
- If a member's key is seized or leaks, assume the quarters it renewed are
  known, and form a new run of rings: the member holds the rest of the run's
  keys.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A count of renewals cannot carry a vote against. | Use this page for a mandate that lapses unless renewed. For a vote with ayes and noes, use a tally of ballots of 0 or 1, which works today while its profile is still to come. |
| A count one short of the body shows that one member did not renew, to members who know one another. | Publish the count within the body, read it against the body's rule rather than member by member, and treat every shortfall as visible to whoever holds the mandate. |
| Whoever holds the mandate may sit on the body, and could renew their own mandate. | Form the ring without them. Where they may hold a ring key, raise `minDistinctSigners` by one. |
| Under the profile's threshold of three, a count far below the body's rule still verifies, and a threshold equal to the ring gives each member a veto. | Set `minDistinctSigners` to the body's own rule, below the size of the ring. |
| Whoever holds the mandate can press members to renew or to show their keys. | Treat such a demand as pressure under the body's conduct rules, and do not rely on the count where members can be made to show their keys. |
| A contribution signs no time, so a member could renew a later quarter ahead of time. | End each quarter's subject with an opening value the curator publishes only once the quarter opens, and pin the subject with that value. |
| A collector that sees who sends each renewal knows who renewed, and fetching the opening value can show who is taking part. | Collect over a channel that does not show the sender, publish the opening value where anyone can read it and have members fetch it over a channel that does not show the reader, keep no record of senders, addresses, or arrival times, and publish the count once, after renewals close. |
| A ring key is a receipt of the quarters its holder renewed. | Use a fresh random key for each quarter, used in that quarter's ring only, have every member destroy it once the count is published, and form a new run when a key is seized or leaks. |
| The event grows with the ring's size times the renewals, and relays cap event size. | Size the ring to the event limit of the relays in use: 25 who all renew within 64 KiB. |
| The count rides on `rank`, which strict validation caps at 100. | One event reaches a 64 KiB relay limit long before that. A count above 100 fails NIP-85 validation. |
| A count goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Pin the latest quarter whose count is due, raise `maxAgeSeconds` until the next is due, set a NIP-40 `expiration`, and name the publisher in `acceptedPublishers`. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Which mandates does the body renew, and what is its rule for confidence to
  hold?
- Who curates the ring, and is whoever holds the mandate left out of it?
- What does the body do once confidence lapses?
- Who sees the count: the body only, or a wider audience?
