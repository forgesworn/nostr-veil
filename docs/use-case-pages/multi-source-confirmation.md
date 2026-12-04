# Multi-source confirmation

Use this when a reporter needs people inside an organisation to confirm a claim
before publication, and the editor needs to check that enough of them did
without learning which people in the ring confirmed. It adapts the two-source
rule to sources whose names the editor never sees.

## Fit

- Status: supported today.
- NIP-85 kind: 30383 event assertion.
- Subject: the claim's event id, in both `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helpers: `contributeEventAssertion`, then `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `rank` as a confirmation. A source who confirms contributes exactly 1,
  so the published `rank` is the number of confirmations and equals
  `distinctSigners`. Refuse a contribution that carries any other metric when
  collecting. The profile verifier refuses an assertion that holds one, as it
  refuses any signed metric the profile does not list unless the deployment
  policy names it in `metricPolicies`.
- Threshold: three confirmations, the least any built-in profile asks for. A
  newsroom that keeps to the two-source rule sets `minDistinctSigners: 2` in its
  deployment policy, and `validateUseCaseProfileDefinition` warns on any profile
  whose threshold is below three. Either way the count is of ring keys: it is a
  count of sources only if each key belongs to a different person.

The proof hides which ring keys confirmed from the editor and readers. It does
not hide them from a collector who sees who sends each confirmation: a reporter
who collects over channels that show the sender knows who confirmed.

Here the reporter writes the claim and insiders confirm it. In
[leak authentication](./leak-authentication.md), insiders write and sign their
own statement. In [event and claim verification](./event-claim-verification.md),
reviewers score a claim they assess rather than know first-hand. In
[source corroboration](./source-corroboration.md), an editorial circle scores a
source, not a claim.

## Subject design

- Write the claim as one event holding one checkable statement, and confirm its
  event id. A source who can confirm only part of it cannot sign.
- Keep the claim event with the reporter and the editor until publication. Its
  id hides the text only from someone who cannot guess the exact event, and the
  assertion's ring shows who the reporter thought might know.
- Build the ring from keys the reporter has tied to different people, and
  include people who were not approached, so that the ring does not list
  exactly the sources and stays well above the number who confirm.
- A changed claim is a new event. Collect confirmations again.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. The editor accepts only the ring the reporter built, pins the
  reporter's key in `acceptedPublishers`, and pins the claim's id as the
  expected subject.

## What to publish

- To the editor: the claim event, and a kind 30383 assertion from
  `aggregateEventContributions` with `veil-agg` set to `sum` and `rank` equal to
  the number of confirmations, signed by the reporter's key.
- `veil-ring`, `veil-threshold`, the proof v2 tags, and one `veil-sig` per
  confirmation.
- To readers, only if every source accepts the risk: the same assertion beside
  the published claim. Otherwise report the number of sources in words and keep
  the proof in the newsroom's records.

## Implementation recipe

1. Write the claim as one event, and fix its id with `canonicalEventSubject`.
2. Build a ring of keys tied to different people at the organisation, wider
   than the sources approached.
3. Each source who confirms from their own knowledge contributes `{ rank: 1 }`.
   A source who cannot confirm does not sign. Where the reporter should not
   learn who confirmed, confirmations travel over a channel that does not show
   the sender.
4. Aggregate with `{ aggregate: 'sum' }` and contribution bounds of exactly 1.
5. The editor verifies with `verifyUseCaseProfile`, accepting the ring's circle
   and pinning the claim's id as the expected subject, and reads
   `distinctSigners` as the number of confirming keys.

## Worked example

<!-- use-case-example: multi-source-confirmation -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30383, with `d` and `e` equal to the id of the claim the editor is
  approving.
- `veil-agg` is `sum`, each confirmation is exactly 1, and `rank` matches the
  recomputed sum. The publisher chooses `veil-agg`, so require it: the same
  confirmations published as a `median` or a `max` read as 1.
- The ring is the one the reporter built, the reporter's record ties each of
  its keys to a different person, and the assertion was signed by the
  reporter's key.
- `distinctSigners` meets the newsroom's rule: three under the profile, or two
  where the newsroom keeps to the two-source rule and its policy says so.
- The freshness window reads the `created_at` the reporter set. The profile
  allows 300 seconds, so a count goes stale five minutes after that; raise
  `maxAgeSeconds` in the deployment policy to how long a confirmation may wait
  for publication. A NIP-40 `expiration` tag bounds the count's life only while
  the reporter's key is pinned in `acceptedPublishers`: without that, anyone can
  leave the tag out and sign the event again.

## What this proves

- At least the threshold of distinct keys in the ring confirmed that exact
  claim, each counted once.
- The published count matches the confirmations and equals `distinctSigners`.
- Proof v2 binds each confirmation to kind 30383 and the claim's id.

## What not to claim

- Do not claim the claim is true, or that the sources are independent of each
  other: they may share one account of events.
- Do not claim the count is of people unless each ring key belongs to a
  different person.
- Do not claim the proof replaces the reporter's own checks or the subject's
  right of reply.
- Do not claim the sources are hidden when the count is close to the ring size:
  a count equal to it shows that every key confirmed.
- Do not claim the sources are hidden from the reporter, where the reporter saw
  who sent each confirmation.
- Do not claim the sources cannot be found. A member of the ring who did not
  confirm can prove it, so anyone who can make every member do that finds the
  sources, and a published ring shows who the reporter thought might know.

## Failure handling

- Reject an assertion whose `d` is not the claim being approved, whose
  aggregate is not `sum`, or which holds a confirmation that is not exactly 1.
- Hold the claim while confirmations fall short of the newsroom's rule.
- Collect confirmations again after any change to the claim.
- Keep the assertion off public relays unless every source has accepted the
  risk of publishing the ring.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| One person holding several ring keys counts as several sources. | Build the ring only from keys tied to different people, and keep that record out of anything published. |
| A published ring shows who the reporter thought might know. | Keep the proof with the editor, include people in the ring who were not approached, and publish it only where every source accepts that. |
| A count close to the ring size identifies the sources, and a collector who sees who sends each confirmation knows who confirmed. | Keep the ring well above the number who confirm, and collect over a channel that does not show the sender where the reporter should not know. |
| Sources may share one account of events. | Keep the newsroom's own checks of independence and documents outside the proof. |
| A proof does not say which profile it was made for, and anyone can republish its signatures. | Pin the reporter's key in `acceptedPublishers`, accept only the reporter's ring, and pin the claim's event id as the expected subject. |
| The two-source rule asks for two confirmations, and the profile asks for three. | Lower `minDistinctSigners` to 2 in the deployment policy where the newsroom keeps to two, and say so. |
| A member of the ring who did not confirm can prove it. | Do not rely on the proof where the organisation can make its people show their keys. |

## Policy choices

- How many confirmations does a claim need before publication?
- Who keeps the record that ties ring keys to people, and who can see it?
- Is the proof ever published, or kept in the newsroom's records?
- Must a source know the claim first-hand to confirm it?
