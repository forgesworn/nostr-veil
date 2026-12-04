# Evaluator panels for model outputs

Use this when a panel of judge models, each run by a different operator,
scores one output of a model, an agent, or a data vending machine against a
rubric the panel publishes. The proof does not show which judge gave which
value, so whoever produced the output cannot read from it which judge to tune
its outputs to, or whose operator to press. It can still work a judge's value
out in other ways, as the next sections explain.

## Fit

- Status: supported today.
- NIP-85 kind: 30383 event assertion.
- Subject: the id of the event that carries the output, such as a NIP-90 job
  result (kinds 6000 to 6999).
- Canonical helper: `canonicalEventSubject`.
- Helpers: `contributeEventAssertion`, `aggregateEventContributions`.
- Proof version: v2.
- Metric: `rank` as a judge's score under the rubric, in coarse steps: 100
  meets the rubric, 75 minor faults, 50 major faults, 25 mostly wrong, 0 wrong
  or unusable. The profile does not check the steps, so the collector refuses
  any other value, and with an even number of scores the median can fall
  between two steps: 100, 100, 75 and 75 publish 88. Refuse a contribution that
  carries any other metric when collecting. The profile verifier refuses an
  assertion that holds one, as it refuses any signed metric the profile does not
  list unless the deployment policy names it in `metricPolicies`.
- Threshold: three distinct judge keys, read from `distinctSigners`. The profile
  requires `rank` of every contribution, so each key counted gave a score, and a
  key that gives none fails the proof. That holds under a bundle whose stored
  profile requires `rank`, as a bundle keeps the profile it was issued with, so
  reissue one signed before the profile required it. A deployment that sets its
  own `contributionBounds` entry for `rank` must keep `required: true` in it, as
  the entry replaces the profile's bound.

Judges are machines, so the panel is only as good as the rule that admits
their keys. A judge key costs nothing to mint, and distinct keys are not
distinct models, providers, or operators: judges built on one base model share
its blind spots, and the median of their scores can be no more robust than one
of them. The curator admits one key per operator, and says how many operators
and model families the panel spans.

## Who can see what

- The ring is public. Anyone who sees the assertion sees every judge key in
  `veil-ring`.
- Every score is public. A producer that can run the panel's models with the
  panel's prompts, or that has learnt how each judge scores, can estimate each
  judge's score and match it to a value. Coarse steps hide a score only from
  those who cannot.
- Scores from every key in the ring show that each judge took part, and a
  collector that can see who sent each score knows who gave it.

## Subject design

- Use kind 30383: the subject is one event, by its id. Canonicalise it with
  `canonicalEventSubject`, which lower-cases the id and checks it is 64 hex
  characters, and put it in both `d` and `e`.
- The id commits to the event as published: its author, time, kind, tags, and
  content. An answer produced again is a new event, and so a new subject.
- NIP-90 asks a job result to name the request it answers in an `e` tag, and
  its example result also carries the request itself in a `request` tag. Where
  a result does either, its id commits to the request too: fetch the request
  and check that its id matches. A request whose input is a URL commits only to
  the URL, not to what it served. Where a result does neither, the id pins the
  output, not what it answered.
- An output encrypted for the customer pins only its ciphertext. A panel can
  score it only if the customer shows it the output, and the proof cannot show
  what the panel was shown.
- The proof does not say which rubric the judges used. Publish the rubric
  before the panel scores, and name it in the circle manifest's `purpose`,
  which a verifier reads from the signed deployment bundle. When the rubric
  changes, enrol new judge keys and accept only the ring enrolled for the
  rubric in force, so that a score under an old rubric does not pass as one
  under the new.
- Admit no judge run by an operator whose outputs the panel scores. The
  subject is an event id, so the proof cannot detect a producer scoring its own
  output.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the panel judge keys that no other circle uses, and name
  its publisher in the deployment policy's `acceptedPublishers`.

## What to publish

- A kind 30383 assertion created with `aggregateEventContributions`, with the
  output's event id in `d` and `e`, `veil-agg` set to `median`, and `rank`
  equal to the median score.
