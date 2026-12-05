# Emergency pause calls

Use this when the members of a security council can call a pause on a named
system, such as a payment service or a release pipeline, and a pause guard that
the system's operator runs should pause it once enough distinct members have
called, without the proof showing which. Whoever is hurt by a pause may go
after whoever called it, so read who can see what first.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion, with `k = 40015`.
- Subject: one call to pause one system, as
  `pause:<system id>:<YYYYMMDDTHHMMZ>`, the UTC minute the call opens.
- Canonical helper: none. Copy the subject from the call's announcement.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `reaction_cnt` as a call. A member who calls the pause contributes
  exactly 1, so the published value is the number of calls and equals
  `distinctSigners`. It is a count, not a score. Refuse a contribution that
  carries any other metric when collecting. The profile verifier refuses an
  assertion that holds one, as it refuses any signed metric the profile does
  not list unless the deployment policy names it in `metricPolicies`.
- Threshold: three distinct signers in the profile. A deployment sets it as
  below.

This is not a [sign-off quorum](./release-merge-signoff-quorums.md), where
maintainers approve one exact commit before it is merged, at a pace the project
sets. A pause call is raised against a running system in a hurry. Its subject
is chosen by whoever opens it, so the guard checks the subject before pinning
it, and the count is published the moment it reaches the threshold.

Unlike a flag, a pause call is acted on at once, by a guard the system's
operator runs: the guard pauses the named system within minutes of the call
opening, acts on each call only once, and leaves the operator to review the
pause and lift it.

Of the other liveness pages, a [warrant canary](./threshold-warrant-canaries.md),
a [dead-man quorum](./dead-man-quorums.md), [circle liveness](./circle-liveness.md),
and a [confidence renewal](./confidence-renewals.md) each count once a period,
under a subject the curator publishes. A pause call is counted once, under a
subject a council member opens.

The `k` value is `40015`, a nostr-veil profile namespace from its block of
40000 upwards, with no meaning outside this profile. No kind in the NIPs
registry names a call to pause a system, and NIP-73 has no type for one. No
other built-in profile uses `40015`, and proof v2 binds `k`.

## The trip point

- Called: the pause guard holds, from the collector named in
  `acceptedPublishers`, a count for a call on its own system that opened within
  its window, that it has not acted on before, from the council's circle, which
  meets the deployment's threshold and was published within the last five
  minutes.
- Not called: anything else. Below the threshold the collector publishes
  nothing, and calls that never reach it lapse with their minute.
- Set `minDistinctSigners` in the deployment policy above the number of members
  who could err or be taken together, and below the number who can be reached
  at short notice. Under a threshold below the size of the council, one
  member's silence does not stop a call that the threshold of others make.
  Under a threshold equal to it, any one member's silence, or one member who
  cannot be reached, stops every call, which gives each member a veto. Under a
  low threshold, a member who errs, or whoever holds a stolen key, needs few
  others to pause the system.
- The profile's own threshold is three, so a bare profile check passes three
  calls whatever the council's size. The trip point is in the deployment
  policy, not in the profile.
- The pause guard acts: it pauses the system and tells the operator at once.
  The operator reviews the pause and lifts it when no cause is found. Make a
  pause cheap to reverse: a call made in error, or by members acting together,
  pauses the system as surely as a sound one.

## Who can see what

- The council's cover holds only among the members who could have signed when
  the call opened. Members who were asleep, travelling, or out of reach could
  not have, and where exactly the threshold of members could be reached, every
  one of them called.
- The ring is public and a council is often named, so the ring shows who could
  have called. The council needs at least one member more than the threshold,
  or a call at the threshold shows that every member called, and well more in
  practice.
- A collector that sees who sends each call knows who called and when. Collect
  calls over a channel that does not show the sender, and keep no record of
  senders, network addresses, or arrival times. The count is published the
  moment it reaches the threshold, so its time shows when the last of the
  callers signed.
- Everyone who reads the council's channel knows who opened a call, as the
  opener announces it there.
- Whoever holds a member can make them call, or stop them, and anyone or
  anything holding a member's key can sign with it.
- A call can be signed for a later minute ahead of time: the minute in the
  subject is the call's, and the guard acts on it once that minute is in its
  window. So a count does not show when its callers signed.
- A ring key is a receipt: whoever holds a member's key can tell from the key
  images which calls they made. Give the council fresh random keys used in its
  ring only, not derived from keys members keep, form a new ring after each
  call the guard acts on and whenever a member leaves, and have members destroy
  the old keys. Destroying keys protects those who called only while those who
  did not destroy theirs too, as a member who keeps one can clear themselves
  and narrow down the rest. Nobody can check that a key was destroyed.

## Subject design

