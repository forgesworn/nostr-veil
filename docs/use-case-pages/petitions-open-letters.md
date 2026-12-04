# Petitions and open letters

Use this when members of a known roster sign an open letter or a petition and
the number who signed is the message. The proof shows how many distinct
members signed the exact letter. It does not show which members, and it counts
nobody who chose not to sign.

## Fit

- Status: supported today.
- NIP-85 kind: 30383 event assertion.
- Subject: the letter's event id, in both `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helpers: `contributeEventAssertion`, then `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `rank` as a signature. A member who signs contributes exactly 1, so
  the published `rank` is the number of signatures and equals
  `distinctSigners`. Refuse a contribution that carries any other metric when
  collecting. The profile verifier refuses an assertion that holds one, as it
  refuses any signed metric the profile does not list unless the deployment
  policy names it in `metricPolicies`.

A petition counts supporters only. There is no signature against, and a member
who did not sign is not counted as an opponent. For a motion with ayes and
noes, see [anonymous group decisions](./anonymous-group-decisions.md).

Why a sum of exact 1s rather than `distinctSigners` alone: a profile names at
least one metric, and a count in the `rank` tag reads the same to a client that
reads only the tags. The proof's head-count is still `distinctSigners`, the
number of distinct key images, which a signer cannot inflate. Bounding every
signature to exactly 1 makes `rank` equal to it, and `required` refuses a
signer who left the metric out rather than counting them. A 0-or-1 ballot, as
the decision tally uses, would let a member sign 0 and still count towards the
threshold.

## Subject design

- Sign the letter's event id, not an address. An addressable letter, such as a
  long-form article, can be edited after people sign, while each event id names
  one exact text.
- Publish the letter before collecting signatures and do not edit it. A
  corrected letter is a new event, and no signature carries over to it.
- Use one subject per letter. A member's signatures on two different letters
  have different key images, so nobody without the member's key can link them.
- Keep signatories' names, reasons, and comments out of the letter's
  assertion. Only the count belongs there.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the roster member keys that no other circle uses, such as
  per-circle keys, name the organiser's key in `acceptedPublishers`, and pin the
  letter's id as the expected subject.

## What to publish

- The letter, as an ordinary Nostr event signed by its author or organiser.
- A kind 30383 assertion from `aggregateEventContributions`, with `veil-agg` set
  to `sum` and `rank` equal to the number of signatures.
- `veil-ring` for the roster, `veil-threshold` as signatures out of the roster
  size, the proof v2 tags, and one `veil-sig` per signature.
- Beside it: where the roster came from and who curates it, so a reader can
  judge what membership means.
- Publish under the organiser's key, and name it in the deployment policy
  (`acceptedPublishers`) so that no other key can republish a subset of the
  signatures.

## Implementation recipe

1. Publish the letter event and fix its id as the subject with
   `canonicalEventSubject`.
2. Admit the roster into a trust circle, with keys that no other circle uses.
3. Each member who supports the letter contributes `{ rank: 1 }`, over a channel
   that shows neither the organiser nor the employer who sent each signature.
4. Aggregate with `{ aggregate: 'sum' }` and contribution bounds of exactly 1,
   so a signature worth anything else is refused before you publish.
5. Verify with `verifyUseCaseProfile`, or with `verifyProof` and
   `requireAggregate: 'sum'` and the same bounds, and read `distinctSigners`
   against the roster size.
6. Aggregate again and republish as more members sign. Assertions are
   addressable, so the new count replaces the organiser's old one on relays.

## Worked example

<!-- use-case-example: petitions-open-letters -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30383, with `d` and `e` equal to the id of the letter event you are
  showing, and that event's own signature valid.
- `veil-agg` is `sum`, each signature is exactly 1, and `rank` matches the
  recomputed sum. The publisher chooses `veil-agg`, so require it: the same
  signatures published as a `median` or a `max` read as 1.
- The ring is the roster's accepted circle, the assertion's publisher is the
  organiser's key, and `distinctSigners` meets the count the organiser
  promised.
- The assertion is inside the freshness window, which reads the `created_at`
  the publisher set: the ring signatures carry no time. The profile allows 300
  seconds, so a count goes stale five minutes after that. Where the count should
  persist for the campaign, raise `maxAgeSeconds` in the deployment policy. A
  NIP-40 `expiration` tag bounds a count's life only while the publisher is
  pinned in `acceptedPublishers`: without that, anyone can leave the tag out and
  sign the event again.

## What this proves

- At least the threshold of distinct members of the roster signed that exact
  letter, each counted once.
- The published count matches the signatures and equals `distinctSigners`.
- Proof v2 binds each signature to kind 30383 and the letter's id, so it cannot
  be moved to another letter or another route.

## What not to claim

- Do not claim the signers are hidden when the count is close to the roster
  size. The ring names everyone who could have signed: three signatures from a
  roster of eight leave each member a possible signer, and eight from eight show
  that everyone signed. Keep the roster well above the threshold.
- Do not claim the signers are hidden from the collector. An organiser who sees
  who sends each signature knows who signed, so collect over a channel that does
  not show the sender.
- Do not claim a signer is safe from pressure. A member who did not sign can
  prove it, so anyone who can make every member do that finds the signers, and
  a key seized later shows its own signature.
- Do not claim the members who did not sign oppose the letter, or that the
  signers agree with every word of it.
- Do not claim a large membership signed in full. Every signature carries one
  response per roster member. Measured for this profile's events with little
  content, one event within a 64 KiB relay limit holds every signature from a
  roster of 24, 14 from a roster of 50, and 7 from a roster of 100.
- Do not claim the roster is who the organiser says it is. That is the roster's
  curation, not the proof.

## Failure handling

- Reject an assertion whose `d` is not the id of the letter shown, whose
  aggregate is not `sum`, or which holds a signature that is not exactly 1.
- Reject a count from a circle that is not the roster's accepted circle, or from
  a publisher other than the organiser.
- Treat an edited or corrected letter as a new letter, and collect signatures
  again.
- At the aggregator, refuse a signature that is not exactly 1 and publish the
  rest without it.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A count close to the roster size identifies the signers, and an organiser who sees who sends each signature knows who signed. | Keep the roster well above the threshold, show the count as signatures out of the roster size, and collect over a channel that does not show the sender. |
| Signing can cost a member their job or standing, and a member who did not sign can prove it. | Collect signatures over a channel the employer or institution cannot watch, and do not rely on the proof where members can be made to show their keys. |
| A proof does not say which profile it was made for. | Give the roster member keys that no other circle uses, such as per-circle keys, name the organiser's key in `acceptedPublishers`, and pin the letter's event id as the expected subject. |
| A count goes stale five minutes after its `created_at` under the profile's window, and anyone who republishes it can leave out an expiration tag. | Raise `maxAgeSeconds` where the count should persist, and pin the organiser in `acceptedPublishers` so that an expiration tag holds. |
| The event grows with roster size times signatures, and relays cap event size. | Size the roster to the event limit of the relays in use, and do not promise a count that one event cannot carry. |
| The count rides on `rank`, which strict validation caps at 100. | One event reaches a 64 KiB relay limit long before that. A count above 100 fails NIP-85 validation. |

## Policy choices

- Which roster can sign, and who curates it?
- What count does the organiser promise before publishing?
- How long does an assertion stay fresh while signatures are still arriving?
- Is the roster safe to publish, or should members enrol per-circle keys?
