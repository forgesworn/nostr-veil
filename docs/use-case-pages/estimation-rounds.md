# Estimation rounds

Use this when a team estimates the size of an item of work, every member at
once so that no estimate anchors the others, and wants each round's median
without the proof showing who gave which estimate. A team is small and its
members know how each of them tends to estimate, so most of this page is about
what the proof cannot hide.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion, with `k = 1621`.
- Subject: one item of work for one round, as
  `estimate:<team id>:<item id>:r<round>`.
- Canonical helper: none. Build the subject as below, and copy it from the
  round's announcement.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Metric: `rank` as the member's estimate of the item's size in points, on the
  deck the profile fixes, aggregated by median: 0, 1, 2, 3, 5, 8, 13, 20, 40,
  or 100.
- Threshold: three distinct signers. The ring needs at least four members, so
  that one has not estimated, and well more than that in practice.

This is not [evaluator panels](./evaluator-panels.md), where judge models score
how good an output is once it exists. An estimation round asks how big an item
of work is before anyone does it, and a round whose estimates spread widely is
estimated again under a subject of its own.

The `k` value is `1621`, NIP-34's kind for an issue, an item of work as the
subject is. Here it is a nostr-veil profile namespace, not a NIP-73 type:
NIP-73 has no type for an item on a team's backlog. An item need not be a
NIP-34 issue: the subject names it by the id the team's tracker gives it. No
other built-in profile uses `1621`, and proof v2 binds `k`.

## Subject design

- Build the subject from three parts: the team's id, the item's id, and the
  round, as `r1`, `r2`, and so on. The team's id is a name for the team under a
  domain the organisation holds, such as `platform.org.example`, in lower case.
  The item's id is the one the team's tracker gives it, in lower case, such as
  `item-42`. Neither holds a colon.
- The team publishes each round's exact subjects before it opens, and members
  copy them.
- Each round is a subject of its own. A round whose estimates spread widely is
  discussed and estimated again under a new subject, so its estimates have key
  images of their own and cannot count in the next round.
- The ring is formed for the team's estimation session, from a fresh random key
  each member enrols for the session, used in that ring only, and it estimates
  every item and round of the session. Each item and round has key images of
  its own, which do not link one member's estimates to each other. Accept only
  the circle formed for that team and session.
- The identifier format accepts any string, so the verifier pins the expected
  subject for the team, item, and round it asks about.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the circle member keys that no other circle uses, and name
  the publisher in the deployment policy's `acceptedPublishers`.

## Anchoring and the spread

An estimation round has each member give an estimate at the same moment, so
that nobody anchors on another's number. Here the collector sees each estimate
as it arrives: showing none until the round closes is its promise, not the
proof's. Choose a collector the team trusts, show no estimate before the round
closes, and publish the round's estimates together once it does.

The proof does not show who gave the highest or the lowest estimate, so the
team cannot ask them why unless they choose to say, and a round whose estimates
spread widely is where that matters most. Discuss a wide spread as a team, let anyone
who wants to explain an estimate do so, and estimate again in a new round
rather than ask who gave which value.

## What the team can tell

A team is small, and membership of its ring is no secret: its lead and its
members know who is on it, and how each of them tends to estimate. It follows
that:

- The ring lists the keys of the members who enrolled for the session. With
  keys used in this ring only, it shows how many enrolled, not who, but the
  team knows who could have.
- Every estimate is public. The assertion carries each signed value as well as
  the median, and coarse steps hide a value only from those who do not know the
  facts behind it: a member known to estimate high can be matched to the 40.
- Each member who estimated knows their own value and can take it out of the
  rest.
- An estimate from every member of the ring shows that each took part, and a
  collector that sees who sends each estimate knows who gave it.
- A ring key is a receipt: it shows whether its holder estimated and what they
  gave, so a lead who can press members to show their keys can find who gave
  which estimate. Nobody can check that a key was destroyed, and a key derived
  from one the member keeps can be derived again.

So the ring needs at least one member more than the number who estimate, or
every member is known to have estimated: four under the profile's threshold of
three, and one more than any threshold a deployment sets. Publish a round only
once well more members have estimated than the threshold, collect each
estimate apart from the member's others, over a channel that does not show the
sender, and treat every value as visible to the lead and the team. Have each
member estimate with a fresh random key for each session, not one derived from a
key they keep, and destroy it once the session's estimates are collected. That
protects those who estimated only while those who did not estimate destroy
theirs too: a member who keeps a key can clear themselves, which narrows down
the rest.

## What to publish

- A kind 30385 assertion for each item and round, created with
  `aggregateIdentifierContributions`, with the subject in `d` and `1621` in
  `k`. The aggregator lists the contributions in key-image order.
- A `rank` on the deck above, stated before anyone estimates. Collectors
  refuse any rank off the deck, and a contribution that carries any other
  metric. Every value is public and the profile's bound checks only the range,
  so an estimate off the deck, such as 6, or a second metric can single out its
  author, and shows whoever told a member which value to give whether they gave
  it. With an even number of estimates the median can fall between two values
  on the deck: 5 and 8 publish 7.
- Nothing until the round closes and well more members have estimated than the
  threshold.
- The median is the team's estimate in that round, not a commitment, not a
  deadline, and not a measure of anyone's work. The subject names the team and
  the item, so keep the assertion on the team's own relay.
- Publish under a key used for this profile only. `k` is not part of an
  event's relay address, which is its kind, its publisher, and its `d` tag.
