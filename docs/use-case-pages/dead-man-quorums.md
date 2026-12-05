# Dead-man quorums

Use this when the trustees of an arrangement that needs a number of them to
act, such as the holders of shares of a key or of a sealed archive, confirm
every week that they can still be reached, and whoever the arrangement names
should act once too few can, without a log of which trustees checked in. The
proof shows how many checked in, not who, and not that they were free to.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion, with `k = 40012`.
- Subject: one arrangement's check-ins for one week, as
  `deadman:<arrangement id>:<YYYY-Www>:<opening value>`.
- Canonical helper: none. Copy the subject from the curator's announcement when
  the week opens.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `rank` as a check-in. A trustee who confirms they can still be
  reached contributes exactly 1, so the published `rank` is the number of
  check-ins and equals `distinctSigners`. Refuse a contribution that carries
  any other metric when collecting. The profile verifier refuses an assertion
  that holds one, as it refuses any signed metric the profile does not list
  unless the deployment policy names it in `metricPolicies`.
- Threshold: three distinct signers in the profile. A deployment sets it to one
  more than the number of trustees the arrangement needs to act, as below.

This is not a [sign-off quorum](./release-merge-signoff-quorums.md), where
maintainers approve one exact commit once and the count lets that merge go
ahead. A dead-man quorum repeats every week under a new subject, and what
matters is the week its count stops reaching the threshold: the arrangement
trips on silence, not on a signature.

Of the other liveness pages, a [warrant canary](./threshold-warrant-canaries.md)
trips when any one member stops attesting, [circle liveness](./circle-liveness.md)
is a count to read rather than a trip, a
[confidence renewal](./confidence-renewals.md) lapses below a body's own rule,
and an [emergency pause call](./emergency-pause-calls.md) counts one call rather
than a period.

The `k` value is `40012`, a nostr-veil profile namespace from its block of
40000 upwards, with no meaning outside this profile. No kind in the NIPs
registry names a check-in by the trustees of an arrangement, and NIP-73 has no
type for one by week. No other built-in profile uses `40012`, and proof v2
binds `k`.

## The trip point

- Alive: whoever the arrangement names holds, from the publisher named in
  `acceptedPublishers`, a count for the latest week whose count is due, under
  that week's subject and from that week's ring, which meets the deployment's
  threshold, is fresh under its window, and has not expired.
- Tripped: anything else, whether the count is short, stale, expired, from
  another circle or publisher, or missing.
- Set `minDistinctSigners` in the deployment policy to one more than the number
  of trustees the arrangement needs to act, and keep it below the number of
  trustees, so that one trustee who is away does not trip it. The arrangement
  then trips while those who can still be reached are enough to act, for
  example to share a key again among themselves, as long as no more than one
  trustee is lost between two counts; set it higher for warning of more. At the
  bare number it needs, it trips only once fewer than that can be reached, when
  it may already be unable to act. At the number of trustees it has, any one
  trustee who is away trips it.
- The profile's own threshold is three, so a bare profile check passes three
  check-ins whatever the arrangement needs. The trip point is in the deployment
  policy, not in the profile.
- Whoever the arrangement names acts on a trip, such as by sharing a key again
  among the trustees who can still be reached. A trip shows that too few keys
  signed, not why, so that person checks with the trustees by another route
  first.
- The ring needs more trustees than the threshold, or any one trustee's silence
  trips it. Keep more trustees than the arrangement needs, within what one event
  can carry, as below.
- The collector publishes the week's count once, after check-ins close, where
  at least three trustees checked in. A count below the threshold, or none,
  trips the arrangement.

## What a count can show

- A count shows that trustees' keys signed the week's subject, not that the
  trustees are free to act. Whoever holds a trustee can make them check in,
  keeping the arrangement from tripping, or stop them, tripping it: a ring
  signature hides which trustee signed, not whether they were made to sign.
