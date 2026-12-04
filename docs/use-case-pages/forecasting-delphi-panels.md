# Forecasting and Delphi panels

Use this when a panel of experts gives the probability that a question resolves
yes, in one round or in several, and wants each round's median without the
proof showing which expert gave which value. A Delphi panel shows its experts
each round's values before the next, and the method rests on their not knowing
whose value is whose. A panel is small and usually named, so most of this page
is about what the proof cannot hide.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion, with `k = 40009`.
- Subject: one question for one round, as
  `forecast:<panel id>:<question id>:r<round>`.
- Canonical helper: none. Build the subject as below, and copy it from the
  round's announcement.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Metric: `rank` as the expert's probability, in per cent, that the question
  resolves yes under the criteria the panel publishes with it, from 0 to 100
  in steps of 10, aggregated by median.
- Threshold: three distinct signers. The ring needs at least four members, so
  that one has not answered, and well more than that in practice.

This is not [evaluator panels](./evaluator-panels.md), where judge models score
an output that already exists under a rubric, or
[source corroboration](./source-corroboration.md), where a circle stands behind
a source it knows. A forecasting panel judges a question that has not
resolved, round by round, and its median can be checked against the outcome
later.

The `k` value is `40009`. No kind in the NIPs registry names a forecast, and
NIP-73 has no type for a question put to a panel by round, so the profile
takes the next number in nostr-veil's block from 40000, a nostr-veil profile
namespace. No other built-in profile uses `40009`, and proof v2 binds `k`.

## Subject design

- Build the subject from three parts: the panel's id, the question's id, and
  the round, as `r1`, `r2`, and so on. The panel's id is a name under a domain
  the panel holds, such as `panel.example`, in lower case. The question's id is
  a short name the panel gives it, such as `q-0042`. Neither holds a colon.
- Publish each question with its resolution criteria and its date before the
  first round. The proof does not say what a question asks or how it
  resolves. Keep its wording and its id the same through every round, and give
  a reworded question a new id.
- The panel publishes each round's exact subjects before it opens, and experts
  copy them.
- Each question in each round is a subject of its own, and each round has a
  ring of its own, which gives the values for every question of the round:
  each expert enrols a fresh random key for the round, used in that ring only.
  The key images of an expert's values in two rounds differ and do not link
  them, and a value from one round cannot count in another.
- The identifier format accepts any string, so the verifier pins the expected
  subject for the panel, question, and round it asks about.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the circle member keys that no other circle uses, and name
  the publisher in the deployment policy's `acceptedPublishers`.

## Rounds

In a Delphi panel the experts see the last round's values and median before
they give their next. The assertion carries every value, so the panel can show
the experts exactly what it published, and nothing that ties a value to an
expert. That feedback shows more than a median:

- Every value of the last round, so how far the panel disagreed, and whether
  any expert stood apart.
- Which values moved between rounds. In a small panel, a value that moved from
  80 to 40 can point to whoever is known to have changed their view, though
  the key images of the two rounds do not link them.
- The last round's median, which can draw values towards it whether or not an
  expert changed their mind. Values that come together over the rounds show
  agreement within the panel, not that the median is right.

Delphi panels often ask for reasons with each value. An expert's wording, or a
source only they would cite, can show who wrote it, so keep reasons out of the
assertion. Where the panel shares reasons between rounds, collect them apart
from the values, take out what can name their author, and share them without
the values they came with.

## What the convenor and the panel can tell

A panel is small and usually named: its convenor chose its experts, and its
experts may know each other's published views. It follows that:

- The ring lists the keys of the experts who enrolled for the round. With keys
  used in this ring only, it shows how many enrolled, not who, but the
  convenor knows who could have.
- Every value is public, and coarse steps hide a value only from those who do
  not know the facts behind it. An expert known for a view, from their own
  papers or talks, can be matched to the value that fits it.
- A value from every member of the ring shows that each took part, and a
  collector that sees who sends each value knows who gave it.
- The proof does not show whose probability was whose, so it cannot score one
  expert's record: only the panel's median can be checked against the outcome.
- A ring key is a receipt: it shows whether its holder answered and what they
  gave, so anyone who can press experts to show their keys can find who gave
  which value. Nobody can check that a key was destroyed, and a key derived
  from one the expert keeps can be derived again.

So the ring needs at least one member more than the number who answer, or
every expert is known to have answered: four under the profile's threshold of
three, and one more than any threshold a deployment sets. Publish a round only
once well more experts have answered than the threshold, collect each value
apart from the expert's others, over a channel that does not show the sender,
and treat every value as visible to the convenor and to the panel. Have each
expert answer with a fresh random key for each round, not one derived from a key
they keep, and destroy it once the values are collected. That protects those who
answered only while those who did not answer destroy theirs too: an expert who
keeps a key can clear themselves, which narrows down the rest.

## What to publish

- A kind 30385 assertion for each question in each round, created with
  `aggregateIdentifierContributions`, with the subject in `d` and `40009` in
  `k`. The aggregator lists the contributions in key-image order.
- A `rank` from 0 to 100 in steps of 10. Collectors refuse any rank that is not
  a multiple of 10, and a contribution that carries any other metric. Every
  value is public and the profile's bound checks only the range, so a value
  between the steps, such as 37, or a second metric can single out its author,
  and shows whoever told an expert which value to give whether they gave it.
  With an even number of values the median can fall between two steps: 30 and
  40 publish 35.
- Nothing until well more experts have answered than the threshold.
- The median is the panel's judgement in that round, not the chance that the
  event happens, and not evidence about it. Publish it beside the question, its
  resolution criteria, and the round.