- The profile allows 300 seconds after `created_at`, so a median goes stale
  five minutes after it is published. Set `maxAgeSeconds` in the deployment
  policy to how long a round's median should stand, such as until the item is
  planned. A NIP-40 `expiration` bounds its life only while the publisher is
  named in `acceptedPublishers`, as the circle does not sign the tag.
- No names and no comments in the subject, the content, or the tags.

## Implementation recipe

1. The team agrees a collector it trusts, and for each session a curator admits
   a fresh random key from each member and publishes the session's subjects
   before each round opens.
2. A member estimates with `contributeIdentifierAssertion` under the profile's
   `k`, over a channel that does not show the sender. The collector refuses any
   rank off the deck and shows no estimate before the round closes.
3. Once the round closes and well more members have estimated than the
   threshold, the publisher aggregates with proof v2 and
   `contributionBounds: { rank: ESTIMATION_ROUNDS_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof.
4. The team reads the median beside the spread. Where the estimates spread
   widely, it discusses the item and estimates again in a new round.
5. Members destroy their keys once the session's estimates are collected.

## Worked example

The team and the item in this example are made up, which is why the example
can go to a public relay. A real round stays on the team's own relay.

<!-- use-case-example: estimation-rounds -->

## Deployment policy

A verifier names the session's circle, the publisher, the subject, how long a
median stands, and the one metric it accepts. A team that wants more estimates
behind a median raises the threshold, as here, and keeps the ring well above
it:

```ts
const policy = createDeploymentPolicy(ESTIMATION_ROUNDS_PROFILE, {
  acceptedCircleIds: [sessionCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: 'estimate:platform.org.example:item-42:r1',
  maxAgeSeconds: 14 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 5,
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

`rejectUnknownMetrics: true` refuses every metric that `metricPolicies` does not
name, so `rank` must be named there: set alone, it refuses the profile's own
metric too. The profile verifier refuses an assertion that holds a signed metric
the profile does not list, unless `metricPolicies` names it, whether or not the
switch is set. The policy reads `k` from the profile. The worked example has
three estimates, so it would fail this policy's threshold of five. Each session
uses fresh ring keys, so the next session's ring is a new circle: name it in
`acceptedCircleIds` when its estimates are published.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the team, item, and round asked about, and `k`
  equal to `1621`.
- The circle is the one formed for that team's session, and the assertion came
  from the publisher named in `acceptedPublishers`.
- The signers meet the deployment's threshold. The verifier sets nothing aside
  for an identifier.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks a rank. Aggregate with the same bound, which refuses
  such a contribution, naming its index, before anything is published. The
  bound checks only the range, not the deck. A bare `verifyProof` checks it
  only when passed the same `contributionBounds`.

## What this proves

- Distinct members of the session's ring estimated the same item in the same
  round.
- The published `rank` matches the median of the signed estimates.
- Proof v2 binds each estimate to kind 30385, the subject, and the `1621`
  namespace.

## What not to claim

- Do not claim the item is the size the median says. It is the team's
  estimate in that round.
- Do not claim the estimates were made before anyone saw another. That rests on
  the collector.
- Do not claim the median is a commitment, or a measure of anyone's work.
- Do not claim the team cannot tell who estimated. Its members know how each
  of them tends to estimate, so an estimate from a few points at those few.
- Do not claim the proof hides who took part when every member of the ring
  estimates, or from a collector that sees who sends each estimate.

## Failure handling

- Reject assertions about another team, item, or round, under another `k`,
  from another circle or an unknown one, below the threshold, from an unnamed
  publisher, or stale.
- Treat a wide spread as a reason to discuss the item and estimate again, not
  as a reason to ask who gave which value.
- Treat an item without a published median as unestimated.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| The collector sees each estimate as it arrives, so holding them back until the round closes is its promise, not the proof's. | Choose a collector the team trusts, show no estimate before the round closes, and publish the round's estimates together. |
| The proof does not show who gave the highest or the lowest estimate, so the team cannot ask them why. | Discuss a wide spread as a team, let anyone explain an estimate who wants to, and estimate again in a new round. |
| A team is small, and its lead and its members know how each of them tends to estimate. | Publish a round only once well more members have estimated than the threshold, and treat every value as visible to the lead and the team. |
| An estimate can be read as a commitment, or used to judge whoever does the work. | Use the median to plan, not to set deadlines or to judge members, and keep the assertion on the team's own relay. |
| A ring key is a receipt: it shows whether its holder estimated and what they gave. Nobody can check that a key was destroyed, and a key derived from one the member keeps can be derived again. | Have each member estimate with a fresh random key for each session and destroy it once the estimates are collected, which protects those who estimated only while those who did not destroy theirs too. Name each session's circle in the deployment policy, and treat a demand to show a key as retaliation. |
| The identifier format accepts any string. | Publish each round's exact subjects before it opens for members to copy, and pin the expected subject. |
| Every value is public, and the bound checks only the range, so a second metric or an estimate off the deck can single out its author. | Refuse any metric but `rank` and any rank but 0, 1, 2, 3, 5, 8, 13, 20, 40, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A median goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| An estimate from every member shows who took part, and a collector can see who sent each estimate. | Keep the ring well above the threshold, and collect estimates over a channel that does not show the sender. |
| One ring gives estimates for every item and round of a session, and a collector that receives a member's estimates together can link them. | Collect each estimate apart from the member's others, over a channel that does not show the sender or tie one estimate to the next. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Who collects the estimates, and who curates the ring?
- How wide a spread sends an item to a new round?
- How many estimates must a round have before its median is published?
- How long does a median stand?