- A count shows that keys signed, not that people did. A trustee who leaves
  their key with a script, or with a device that signs on its own, keeps
  checking in after they can no longer be reached. Have each trustee sign by
  hand, from a device that asks them each time, and treat a key left to sign on
  its own as a breach of the arrangement.
- A count does not show which trustees checked in, so whoever acts on a trip
  must reach every trustee to find who can still act, and trustees who come
  forward to act lose their cover.
- A count below the number of trustees shows that some did not check in, and
  to anyone who knows who was away, or unwell, a shortfall points at them. A
  count equal to it shows that every trustee did.

## Subject design

- Build the subject as `deadman:<arrangement id>:<YYYY-Www>:<opening value>`.
  The arrangement id is a name for the arrangement under a domain its curator
  holds, in lower case, such as `archive.trust.example`, with no colon. The week
  is the ISO week in UTC, as `YYYY-Www`. The opening value is 32 lower-case hex
  characters that the curator draws at random and publishes, signed by its key,
  only once the week opens.
- Trustees copy the whole subject from the curator's announcement rather than
  work the week out themselves: a week at the turn of a year belongs to the
  year that holds its Thursday, so 1 January 2027 falls in `2026-W53`. Without
  the opening value a trustee could sign next week's subject today, and the
  count would not show that its signers checked in during the week.
- Each week is a new subject with key images of its own, so a trustee's
  check-ins in two weeks are not linked by key image, and an earlier week's
  count cannot stand for this one.
- The identifier format accepts any string, so the verifier pins the expected
  subject: the arrangement, the latest week whose count is due, and that week's
  opening value from the curator's announcement.
- Each trustee enrols, before a run of weeks opens, a fresh random key for each
  week, used in that week's ring only, so that, within the run, enrolling is
  not itself a check-in. The curator publishes each week's ring before the run
  opens, and a verifier accepts only the ring formed for the week in hand.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the circle member keys that no other circle uses, and name
  the publisher in the deployment policy's `acceptedPublishers`.

## Who can see what

- The ring is public. It lists every trustee's key for the week, so it shows
  how many trustees the arrangement has, and, with keys used in that ring only,
  not who they are. Publish who curates the ring rather than who is on it.
- A collector that sees who sends each check-in knows which trustees checked in
  and when, which is the log the arrangement means not to keep. Collect
  check-ins over a channel that does not show the sender, keep no record of
  senders, network addresses, or arrival times, have trustees check in at
  varied times while the week is open, and publish the count once, after
  check-ins close.
- Fetching the opening value can show which trustees are active. The curator
  publishes it where anyone can read it, such as a public relay, and trustees
  fetch it over a channel that does not show the reader.
- A ring key is a receipt: whoever holds a trustee's key can tell from the key
  images which weeks that trustee checked in, and a trustee who keeps one can
  show either. Have trustees destroy each week's key once that week's count is
  published. Destroying keys protects trustees only while every trustee
  destroys theirs, as one who keeps a key can show whether they checked in,
  which narrows down the rest. Nobody can check that a key was destroyed, and a
  key derived from one the trustee keeps can be derived again, so ring keys are
  fresh and random.

## Size

Each signature carries one ring-signature response for every ring member, so the
event grows with the ring's size times the number of trustees who check in, and
relays cap event size: a stock strfry relay turns away an event over 64 KiB.
With this page's example subject, 25 check-ins from a ring of 25 came to 63,139
bytes as a signed event, within that cap, and 26 from a ring of 26 to 67,436
bytes, over it, and a longer subject lowers that. A larger ring holds fewer
check-ins in one event: 22 from a ring of 30, 14 from a ring of 50, and 7 from
a ring of 100. The count rides on `rank`, which strict validation caps at 100,
so a count of 101 fails NIP-85 validation, though one event reaches the relay's
limit long before that. Size the ring to the event limit of the relays in use,
and do not promise a count that one event cannot carry.

## What to publish

