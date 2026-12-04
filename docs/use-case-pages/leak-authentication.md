# Leak authentication

Use this when people inside an organisation publish a statement and want
readers to be able to check that holders of keys tied to the organisation
signed it, without showing which holders. The cover is only as wide as the
ring, and it holds only against someone who cannot make the ring's members
prove what they signed.

## Fit

- Status: supported today.
- NIP-85 kind: 30383 event assertion.
- Subject: the statement's event id, in both `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helpers: `contributeEventAssertion`, then `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `rank` as a signature. Each signer contributes exactly 1, so the
  published `rank` is the number of ring keys that signed and equals
  `distinctSigners`. Refuse a contribution that carries any other metric when
  collecting. The profile verifier refuses an assertion that holds one, as it
  refuses any signed metric the profile does not list unless the deployment
  policy names it in `metricPolicies`.
- Threshold: three signatures, the least any built-in profile asks for. A lone
  source's signature verifies the same way under a deployment policy that sets
  `minDistinctSigners: 1`, and a reader should be told when that is so: one
  signature is one key holder's word. `validateUseCaseProfileDefinition` warns
  on any profile whose threshold is below three.

What the ring gives. The ring is public: it lists every key that could have
signed, and the signers chose it. A reader learns that at least the threshold
of distinct keys in it signed, and not which ones. That is a count of insiders
only if every key belongs to a different insider, which the reader must check
key by key: a key the signers made, or an outsider's key, lets one person look
like several. The cover is gone when the count is close to the ring size, and
a count equal to it shows that every key signed. It never covers the signers
from a collector who sees who sends each signature. And it holds only against
someone who cannot reach the key holders. A member who did not sign can prove
it, so an employer or a court that makes every member show their key finds the
signers, and a key seized later shows its own signature.

Here insiders write and sign their own statement. In
[multi-source confirmation](./multi-source-confirmation.md), a reporter writes
a claim and insiders confirm it.

## Subject design

- Sign the statement's event id, and post the statement under a throwaway key,
  not a key tied to anyone in the ring.
- Do not edit the statement after signing. A corrected statement is a new event
  and needs signing again.
- Keep the statement from identifying its authors. Its wording, the documents
  it quotes, and when it appears can do that whatever the ring hides.
- Build the ring from keys a reader can tie to the organisation without the
  signers' help, such as a staff directory or NIP-05 names under the
  organisation's domain, and make it much wider than the number who sign.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. A reader accepts the ring's circle only after checking its
  keys, pins the key that publishes the assertion in `acceptedPublishers`, and
  pins the statement's id as the expected subject.

## What to publish

- The statement, as an ordinary Nostr event under a throwaway key.
- A kind 30383 assertion from `aggregateEventContributions`, with `veil-agg` set
  to `sum` and `rank` equal to the number of signing keys, published under a key
  readers can pin, such as that of the outlet that publishes the statement.
- `veil-ring` for the ring, `veil-threshold`, the proof v2 tags, and one
  `veil-sig` per signature.
- From whoever vouches for the ring, such as the journalist who publishes the
  statement: how each ring key was tied to the organisation.
- Nothing about the signers: no timing notes, no network details, no hints.

## Implementation recipe

1. Choose a ring of keys that readers can tie to different insiders, much wider
   than the number who will sign.
2. Post the statement under a throwaway key, and fix its id with
   `canonicalEventSubject`.
3. Each signer contributes `{ rank: 1 }` on a device the organisation does not
   control. Signing with `contributeEventAssertion` needs the private key
   itself.
4. Whoever collects the signatures receives them over a channel that does not
   show who sent each, and aggregates with `{ aggregate: 'sum' }` and
   contribution bounds of exactly 1.
5. Publish through a channel that hides the network it came from, some time
   after signing.
6. A reader checks the ring's keys, then verifies with `verifyUseCaseProfile`,
   accepting that circle and pinning the statement's id, and reads
   `distinctSigners` as a count of keys.

## Worked example

<!-- use-case-example: leak-authentication -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30383, with `d` and `e` equal to the id of the statement event you are
  showing.
- `veil-agg` is `sum`, each signature is exactly 1, and `rank` matches the
  recomputed sum. The publisher chooses `veil-agg`, so require it: the same
  signatures published as a `median` or a `max` read as 1.
- Every key in `veil-ring` is tied to a different person at the organisation by
  a record the signers do not control. Accept the circle only then.
- `distinctSigners` meets the threshold: three under the profile, or one under a
  deployment that accepts a lone source and says so.
- The freshness window reads the `created_at` the publisher set, not when
  anyone signed. The profile allows 300 seconds, so the assertion goes stale
  five minutes after that; a reader checking the statement later raises
  `maxAgeSeconds`, and learns nothing from it about when the statement was
  signed. A NIP-40 `expiration` tag bounds the assertion's life only while its
  publisher is pinned in `acceptedPublishers`: without that, anyone can leave
  the tag out and sign the event again.

## What this proves

- At least the threshold of distinct keys in the published ring signed that
  exact statement, each counted once.
- The published count matches the signatures and equals `distinctSigners`.
- Proof v2 binds each signature to kind 30383 and the statement's id.

## What not to claim

- Do not claim the statement is true, that any document it quotes is genuine,
  or who wrote it.
- Do not claim three signatures are three insiders unless every ring key is
  tied to a different insider.
- Do not claim the signers are hidden when the count is close to the ring size:
  a count equal to it shows that every key signed.
- Do not claim the signers are hidden from whoever collected the signatures, if
  that collector saw who sent each.
- Do not claim the signers cannot be found. Anyone who can make the ring's
  members show their keys can tell who signed, because a member who did not
  sign can prove it, and a key seized later shows its own signature.
- Do not claim the other members of the ring agreed to be in it. They are
  suspects because the signers chose them.
- Do not claim the proof hides the network, the device, or the timing of
  signing and publishing.

## Failure handling

- Treat the statement as unauthenticated when any ring key cannot be tied to a
  different insider.
- Reject an assertion whose `d` is not the statement shown, whose aggregate is
  not `sum`, or which holds a signature that is not exactly 1.
- Treat a statement with fewer signatures than the threshold as
  unauthenticated, unless the deployment accepts a lone source and says so.
- Investigate what the statement says separately. A valid proof is a reason to
  look, not a finding.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A ring the signers chose can hold keys they made, or outsiders' keys. | Accept the ring only when every key is tied to a different insider by a record the signers do not control. |
| A count close to the ring size identifies the signers, and a collector who sees who sends each signature knows who signed. | Make the ring much wider than the number who sign, and collect over a channel that does not show the sender. |
| A member who did not sign can prove it, and a seized key shows its signature. | Do not rely on the ring where the organisation or a court can make members show their keys. |
| Signing needs the raw private key. | Sign on a device the organisation does not control. |
| The other members of the ring did not agree to become suspects. | Weigh the harm to them before publishing, and draw the ring wide. |
| The statement's wording, timing, and network can identify its authors. | Remove metadata and identifying detail, publish through a channel that hides the network, and leave time between signing and publishing. |
| A proof does not say which profile it was made for, and anyone can republish its signatures. | Pin the key that publishes the assertion in `acceptedPublishers`, and pin the statement's event id as the expected subject. |
| One signature is one key holder's word. | Keep the profile's threshold of three, or lower it in the deployment policy only where a lone source is accepted, and say so beside the statement. |

## Policy choices

- How many signatures does a reader need before treating a statement as from
  inside?
- What record ties each ring key to an insider, and who checks it?
- Is a lone source accepted, and how are readers told?
- How wide is the ring, and who in it could be harmed by being a suspect?
