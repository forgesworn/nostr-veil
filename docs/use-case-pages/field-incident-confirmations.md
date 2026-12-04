# Field confirmations of an incident

Use this when monitors in the field, such as accredited observers or a press
club's reporters, confirm an incident report, and readers need to see that
several of them did without the people the monitors report on learning which
monitors were there.

## Fit

- Status: supported today.
- NIP-85 kind: 30383 event assertion.
- Subject: the incident report's event id, in both `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helpers: `contributeEventAssertion`, then `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `rank` as a confirmation. A monitor who saw the incident contributes
  exactly 1, so the published `rank` is the number of confirmations and equals
  `distinctSigners`. Refuse a contribution that carries any other metric when
  collecting. The profile verifier refuses an assertion that holds one, as it
  refuses any signed metric the profile does not list unless the deployment
  policy names it in `metricPolicies`.

Here the monitors were there and confirm a report of what happened. In
[multi-source confirmation](./multi-source-confirmation.md), insiders confirm a
claim from inside knowledge. In
[event and claim verification](./event-claim-verification.md), reviewers score
an event they assess rather than witnessed.

## Subject design

- Confirm a report event that describes one incident, with its place and time.
  A report that bundles several incidents draws confirmations for parts a
  monitor did not see.
- Anyone can file the report. The proof counts the monitors who confirm it.
- A corrected report is a new event, and confirmations do not carry over to it.
- Keep monitors' names, positions, and routes out of the report and the
  assertion.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the roster per-circle keys that no other circle uses, name
  the collector's key in `acceptedPublishers`, and pin the report's id as the
  expected subject.

## What to publish

- The incident report, as an ordinary Nostr event.
- A kind 30383 assertion from `aggregateEventContributions`, with `veil-agg` set
  to `sum` and `rank` equal to the number of confirmations, signed by the
  collector's key.
- `veil-ring` for the monitor roster, `veil-threshold`, the proof v2 tags, and
  one `veil-sig` per confirmation.
- Who curates the roster and how monitors are accredited, not who is on it.

## Implementation recipe

1. Accredit monitors, and enrol each with a per-circle key that does not show
   their main identity and that no other circle uses.
2. File the incident report, and fix its id with `canonicalEventSubject`.
3. Each monitor who saw the incident contributes `{ rank: 1 }`, over a channel
   that hides their network and location and does not show the collector who
   sent it.
4. Aggregate with `{ aggregate: 'sum' }` and contribution bounds of exactly 1,
   and publish once the monitors have moved on.
5. Verify with `verifyUseCaseProfile`, accepting the roster's circle and pinning
   the report's id as the expected subject.

## Worked example

<!-- use-case-example: field-incident-confirmations -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30383, with `d` and `e` equal to the id of the report you are showing.
- `veil-agg` is `sum`, each confirmation is exactly 1, and `rank` matches the
  recomputed sum. The publisher chooses `veil-agg`, so require it: the same
  confirmations published as a `median` or a `max` read as 1.
- The ring is the roster's accepted circle, the assertion's publisher is the
  collector's key, and `distinctSigners` meets the threshold.
- The assertion is inside the freshness window, which reads the `created_at`
  the publisher set. The profile allows 300 seconds, so a count goes stale five
  minutes after that; where confirmations should stand for longer, raise
  `maxAgeSeconds` in the deployment policy. A NIP-40 `expiration` tag bounds a
  count's life only while the publisher is pinned in `acceptedPublishers`:
  without that, anyone can leave the tag out and sign the event again.

## What this proves

- At least the threshold of distinct members of the monitor roster confirmed
  that exact report, each counted once.
- The published count matches the confirmations and equals `distinctSigners`.
- Proof v2 binds each confirmation to kind 30383 and the report's id.

## What not to claim

- Do not claim the monitors were present, saw the same thing, or are right. The
  proof shows that they signed.
- Do not claim the report establishes who was responsible for the incident.
- Do not claim a monitor who did not confirm saw nothing, or disagrees.
- Do not claim the proof hides the roster, or where and when a monitor sent a
  confirmation. The ring lists every per-circle key.
- Do not claim the monitors who confirmed are hidden when the count is close to
  the roster size: a count equal to it shows that every monitor confirmed.
- Do not claim they are hidden from a collector who sees who sends each
  confirmation.
- Do not claim the monitors cannot be found. A monitor who did not confirm can
  prove it, so anyone who can make every monitor do that finds those who did.

## Failure handling

- Reject a report that describes more than one incident, and an assertion whose
  `d` is not the report shown.
- Reject a count from a circle that is not the roster's, below the threshold,
  under an aggregate other than `sum`, or from a publisher other than the
  collector.
- File a correction as a new report, and collect confirmations again.
- Hold publication while monitors are still at the scene.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| The ring shows the roster to everyone, including the people monitored. | Enrol per-circle keys, and publish who curates the roster rather than who is on it. |
| Sending a confirmation can reveal where a monitor is. | Collect confirmations over a channel that hides the network and location, and publish after the monitors have moved on. |
| A count close to the roster size identifies the monitors who confirmed, and a collector who sees who sends each confirmation knows who confirmed. | Keep the roster well above the threshold, and collect over a channel that does not show the sender. |
| A bundled report draws confirmations for parts a monitor did not see. | Confirm only reports that describe one incident, with its place and time. |
| A monitor who did not confirm can prove it. | Do not rely on the proof where monitors can be made to show their keys. |
| A proof does not say which profile it was made for. | Give the roster per-circle keys that no other circle uses, name the collector's key in `acceptedPublishers`, and pin the report's event id as the expected subject. |
| A count goes stale five minutes after its `created_at` under the profile's window, and anyone who republishes it can leave out an expiration tag. | Raise `maxAgeSeconds` where confirmations should stand, and pin the collector in `acceptedPublishers` so that an expiration tag holds. |
| The count rides on `rank`, which strict validation caps at 100. | Keep the roster small enough for one event. A count above 100 fails NIP-85 validation. |

## Policy choices

- Who accredits monitors, and how are per-circle keys issued and withdrawn?
- How many confirmations does a report need before it is shown as confirmed?
- How long after an incident are confirmations published?
- Where do monitors' photographs and notes go?