- Before a run of weeks opens, the curator publishes the schedule: each week's
  ring, when check-ins close, when the count is published, and when it is due,
  the time from which verifiers pin that week. When each week opens, it
  publishes that week's opening value, signed by its key.
- A kind 30385 assertion for each week from
  `aggregateIdentifierContributions`, with the subject in `d`, `40012` in `k`,
  `veil-agg` set to `sum`, and `rank` equal to the number of check-ins. The
  aggregator lists the contributions in key-image order.
- Published once, after check-ins close, under a key used for this profile
  only, named in the deployment policy's `acceptedPublishers`. `k` is not part
  of an event's relay address, which is its kind, its publisher, and its `d`
  tag.
- A NIP-40 `expiration` at the time the next week's count is due. It bounds the
  count's life only while the publisher is named in `acceptedPublishers`, as
  the circle does not sign the tag.
- Nothing in the subject, the content, or the tags that names a trustee, or
  what the arrangement holds.

## Implementation recipe

1. The arrangement names its trustees, the number it needs to act, a curator,
   and who acts on a trip. Before a run of weeks opens, each trustee enrols a
   fresh random key for each week, and the curator publishes each week's ring
   and the schedule: for example, check-ins close at the end of Tuesday, the
   count is published on Wednesday, and it is due from the start of Thursday,
   when verifiers pin the week.
2. When a week opens, the curator publishes its opening value. A trustee who
   can still be reached signs by hand and contributes `{ rank: 1 }` with
   `contributeIdentifierAssertion` under the profile's `k`, over a channel that
   does not show the sender.
3. Once check-ins close, the collector aggregates them with
   `{ aggregate: 'sum' }` and
   `contributionBounds: { rank: DEAD_MAN_QUORUMS_PROFILE.metrics[0].contribution }`,
   and publishes the count once.
4. Whoever the arrangement names pins the latest week whose count is due, reads
   a count below the threshold, or none, as a trip, checks with the trustees by
   another route, and acts under the arrangement's own rules.
5. Trustees destroy each week's key once its count is published.

## Worked example

The arrangement, its id, the opening value, and the keys in this example are
stand-ins, which is why the example can go to a public relay. Four of the six
trustees check in. The arrangement needs three to act, and the deployment
policy below sets the threshold one higher, at four, so the count meets it: two
trustees can be away without tripping it, and a third trips it while three can
still act. The count is dated on the Wednesday the schedule publishes it.

<!-- use-case-example: dead-man-quorums -->

## Deployment policy

A verifier names the week's circle, the publisher, the subject, how long a
count stands, the one metric it accepts, and the threshold, which here is one
more than the number of trustees the arrangement needs to act:

```ts
const policy = createDeploymentPolicy(DEAD_MAN_QUORUMS_PROFILE, {
  acceptedCircleIds: [weekCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: 'deadman:archive.trust.example:2026-W19:2076469fd80817e0abf7f0c7b3736caf',
  maxAgeSeconds: 9 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 4,
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

The worked example's four check-ins pass this policy, and three fail it with
`proof.threshold_not_met`: the arrangement has tripped, while the three who
checked in can still act. A count published on a Wednesday stands until the
next week's count is due on the Thursday after next, so `maxAgeSeconds` of 9
days covers it with a day to spare. `rejectUnknownMetrics: true` refuses every
metric that `metricPolicies` does not name, so `rank` must be named there: set
alone, it refuses the profile's own metric too. The profile verifier refuses an
assertion that holds a signed metric the profile does not list, unless
`metricPolicies` names it, whether or not the switch is set. The policy reads
`k` from the profile. Each week has its own ring, so name the next week's
circle in `acceptedCircleIds`, and pin its subject, when its count is due.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the arrangement's subject for the latest week
  whose count is due, with the opening value from the curator's announcement,
  and `k` equal to `40012`.
- The ring is the one published for that week, and the assertion came from the
  publisher named in `acceptedPublishers`.
- `veil-agg` is `sum`, every check-in is exactly 1, and `rank` matches the
  recomputed sum. The profile bounds each check-in and requires it, so it turns
  away the whole proof when any signature lacks a `rank` or gives another
  value.
- The count meets the deployment's threshold, and the assertion is fresh under
  the policy's window and has not expired.

## What this proves

- At least the threshold of distinct members of the week's ring signed the
  week's subject, opening value included, each counted once. Where the curator
  kept that value back until the week opened, they signed after it opened:
  that is the curator's promise, not the proof's.
- The published count matches the signed check-ins.
- Proof v2 binds each check-in to kind 30385, the `40012` namespace, and the
  subject.

## What not to claim

- Do not claim the trustees are free, or able to act. Whoever holds a trustee
  can make them check in, or stop them.
- Do not claim a person checked in. A script, or anyone else holding a
  trustee's key, can sign with it.
- Do not claim a trip means the trustees are gone. A count can fall short
  because trustees were away, or were stopped, and a missing count can be the
  collector's failure.
- Do not claim the count names which trustees can act. It shows how many
  checked in, not who.
- Do not claim nobody can tell who checked in. A collector that sees who sends
  each check-in knows, and so does whoever holds a trustee's key.

## Failure handling

- Read the arrangement as tripped when the count for the latest week whose
  count is due is short, stale, expired, missing, from another circle or an
  unknown one, or from a publisher not in `acceptedPublishers`.
- Check with the trustees by another route before acting on a trip, and act
  under the arrangement's own rules.
- When a trustee leaves, form a new run of rings, and when too few remain,
  form the arrangement again before it can no longer act.
- If a trustee's key is seized or leaks, assume the weeks it checked in are
  known, and form a new run of rings: the trustee holds the rest of the run's
  keys.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| At the bare number of trustees the arrangement needs, it trips only once it may already be unable to act, and at the number it has, any one trustee who is away trips it. | Set `minDistinctSigners` to one more than the number the arrangement needs to act, or higher where more than one trustee may be lost between counts, and keep it below the number of trustees. |
| Whoever holds a trustee can make them check in, or stop them. | Read a count as what trustees signed, not as evidence that they are free, and check with them by another route before acting on a trip. |
| A key left with a script keeps checking in after its trustee can no longer be reached. | Have each trustee sign by hand, from a device that asks them each time, and treat a key left to sign on its own as a breach of the arrangement. |
| A contribution signs no time, so a trustee could sign a later week ahead of time. | End each week's subject with an opening value the curator publishes only once the week opens, and pin the subject with that value. |
| Trustees who act on a trip must come forward. | Name who acts on a trip, how trustees are reached, and what acting shows about them. |
| A collector that sees who sends each check-in keeps the log the arrangement means not to keep, and fetching the opening value can show which trustees are active. | Collect over a channel that does not show the sender, publish the opening value where anyone can read it and have trustees fetch it over a channel that does not show the reader, keep no record of senders, addresses, or arrival times, and publish the count once, after check-ins close. |
| A ring key is a receipt of the weeks its holder checked in. | Use a fresh random key for each week, used in that week's ring only, have every trustee destroy it once the count is published, and form a new run when a key is seized or leaks. |
| The event grows with the ring's size times the check-ins, and relays cap event size. | Size the ring to the event limit of the relays in use: 25 who all check in, or 7 from a ring of 100, within 64 KiB. |
| The count rides on `rank`, which strict validation caps at 100. | One event reaches a 64 KiB relay limit long before that. A count above 100 fails NIP-85 validation. |
| A count goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Pin the latest week whose count is due, raise `maxAgeSeconds` until the next is due, set a NIP-40 `expiration`, and name the publisher in `acceptedPublishers`. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- How many trustees does the arrangement need to act? The threshold is one
  more, or higher where more than one trustee may be lost between counts.
- Who acts on a trip, and what do they check first?
- When do check-ins close each week, and when is the count published?
- What happens to the arrangement when a trustee leaves?