- Build the subject as `pause:<system id>:<YYYYMMDDTHHMMZ>`. The system id is a
  name for the system under a domain its operator holds, in lower case, such as
  `payments.example`, with no colon. The minute is the UTC minute the call
  opens, in ISO 8601's basic form, such as `20260505T1650Z`.
- The member who opens a call announces its exact subject to the council over
  the council's own channel, and members who agree copy it. Calls add up only
  under one subject.
- The minute is signed with each call, so a call that lapsed cannot count
  towards a later one, and the guard can tell an old call from a new one
  whatever the published `created_at` says.
- The guard cannot know a call's subject before it opens, so it does not pin a
  subject in advance. It checks the subject first, as below, and pins it only
  once it has.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the council member keys that no other circle uses, and name
  the collector in the deployment policy's `acceptedPublishers`.

## How the guard checks a call

1. Read the subject from the `d` tag.
2. Check that it names the guard's own system and a minute in the guard's
   window, such as the last 30 minutes by its clock, allowing 60 seconds ahead
   for clocks that differ, as the verifier does for `created_at`. A minute
   further ahead is outside the window. Check too that the minute is written as
   the UTC minute it names: write it back from the time it parses to, and refuse
   it where the two differ, as a minute such as `T1590Z`, or a day such as
   `20260431`, would otherwise be read as another.
3. Refuse a call it has already acted on, by its subject, keeping that record
   through restarts for the window and 60 seconds more.
4. Verify the assertion with that subject pinned as `expectedSubject`, the
   council's circle in `acceptedCircleIds`, the collector in
   `acceptedPublishers`, and the threshold, under the profile's 300-second
   window.
5. Pause the system, record the call as acted on, and tell the operator.

A replayed call fails step 2 once its minute leaves the window, and step 3
before then, so long as the guard's record outlives a restart. A call from
outside the council fails the circle check, one from another key fails the
publisher check, and one with too few calls fails the threshold.

## Size

Each signature carries one ring-signature response for every council member, so
the event grows with the council's size times the number of members who call,
and relays cap event size: a stock strfry relay turns away an event over 64 KiB.
With this page's example subject, 25 calls from a council of 25 came to 61,585
bytes as a signed event, within that cap, and 26 from a council of 26 to 65,822
bytes, over it, and a longer subject lowers that. A larger council holds fewer
calls in one event: 23 from a council of 30, 15 from one of 50, and 7 from one
of 100. The count rides on `reaction_cnt`, which strict validation, unlike
`rank`, does not cap at 100, but one event reaches the relay's limit long before
that. Size the council, and the threshold, to the event limit of the relays in
use, and do not set a threshold that one event cannot carry.

## What to publish

- Nothing until the count reaches the threshold.
- Then a kind 30385 assertion from `aggregateIdentifierContributions`, with the
  subject in `d`, `40015` in `k`, `veil-agg` set to `sum`, and `reaction_cnt`
  equal to the number of calls. The aggregator lists the contributions in
  key-image order.
- Published at once, under the collector's key, used for this profile only and
  named in the deployment policy's `acceptedPublishers`. `k` is not part of an
  event's relay address, which is its kind, its publisher, and its `d` tag.
- Keep the profile's 300-second window: a call is acted on at once or not at
  all, and the guard reads the minute in the subject as well.
- No reasons, names, or free text in the subject, the content, or the tags. The
  council shares what it found over its own channel.

## Implementation recipe

1. The operator names the system, its pause guard, the council, the collector,
   and the threshold. Each member enrols a fresh random key used in the
   council's ring only.
2. A member who sees cause to pause opens a call: they write the subject with
   the current UTC minute, announce it to the council, and contribute
   `{ reaction_cnt: 1 }` with `contributeIdentifierAssertion` under the
   profile's `k`, over a channel that does not show the sender.
3. Members who agree contribute to the same subject. The collector holds the
   calls, and once the count reaches the threshold it aggregates them with
   `{ aggregate: 'sum' }` and
   `contributionBounds: { reaction_cnt: EMERGENCY_PAUSE_CALLS_PROFILE.metrics[0].contribution }`,
   and publishes at once.
4. The pause guard checks the call as above, pauses the system, and tells the
   operator.
5. The operator reviews the pause and lifts it when no cause is found. The
   council forms a new ring and members destroy the old keys.

## Worked example

The system, its id, and the keys in this example are stand-ins, which is why
the example can go to a public relay. Four of the council's seven call a pause
in a call that opened three minutes and twenty seconds before it was
published, and the deployment policy below sets the threshold to four.

<!-- use-case-example: emergency-pause-calls -->

## Deployment policy

The guard builds a policy for each call once its own checks pass, naming the
council's circle, the collector, the call's subject, the one metric it accepts,
and the threshold:

