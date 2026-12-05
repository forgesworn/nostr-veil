# Circle liveness

Use this when a curator wants to know, each month, how many members of a
roster, such as the members of a circle it runs, are still active, without a
log of who checked in. The count tells a curator when a circle has thinned out
and should be formed again, or wound down. The proof shows how many checked
in, not who, and the count itself says something about the roster's other
proofs.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion, with `k = 40013`.
- Subject: one roster's check-ins for one month, as
  `liveness:<roster id>:<YYYY-MM>:<opening value>`.
- Canonical helper: none. Copy the subject from the curator's announcement when
  the month opens.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `rank` as a check-in. A member who checks in contributes exactly 1,
  so the published `rank` is the number of check-ins and equals
  `distinctSigners`. Refuse a contribution that carries any other metric when
  collecting. The profile verifier refuses an assertion that holds one, as it
  refuses any signed metric the profile does not list unless the deployment
  policy names it in `metricPolicies`.
- Threshold: three distinct signers. A month in which fewer check in has no
  count the profile accepts.

This is not a [relay probe committee](./relay-probe-committees.md), where
probes measure a relay outside the circle and publish the median of their
readings: here the members count themselves. Nor is it a
[petition](./petitions-open-letters.md), which counts supporters of one letter
once: a liveness count recurs every month, and a member who does not check in
has said nothing.

Of the other liveness pages, a [warrant canary](./threshold-warrant-canaries.md)
and a [dead-man quorum](./dead-man-quorums.md) trip when a count falls short, a
[confidence renewal](./confidence-renewals.md) lapses below a body's own rule,
and an [emergency pause call](./emergency-pause-calls.md) counts one call
rather than a period: this count is read as a trend, and trips nothing.

The `k` value is `40013`, a nostr-veil profile namespace from its block of
40000 upwards, with no meaning outside this profile. No kind in the NIPs
registry names a roster's check-ins. The roster here is a nostr-veil circle,
not a NIP-29 group or a NIP-43 relay membership, whose member lists name who
belongs, not who is active, and NIP-73 has no type for check-ins by month. No
other built-in profile uses `40013`, and proof v2 binds `k`.

## What the count shows

- How many of the members enrolled for the run checked in during the month. A
  member who is away, has lost their key, or has left does not sign, and the
  count cannot tell those apart.
- That members' keys signed the month's subject, not what the members did:
  anyone or anything holding a member's key can sign with it.
- Nothing about the keys members hold in any other circle. The ring is formed
  for liveness only, from keys members enrol for it, so a count of ten does not
  show that ten keys of another circle are still held.
- How few members are active. That narrows who could have signed the roster's
  other proofs that month: a reader can take such a proof as coming from among
  the few who are active, not from the whole roster. Where the roster's other
  proofs rely on the cover of every member, keep the count within the roster,
  and publish it more widely only where the roster decides to.
- A count below the size of the ring shows that some members did not check in,
  and to anyone who knows who was away, a shortfall points at them. A count
  equal to the size of the ring shows that every member checked in. The ring
  needs at least four members, one more than the threshold, and well more in
  practice.

## Subject design

- Build the subject as `liveness:<roster id>:<YYYY-MM>:<opening value>`. The
  roster id is a name for the roster under a domain its curator holds, in lower
  case, such as `members.club.example`, with no colon. The month is the UTC
  month in which members check in. The opening value is 32 lower-case hex
  characters that the curator draws at random and publishes, signed by its key,
  only once the month opens.
- Members check in at any time in the month, copying the whole subject from the
  curator's announcement. Without the opening value a member could sign a later
  month's subject ahead of time, and the count would not show that its signers
  were active that month.
- Each month is a new subject with key images of its own, so a member's
  check-ins in two months are not linked by key image, and the counts do not
  add up to a log of any one member.
- The identifier format accepts any string, so the verifier pins the expected
  subject: the roster, the latest month whose count is due, and that month's
  opening value from the curator's announcement.
- Form the ring for liveness only, as a circle of its own: a ring drawn each
  month from those who enrol would count who enrolled, not who is active. Each
  member of the roster enrols, before a run of months opens, a fresh random key
  for each month, used in that month's ring only, so that a member who goes
  quiet stays in the ring and, within the run, enrolling is not itself a
  check-in. The curator publishes each month's ring before the run opens, and a
  verifier accepts only the ring formed for the month in hand.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the circle member keys that no other circle uses, and name
  the publisher in the deployment policy's `acceptedPublishers`.

