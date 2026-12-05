# Referee reports with a proven reviewer pool

Use this when a programme committee or an editorial board publishes referee
reports, and readers should be able to check that each came from the venue's
reviewer pool for the round. The proof leaves the signing key anonymous
within that pool. The chair knows the assignments and who sent the reports.
Anyone who knows the assignments or recognises the writing may still identify
a reviewer.

## Fit

- Status: supported today.
- NIP-85 kind: 30383 event assertion.
- Subject: the report's event id, in both `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helpers: `contributeEventAssertion`, then `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `rank` as a signature. Each reviewer who wrote the report, alone or
  with others, contributes exactly 1, so the published `rank` is the number of
  pool keys that stand behind the report and equals `distinctSigners`. Refuse a
  contribution that carries any other metric when collecting. The profile
  verifier refuses an assertion that holds one, as it refuses any signed
  metric the profile does not list unless the deployment policy names it in
  `metricPolicies`.
- Threshold: three signatures in the profile, as a report the paper's three
  reviewers write together gives. A report one reviewer writes alone carries
  one, and verifies under a deployment policy that sets
  `minDistinctSigners: 1`, as below. One signature is one pool key's word: it
  shows that one key of the pool stands behind the report, and nothing about
  how many reviewers agree with it.

This is not [research papers](./research-paper-review.md), where members of a
society score a version of a paper by its DOI and the median is the message:
here a reviewer stands behind their own report, and the message is that it
came from the pool. Nor is it
[co-signed advisories and statements](./co-signed-advisories-statements.md),
where a body co-signs a statement it issues under its own key: here the
count is usually one, and the report is its writers' own words, published by
the venue without their names.

## Subject design

- Post each report as an event that names the paper and the round and holds
  the report as its writers wrote it, and fix its id with
  `canonicalEventSubject`. A writer signs the id only after checking that the
  event holds their report unaltered.
- Do not edit a report after signing. A revised report is a new event and
  needs signing again.
- Form the ring from the round's whole reviewer pool, never from a paper's
  reviewers: each member enrols a fresh random key for the round, used in that
  ring only. A ring of a paper's three reviewers would name the writers to
  anyone who knows who had the paper. The ring needs at least four keys, so
  that a report three reviewers sign does not show that every key signed, and
  a pool should be far larger than any paper's reviewers.
- One ring signs every report of the round. Each report is a subject of its
  own, so a reviewer's signatures on two reports have different key images,
  and the aggregator lists the contributions in key-image order. A new round,
  such as the reviews of a revised paper, has new reports and a new ring of
  fresh keys.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the pool member keys that no other circle uses, and name
  the chair's publishing key in the deployment policy's `acceptedPublishers`.

## Who knows the ring, and what they learn

- The chair assigns the papers and receives the reports, so it knows who wrote
  each one. The proof hides nothing from it.
- Committee members often know who reviewed which paper. Keep the assignments
  within the committee, and never publish them: anyone who knows which
  reviewers had a paper can narrow its reports to those few.
- The pool is usually published, and the ring lists its keys for the round, so
  a paper's authors learn that a report came from one of the pool. A report's
  wording, its expertise, and the sources it cites can narrow that further, to
  the few in the pool who work on the paper's topic.
- A ring key is a receipt: a reviewer who did not sign a report can prove it,
  and a key seized later shows which reports it signed, so whoever can press
  every reviewer in the pool can find who signed. Nobody can check that a key
  was destroyed, and a key derived from one the reviewer keeps can be derived
  again.

So keep the pool well wider than any paper's reviewers, have reviewers keep
names, citations of their own work, and phrases they are known for out of a
report, publish reports only after the venue's decision, and have reviewers
destroy their keys once the round's reports are published. Destroying keys
protects those who signed only while those who did not destroy theirs too, as
a reviewer who keeps one can clear themselves and narrow down the rest. Do not
rely on the proof where reviewers can be made to show their keys.

## Conflicts of interest