```ts
const policy = createDeploymentPolicy(EMERGENCY_PAUSE_CALLS_PROFILE, {
  acceptedCircleIds: [councilCircleId],
  acceptedPublishers: [collectorPubkey],
  expectedSubject: callSubject, // read from d once the guard's checks pass
  metricPolicies: { reaction_cnt: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 4,
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

The worked example's four calls pass this policy, and three fail it with
`proof.threshold_not_met`. The policy keeps the profile's 300-second window, so
a call published more than five minutes before the guard reads it fails with
`assertion.stale`. `rejectUnknownMetrics: true` refuses every metric that
`metricPolicies` does not name, so `reaction_cnt` must be named there: set
alone, it refuses the profile's own metric too. The profile verifier refuses an
assertion that holds a signed metric the profile does not list, unless
`metricPolicies` names it, whether or not the switch is set. The policy reads
`k` from the profile. After the council forms a new ring, name its circle in
`acceptedCircleIds`.

## What to verify

- The guard's own checks: the subject names its system and a minute in its
  window, and it has not acted on the call before.
- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the call's subject and `k` equal to `40015`.
- The ring is the council's current circle, and the assertion came from the
  collector named in `acceptedPublishers`.
- `veil-agg` is `sum`, every call is exactly 1, and `reaction_cnt` matches the
  recomputed sum. The profile bounds each call and requires it, so it turns
  away the whole proof when any signature lacks a `reaction_cnt` or gives
  another value.
- The count meets the threshold, and the assertion was published within the
  last five minutes.

## What this proves

- At least the threshold of distinct members of the council's ring called a
  pause on the same system in the same call, each counted once.
- The published count matches the signed calls.
- Proof v2 binds each call to kind 30385, the `40015` namespace, and the
  subject, with its system and minute.

## What not to claim

- Do not claim the pause is needed. As few members as the threshold can call
  one in error, or together.
- Do not claim the council members who called are hidden from anyone who knows
  which members could be reached when the call opened.
- Do not claim the callers are hidden from a collector that sees who sends each
  call, or that the time of the count says nothing.
- Do not claim a person called. Anyone or anything holding a member's key can
  sign with it, and whoever holds a member can make them call.
- Do not claim a count shows when its callers signed. A call can be signed for
  a later minute ahead of time.
- Do not claim the proof lifts the pause. That is for the operator.

## Failure handling

- Refuse a call on another system, outside the guard's window, already acted
  on, from another circle or an unknown one, below the threshold, from a
  publisher not in `acceptedPublishers`, or published more than five minutes
  before.
- Tell the operator about every pause, and lift it when the review finds no
  cause.
- Watch how often calls are made. Key images do not link one member's calls to
  one another.
- If a member's key is seized or leaks, form a new ring, and assume the calls
  it signed are known.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| Calls add up only where every member signs the same subject. | Build the subject from the system and the UTC minute the call opens, announced by the member who opens it, and have members copy it. |
| The guard cannot know a call's subject in advance, and an old call can be published again. | Check the system and the minute against the guard's window, and that the minute is written as the minute it names, refuse a call already acted on, keeping that record through restarts for the window and 60 seconds more, then verify with the subject pinned. |
| A low threshold lets few members pause the system, and one equal to the council gives each member a veto. | Set `minDistinctSigners` above the number who could err or be taken together, and below the number who can be reached at short notice. |
| The `created_at` the guard reads is the collector's. | Keep the 300-second window, check the call's minute against the guard's own clock, and name the collector in `acceptedPublishers`. |
| Whoever is hurt by a pause may go after whoever called it, and the cover holds only among members who could have signed. | Keep the council well above the threshold, collect over a channel that does not show the sender, keep no record of senders, addresses, or arrival times, and publish nothing below the threshold. |
| A ring key is a receipt of the calls its holder made. | Use fresh random keys in the council's ring only, form a new ring after each call acted on and whenever a member leaves, and have every member destroy the old keys. |
| Everyone who reads the council's channel knows who opened a call. | Treat the opener as known to the council, and keep the channel to the council. |
| A call can be signed for a later minute ahead of time, so a count does not show when its callers signed. | Read the minute as the call's, not as the time each member signed. |
| A call in error pauses the system as surely as a sound one. | Make a pause cheap to reverse, have the operator review each pause, and watch how often calls are made. |
| Every contributed value is public. | Refuse any metric but `reaction_cnt` when collecting. |
| The event grows with the council's size times the calls, and relays cap event size. | Size the council and the threshold to the event limit of the relays in use: within 64 KiB, 25 who all call, or 7 from a council of 100. |
| A proof does not say which profile it was made for. | Give the council member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Which systems can the council pause, and who runs each guard?
- How many calls pause a system, and how long is the guard's window?
- Who reviews a pause, and how quickly can it be lifted?
- When does the council form a new ring?