- Publish under a key used for this profile only. `k` is not part of an
  event's relay address, which is its kind, its publisher, and its `d` tag.
- The profile allows 300 seconds after `created_at`, so a median goes stale
  five minutes after it is published. Set `maxAgeSeconds` in the deployment
  policy to how long a round's median should stand, such as until the
  question resolves. A NIP-40 `expiration` bounds its life only while the
  publisher is named in `acceptedPublishers`, as the circle does not sign the
  tag.
- No reasons, names, or sources in the subject, the content, or the tags.

## Implementation recipe

1. The convenor publishes each question with its resolution criteria and date.
   For each round, a curator the panel trusts admits a fresh random key from
   each expert, and the panel publishes the round's subjects before it opens.
2. An expert gives a probability with `contributeIdentifierAssertion` under the
   profile's `k`, over a channel that does not show the sender. The collector
   refuses any rank that is not a multiple of 10.
3. Once well more experts have answered than the threshold, the publisher
   aggregates with proof v2 and
   `contributionBounds: { rank: FORECASTING_DELPHI_PANELS_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof.
4. In a Delphi panel, the experts see the published values and median before
   the next round, which has a new subject and a new ring.
5. Once the question resolves, the panel shows the outcome beside its medians.

## Worked example

The panel and the question in this example are made up, which is why the
example can go to a public relay.

<!-- use-case-example: forecasting-delphi-panels -->

## Deployment policy

A verifier names the round's circle, the publisher, the subject, how long a
median stands, and the one metric it accepts. A panel that wants more experts
behind a median raises the threshold, as here, and keeps the ring well above
it:

```ts
const policy = createDeploymentPolicy(FORECASTING_DELPHI_PANELS_PROFILE, {
  acceptedCircleIds: [roundCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: 'forecast:panel.example:q-0042:r2',
  maxAgeSeconds: 90 * 24 * 60 * 60,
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
three experts, so it would fail this policy's threshold of five. Each round
uses fresh ring keys, so the next round's ring is a new circle: name it in
`acceptedCircleIds` when its values are published.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the panel, question, and round asked about, and
  `k` equal to `40009`.
- The circle is the one formed for that round, and the assertion came from the
  publisher named in `acceptedPublishers`.
- The signers meet the deployment's threshold. The verifier sets nothing aside
  for an identifier.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks a rank. Aggregate with the same bound, which refuses
  such a contribution, naming its index, before anything is published. The
  bound checks only the range, not the steps. A bare `verifyProof` checks it
  only when passed the same `contributionBounds`.

## What this proves

- Distinct members of the round's ring gave a probability for the same
  question in the same round.
- The published `rank` matches the median of the signed probabilities.
- Proof v2 binds each value to kind 30385, the subject, and the `40009`
  namespace.

## What not to claim

- Do not claim the median is the chance that the event happens, or that the
  panel is right. It is the panel's judgement in that round.
- Do not claim the experts reached their values independently. In a Delphi
  panel each has seen the last round's values, and experts can confer.
- Do not claim any one expert's record. The proof does not show whose value
  was whose.
- Do not claim the convenor or the panel cannot tell who gave a value. They can
  know each expert's views, so a value from a few points at those few, and a
  value that fits a known view points at whoever holds it.
- Do not claim the proof hides who took part when every member of the ring
  answers, or from a collector that sees who sends each value.

## Failure handling

- Reject assertions about another panel, question, or round, under another
  `k`, from another circle or an unknown one, below the threshold, from an
  unnamed publisher, or stale.
- Treat a round with too few values to publish as unknown.
- Once a question resolves, show the outcome beside the panel's medians, and
  do not read a miss as a finding against any expert.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| The proof does not say what a question asks or how it resolves, and a reworded question asks something else. | Publish each question with its resolution criteria and date before the first round, keep its wording and id through every round, and give a reworded question a new id. |
| Experts see the last round's values, so a value that moves can point to whoever is known to have changed their view, and the last median can draw values towards it. | Give each round a subject and a ring of its own, show experts the published values and median and nothing that ties a value to an expert, and read values that come together as agreement, not as evidence. |
| An expert's reasons, or the sources they cite, can show who wrote them. | Keep reasons out of the assertion, and share them between rounds, if at all, apart from the values and without what can name their author. |
| A panel is small and usually named, and its convenor and members can know each expert's views. | Publish a round only once well more experts have answered than the threshold, and treat every value as visible to the convenor and the panel. |
| A ring key is a receipt: it shows whether its holder answered and what they gave. Nobody can check that a key was destroyed, and a key derived from one the expert keeps can be derived again. | Have each expert answer with a fresh random key for each round and destroy it once the values are collected, which protects those who answered only while those who did not destroy theirs too. Name each round's circle in the deployment policy, and treat a demand to show a key as retaliation. |
| The identifier format accepts any string. | Publish each round's exact subjects before it opens for experts to copy, and pin the expected subject. |
| Every value is public, and the bound checks only the range, so a second metric or a value between the steps can single out its author. | Refuse any metric but `rank` and any rank that is not a multiple of 10 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A median goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| A value from every member shows who took part, and a collector can see who sent each value. | Keep the ring well above the threshold, and collect values over a channel that does not show the sender. |
| One ring gives values for every question of a round, and a collector that receives an expert's values together can link them. | Collect each value apart from the expert's others, over a channel that does not show the sender or tie one value to the next. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Who sits on the panel, and who chooses them?
- How many rounds does a question have, and what do experts see between them?
- How many experts must answer before a round's median is published?
- How long does a median stand, and how is the outcome shown once a question
  resolves?