The ring hides which pool key signed a report, a reviewer with a conflict
included, and any key of the pool can sign any report, so the proof cannot
show that a conflicted reviewer stayed out. Handle conflicts outside it: take
declarations before assigning papers, assign no paper to a reviewer with a
declared conflict, and have the chair publish only reports it received from a
paper's assigned reviewers, under its own key, named in `acceptedPublishers`.

## Size

Each signature carries one ring-signature response for every ring member, so
the event grows with the ring's size times the signatures, and relays cap
event size: a stock strfry relay turns away an event over 64 KiB. With this
page's subject, one signature fits a pool of up to 471 keys, and the three of a
joint report fit a pool of 100 with room to spare. A pool of 100 carries at
most 7 signatures, a pool of 50 14, and a pool of 30 21.

## What to publish

- The report, as an event naming the paper and the round.
- A kind 30383 assertion for each report from `aggregateEventContributions`,
  with the report's id in `d` and `e`, `veil-agg` set to `sum`, and `rank`
  equal to the number of pool keys that signed.
- Published by the chair, after the venue's decision, under a key used for
  this profile only, named in the deployment policy's `acceptedPublishers`.
  `k` is not part of an event's relay address, which is its kind, its
  publisher, and its `d` tag.
- A report is its writers' opinion of a paper, not a finding, and it can read
  as a judgement of the paper's authors, who are identifiable people. Publish
  it with the venue's decision, and the authors' response where the venue
  takes one, and keep appeals in the venue's own process.
- The profile allows 300 seconds after `created_at`, so a report's count goes
  stale five minutes after it is published. Set `maxAgeSeconds` in the
  deployment policy to how long a report should stand, such as while the
  review is open to readers. A NIP-40 `expiration` bounds its life only while
  the publisher is named in `acceptedPublishers`, as the circle does not sign
  the tag.
- No names in the assertion.

## Implementation recipe

1. Before the round, each member of the pool enrols a fresh random key, and the
   chair forms the round's ring from all of them, takes conflict declarations,
   and assigns papers.
2. A reviewer writes their report, checks the report event, and contributes
   `{ rank: 1 }` on its id with `contributeEventAssertion`, sending it to the
   chair, which already knows who wrote the report, over a channel no one else
   can watch. Reviewers who write one report together each contribute.
3. The chair aggregates with `{ aggregate: 'sum' }` and
   `contributionBounds: { rank: REFEREE_REPORTS_REVIEWER_POOL_PROFILE.metrics[0].contribution }`,
   which refuses a signature other than 1 rather than let it void the proof,
   and publishes the report and its assertion after the venue's decision.
4. Readers verify under the deployment policy below and read the report as
   coming from the pool.
5. Reviewers destroy their round keys once the round's reports are published.

## Worked example

The report's id and the pool's keys in this example are stand-ins, which is
why the example can go to a public relay. The paper's three reviewers wrote
one report together, from a pool of eight.

<!-- use-case-example: referee-reports-reviewer-pool -->

## Deployment policy

A verifier names the round's pool, the chair's publishing key, the report, how
long a report stands, the one metric it accepts, and, for reports written
alone, a threshold of one:

```ts
const policy = createDeploymentPolicy(REFEREE_REPORTS_REVIEWER_POOL_PROFILE, {
  acceptedCircleIds: [roundPoolCircleId],
  acceptedPublishers: [chairPubkey],
  expectedSubject: reportEventId,
  maxAgeSeconds: 365 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 1,
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

The worked example's three signatures meet this policy, and so does a report
one reviewer wrote alone. Choose the threshold from the chair's assignment
before looking at the signer count. A count of one establishes one signing
key. Without `minDistinctSigners: 1`, the profile's
threshold of three refuses a report with one signature, with
`proof.threshold_not_met`. Say beside each report how many pool keys stand
behind it. A report stands for a year here, while the review is open to
readers. `rejectUnknownMetrics: true` refuses every metric that
`metricPolicies` does not name, so `rank` must be named there: set alone, it
refuses the profile's own metric too. The profile verifier refuses an
assertion that holds a signed metric the profile does not list, unless
`metricPolicies` names it, whether or not the switch is set.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30383, with `d` and `e` equal to the id of the report event shown, and
  that event names the paper and the round.
- The ring is the round's pool, accepted by the deployment, and the assertion
  came from the chair's key named in `acceptedPublishers`.
- `veil-agg` is `sum`, every signature is exactly 1, and `rank` matches the
  recomputed sum. The profile bounds each signature and requires it, so it
  turns away the whole proof when any signature lacks a `rank` or gives
  another value. A bare `verifyProof` checks that only when passed the same
  `contributionBounds` and `requireAggregate: 'sum'`.
- `distinctSigners` meets the deployment's threshold, and the assertion is
  fresh under its window.

## What this proves

- At least the threshold of distinct keys of the round's pool signed the same
  report event, each counted once, and the published count matches.
- Proof v2 binds each signature to kind 30383 and the report's id.

## What not to claim

- Do not claim who wrote the report, that its writer had the paper, or that
  the report is right. Any key of the pool can sign any report.
- Do not claim a conflicted reviewer stayed out. The ring hides which key
  signed.
- Do not claim the writer is hidden from the chair, or from anyone who knows
  which reviewers had the paper.
- Do not claim the writer cannot be found. A report's wording and sources can
  point to them, and a reviewer who did not sign can prove it.
- Do not claim one signature is the committee's view. It is one pool key's
  word.

## Failure handling

- Reject an assertion about another report, from a ring other than the round's
  pool or an unknown one, below the deployment's threshold, with an aggregate
  other than `sum`, with a signature other than exactly 1, from a publisher not
  in `acceptedPublishers`, or stale.
- Show a revised report as unchecked until it is signed again.
- If a reviewer's key is seized or leaks, assume the reports it signed are
  known.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| The proof names the report only by its event id, while readers are shown its text. | Fetch the report event, check its id and signature, and that it names the paper and the round, and show readers that event. |
| A report written alone carries one signature, below the profile's threshold, and one signature is one pool key's word. | Set `minDistinctSigners` to 1 for a report assigned to one reviewer. Choose the threshold before checking the proof, show it beside the report, and keep three for joint reports. |
| The chair knows who wrote each report, and anyone who knows who had a paper can narrow its reports to those few. | Form the ring from the whole pool for the round, and keep paper assignments within the committee. |
| The ring hides which key signed, a conflicted reviewer included, and any key of the pool can sign any report. | Take conflict declarations before assigning papers, and publish only reports the chair received from a paper's assigned reviewers, under a key in `acceptedPublishers`. |
| A report's wording and sources can point to its writer, and authors can retaliate. | Keep names, self-citations, and known phrases out of reports, and publish only after the venue's decision. |
| A ring key is a receipt, and a reviewer who did not sign can prove it. | Use a fresh random key for each round's pool, destroy it once the reports are published, and do not rely on the proof where reviewers can be made to show their keys. |
| A collector that receives a reviewer's signatures together, or sees who sends each, can link them. | Collect through the chair, over a channel no one else can watch, and keep no record outside the review system. |
| A report can read as a judgement of the paper's authors. | Present it as its writers' opinion, publish it with the decision and the authors' response, and keep appeals in the venue's process. |
| Every value is public, so a second metric could single out its author. | Refuse any metric but `rank` when collecting. The profile bounds `rank` to exactly 1 and requires it. |
| The event grows with the ring's size times the signatures. | Size the pool to the event limit of the relays in use. |
| A count goes stale five minutes after its `created_at`. | Raise `maxAgeSeconds` to how long a report should stand, and name the chair's key in `acceptedPublishers`. |
| A proof does not say which profile it was made for. | Give the pool member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Is the pool published, and is a report written alone accepted with one
  signature?
- When are reports published: after the decision, or only after the camera-ready
  version?
- Does the venue publish the authors' responses beside the reports?
- How long do reports stand for readers?