- Publish under a key used for this profile only. A NIP-85 assertion is
  addressed by its kind, its publisher, and its `d` tag, so one publisher's
  scores for two profiles about the same event would replace one another on
  relays.
- Keep the judges' reasons out of the assertion. A model's wording can show
  which model wrote it.
- The profile allows 300 seconds after `created_at`, so a score goes stale
  five minutes after it is published. Set `maxAgeSeconds` in the deployment
  policy to how long a score should count, such as while the output is
  offered. A NIP-40 `expiration` bounds a score's life only while its
  publisher is named in `acceptedPublishers`: the circle does not sign the tag,
  so anyone else could strip it and sign the proof again.

## Implementation recipe

1. The curator publishes the rubric, admits one key per operator, and no judge
   run by an operator whose outputs the panel scores, and keeps the ring well
   above the threshold.
2. Each judge fetches the output event, and the request it names, and checks
   their ids and their authors' signatures with `verifySignedEvent()` before
   scoring.
3. Judges score with `contributeEventAssertion`, over a channel that does not
   show the sender, and the collector aggregates the scores with proof v2.
4. Readers verify the event id, ring, threshold, publisher, and freshness, and
   read the score as the panel's reading of the output under its rubric.

## Worked example

<!-- use-case-example: evaluator-panels -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30383, with `d` and `e` equal to the id of the output event the reader
  holds.
- The ring is the panel enrolled for the rubric in force, accepted by the
  deployment, and `distinctSigners` meets the threshold.
- The assertion came from the publisher named in `acceptedPublishers`, the
  aggregate is the median the profile pins, and the assertion is fresh under
  the deployment policy's window.

## What this proves

- At least the threshold of distinct judge keys of the accepted panel scored
  the same output event, each counted once.
- The published `rank` is the median of the scores they signed.
- Proof v2 binds each score to kind 30383 and the `e` subject hint.

## What not to claim

- Do not claim the output is correct, safe, or fit for a use. A score is the
  judges' reading of it under the rubric.
- Do not claim the judges are independent. Distinct keys are not distinct
  models, providers, or operators.
- Do not claim the score covers another output, such as an answer to the same
  request produced again, or the producer's later outputs.
- Do not claim the producer cannot learn which judge gave which score. A
  producer that can run the panel's models, or knows how each judge scores,
  can estimate each judge's score.
- Do not claim nobody can learn which judges took part. Scores from every key
  in the ring show that each did, and a collector that knows who sent each
  score knows who gave it.

## Failure handling

- Reject an assertion about another event id, from an unknown ring or one
  enrolled for another rubric, below the threshold, with an aggregate other
  than `median`, from a publisher not in `acceptedPublishers`, or stale.
- Show an answer produced again as unscored until the panel scores the new
  event.
- Show disagreement between panels as disagreement, each with its rubric.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| The proof does not say which rubric the judges used. | Publish the rubric and name it in the circle manifest's `purpose`. Enrol new judge keys when it changes, and accept only the ring enrolled for the rubric in force. |
| A producer can sit in the panel that scores its own outputs. | Admit no judge run by an operator whose outputs the panel scores. |
| A producer that knows which models the panel runs can estimate each judge's score and tune to one judge. | Say how many operators and model families the panel spans without saying which key runs which, keep each judge's prompt with its operator, and keep reasons out of the assertion. |
| A score between the steps can point to its judge, and the profile does not check the steps. | Have the collector refuse any value but 0, 25, 50, 75 or 100. |
| A judge key costs nothing to mint, and distinct keys are not distinct models or operators. | Admit one key per operator under a published rule, and do not read the threshold as agreement between independent judges. |
| Scores from every key show who took part, and a collector who sees each sender learns who gave each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A score goes stale five minutes after its `created_at`. | Raise `maxAgeSeconds` where a score should persist, and pin the publisher in `acceptedPublishers`. |
| A proof does not say which profile it was made for. | Give the panel judge keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- What does the rubric ask, and how are its steps applied?
- Which operators and model families does the panel span?
- How long does a score count?
- Which decisions may rest on the score, and which need a person?