## Who can see what

- The ring is public. It lists every member's key for the month, so it shows
  the size of the roster, and, with keys used in that ring only, not who is on
  it. Publish who curates the ring rather than who is on it.
- A collector that sees who sends each check-in knows who was active and when,
  which is the log the count means not to keep. Collect check-ins over a channel
  that does not show the sender, keep no record of senders, network addresses,
  or arrival times, have members check in at varied times in the month, and
  publish the count once, after the month closes.
- Fetching the opening value can itself show who is active. The curator
  publishes it where anyone can read it, such as a public relay, and members
  fetch it over a channel that does not show the reader.
- A ring key is a receipt: whoever holds a member's key can tell from the key
  images which months that member checked in, and a member who keeps one can
  show either. Have members destroy each month's key once that month's count is
  published. Destroying keys protects members only while every member destroys
  theirs, as a member who keeps one can show whether they checked in, which
  narrows down the rest. Nobody can check that a key was destroyed, and a key
  derived from one the member keeps can be derived again, so ring keys are
  fresh and random.

## Size

Each signature carries one ring-signature response for every ring member, so the
event grows with the ring's size times the number of members who check in, and
relays cap event size: a stock strfry relay turns away an event over 64 KiB.
With this page's example subject, 25 check-ins from a ring of 25 came to 63,088
bytes as a signed event, within that cap, and 26 from a ring of 26 to 67,383
bytes, over it. A larger roster can publish fewer check-ins in one event: at
most 22 from a ring of 30, 14 from a ring of 50, and 7 from a ring of 100, and a
longer subject lowers those. So a count of a large roster stops at what one
event can carry, whatever the number who checked in. The count rides on `rank`,
which strict validation caps at 100, so a count of 101 fails NIP-85 validation,
though one event reaches the relay's limit long before that. Size the ring to
the event limit of the relays in use, and do not promise a count that one event
cannot carry.

## What to publish

- Before a run of months opens, the curator publishes the schedule, with when
  each month's count is published and when it is due, the time from which
  verifiers pin that month, and each month's ring. When each month opens, it
  publishes that month's opening value, signed by its key.
- A kind 30385 assertion for each month from
  `aggregateIdentifierContributions`, with the subject in `d`, `40013` in `k`,
  `veil-agg` set to `sum`, and `rank` equal to the number of check-ins. The
  aggregator lists the contributions in key-image order.
- Published once, after the month closes, under a key used for this profile
  only, named in the deployment policy's `acceptedPublishers`. `k` is not part
  of an event's relay address, which is its kind, its publisher, and its `d`
  tag.
- A NIP-40 `expiration` at the time the next month's count is due. It bounds
  the count's life only while the publisher is named in `acceptedPublishers`,
  as the circle does not sign the tag.
- Nothing in the subject, the content, or the tags that names a member.

## Implementation recipe

1. The curator names the roster and publishes the schedule: for example, a
   month's check-ins close at its end, its count is published on the first day
   of the next month, and it is due from the start of the second, when
   verifiers pin it. Before a run of months opens, each member enrols a fresh
   random key for each month, and the curator publishes each month's ring.
2. When a month opens, the curator publishes its opening value. A member who is
   active checks in once, at a time of their choosing in the month, with
   `{ rank: 1 }` from `contributeIdentifierAssertion` under the profile's `k`,
   over a channel that does not show the sender.
3. Once the month closes, the collector aggregates the check-ins with
   `{ aggregate: 'sum' }` and
   `contributionBounds: { rank: CIRCLE_LIVENESS_PROFILE.metrics[0].contribution }`,
   and publishes the count once.
4. The curator reads each month's count against the size of the ring, as a
   trend, and forms the roster's circles again, or winds them down, when too few
   members remain active for them to give cover.
5. Members destroy each month's key once its count is published.

## Worked example

The roster, its id, the opening value, and the keys in this example are
stand-ins, which is why the example can go to a public relay. It is April's
count, published on the first of May, as the schedule in the recipe sets: five
of the eight members checked in.

<!-- use-case-example: circle-liveness -->

## Deployment policy

A verifier names the month's circle, the publisher, the subject, how long a
count stands, and the one metric it accepts. A count is read, not tripped, so
the policy keeps the profile's threshold:

```ts
const policy = createDeploymentPolicy(CIRCLE_LIVENESS_PROFILE, {
  acceptedCircleIds: [aprilCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: 'liveness:members.club.example:2026-04:760ae5f3707b961703391040d043833b',
  maxAgeSeconds: 33 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

The worked example's five check-ins pass this policy. A count published on the
first of a month stands until the next month's count is due on the second of
the next, so `maxAgeSeconds` of 33 days covers the longest month with a day to
spare. `rejectUnknownMetrics: true` refuses every metric that `metricPolicies`
does not name, so `rank` must be named there: set alone, it refuses the
profile's own metric too. The profile verifier refuses an assertion that holds
a signed metric the profile does not list, unless `metricPolicies` names it,
whether or not the switch is set. The policy reads `k` from the profile. Each
month has its own ring, so name the next month's circle in
`acceptedCircleIds`, and pin its subject, when its count is due.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the roster's subject for the latest month whose
  count is due, with the opening value from the curator's announcement, and
  `k` equal to `40013`.
- The ring is the one published for that month, and the assertion came from
  the publisher named in `acceptedPublishers`.
- `veil-agg` is `sum`, every check-in is exactly 1, and `rank` matches the
  recomputed sum. The profile bounds each check-in and requires it, so it turns
  away the whole proof when any signature lacks a `rank` or gives another
  value.
- The assertion is fresh under the policy's window and has not expired.

## What this proves

- At least the threshold of distinct members of the month's ring signed the
  month's subject, opening value included, each counted once. Where the curator
  kept that value back until the month opened, they signed after it opened:
  that is the curator's promise, not the proof's.
- The published count matches the signed check-ins.
- Proof v2 binds each check-in to kind 30385, the `40013` namespace, and the
  subject.

## What not to claim

- Do not claim the count shows what members did. It shows that their keys
  signed the month's subject.
- Do not claim the count shows that members hold their keys in any other
  circle.
- Do not claim the count shows which members are active, or that the same
  members were active from one month to the next.
- Do not claim a month with no count had nobody active. Fewer than three may
  have checked in, or the count may not have been published.
- Do not claim the proof hides who checked in when every member of the ring
  did, or from a collector that sees who sends each check-in.

## Failure handling

- Reject a count for another roster or month, under another `k`, from another
  circle or an unknown one, from a publisher not in `acceptedPublishers`, or
  stale.
- Treat a month with no count as unknown, not as a month with nobody active.
- When members join or leave, form the next run's rings from the roster as it
  then stands.
- If a member's key is seized or leaks, assume the months it checked in are
  known, and form a new run of rings: the member holds the rest of the run's
  keys.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A proof does not say which profile it was made for, so the circle gives it its meaning, and a ring drawn from those who enrol counts who enrolled. | Form the ring for liveness only, from member keys that no other circle uses, enrolled for the run before it opens, and name the publisher in `acceptedPublishers`. |
| A low count shows how few members are active, which narrows who could have signed the roster's other proofs. | Where those proofs rely on every member's cover, keep the count within the roster. |
| A contribution signs no time, so a member could sign a later month ahead of time. | End each month's subject with an opening value the curator publishes only once the month opens, and pin the subject with that value. |
| A count below the size of the ring shows that some members did not check in, and one equal to it shows that all did. | Keep the ring well above the threshold, read the count as members out of the size of the ring, and draw no conclusion about any one member from it. |
| A collector that sees who sends each check-in keeps the log the count means not to keep, and fetching the opening value can show who is active. | Collect over a channel that does not show the sender, publish the opening value where anyone can read it and have members fetch it over a channel that does not show the reader, keep no record of senders, addresses, or arrival times, and publish the count once, after the month closes. |
| A ring key is a receipt of the months its holder checked in. | Use a fresh random key for each month, used in that month's ring only, have every member destroy it once the count is published, and form a new run when a key is seized or leaks. |
| The event grows with the ring's size times the check-ins, and relays cap event size. | Size the ring to the event limit of the relays in use: within 64 KiB, at most 22 check-ins from a ring of 30, 14 from 50, and 7 from 100. |
| The count rides on `rank`, which strict validation caps at 100. | One event reaches a 64 KiB relay limit long before that. A count above 100 fails NIP-85 validation. |
| A count goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Pin the latest month whose count is due, raise `maxAgeSeconds` until the next is due, set a NIP-40 `expiration`, and name the publisher in `acceptedPublishers`. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Which roster is counted, and who curates it?
- Who sees the count: the roster only, or a wider audience?
- How few active members are too few for the roster's circles to give cover?
- How long is a run, and when are its keys enrolled?
