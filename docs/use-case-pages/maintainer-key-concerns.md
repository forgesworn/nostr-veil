# Concerns about a maintainer or a key

Use this when maintainers want to raise a concern about a key their project
trusts, such as a maintainer's key or a key that signs releases, and want it to
surface only once several of them share it. Nobody wants to be first to
confront a colleague. The proof shows how many raised a concern. It shows who
when every member has, or every member but the key's holder where the key is a
member's: keep the ring well above the threshold, and collect concerns without
learning who sent each one.

## Fit

- Status: supported today, for Nostr keys.
- NIP-85 kind: 30382 user assertion.
- Subject: the key's pubkey, such as a maintainer listed in a NIP-34
  repository announcement or a key that signs the project's releases.
- Canonical helper: `canonicalPubkeySubject`.
- Helpers: `contributeAssertion`, then `aggregateContributions` with
  `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `reports_cnt_recd` as a concern. A member who has one contributes
  exactly 1, so the published value is the number of concerns and equals
  `distinctSigners`.

This profile flags a Nostr key. A forge account such as
`maintainer:github:<account>` is scored by
[release, package, and maintainer reputation](./release-package-maintainer-reputation.md),
which publishes a median score rather than a count of concerns.

## Subject design

- The subject is the key in `d` and `p`, as 64 lowercase hex characters.
  Convert an `npub` before signing.
- One assertion covers one key. Raise concerns about each key a holder uses
  separately.
- The flagged key is often a circle member's. The builders refuse a signature
  about the signer's own key, but a modified client can still make one, so the
  profile verifier sets one signature aside when the subject is in the ring,
  and the count then needs one more concern than the threshold. The concerns
  then come from the other members, so the ring needs at least two more
  members than the threshold, and more than that to hide who raised one.
- Keep what the concern is about out of the assertion. The evidence belongs in
  the incident process, where the key holder can answer it.
- [User reputation and abuse reporting](./user-reputation-abuse-reporting.md)
  also publishes `reports_cnt_recd` about pubkeys. Give this profile's circle
  member keys that no other circle uses, such as per-circle keys derived with
  nsec-tree, and name the collector in the deployment policy's
  `acceptedPublishers`.

## What to publish

- Nothing, until the count reaches the threshold. The collector holds the
  concerns it receives, and no assertion exists before then.
- Then a kind 30382 assertion from `aggregateContributions`, with `veil-agg`
  set to `sum` and `reports_cnt_recd` equal to the number of concerns.
- Send it to the project's or the registry's incident process. It names a
  person's key, so publish it on public relays only if that process decides to.
- A NIP-40 `expiration`, so that an old count stops verifying once the review
  should be over. The circle signs neither the time nor the expiration, so
  name the collector in the deployment policy's `acceptedPublishers`, or anyone
  can republish the count without them.
- The profile allows 300 seconds after `created_at`. Set `maxAgeSeconds` in the
  deployment policy to how long the incident process may take to act on a
  count.

## Implementation recipe

1. Admit the project's maintainers into a circle, and name the incident process
   that receives the count.
2. A maintainer with a concern contributes `{ reports_cnt_recd: 1 }` about the
   key, and sends it to the collector over a private channel.
3. When enough distinct maintainers have raised a concern, the collector
   aggregates them with `{ aggregate: 'sum' }` and contribution bounds of
   exactly 1.
4. The incident process verifies the assertion with `verifyUseCaseProfile`,
   pauses automatic trust in the key, and asks the key holder to respond.

## Worked example

The key in this example is a stand-in, which is why the example can go to a
public relay. A real count stays inside the incident process unless that
process decides to publish it.

<!-- use-case-example: maintainer-key-concerns -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30382, with `d` and `p` equal to the key under review.
- `veil-agg` is `sum`, every concern is exactly 1, and the `reports_cnt_recd`
  tag matches the recomputed sum. The publisher chooses `veil-agg`, so require
  it: the same concerns published as a `median` or a `max` read as 1.
- The ring is the project's accepted maintainer circle, and the count meets
  the threshold with one signature set aside when the key is in the ring.
  `verifyUseCaseProfile` does both.
- The assertion came from the collector's key, named in `acceptedPublishers`,
  over the channel the incident process expects, and has not expired.

## What this proves

- At least the threshold of distinct maintainers each raised a concern about
  that key, each counted once.
- The published count matches the signed concerns.
- Proof v2 binds each concern to kind 30382 and the key, so it cannot be
  replayed onto another key or route.

## What not to claim

- Do not claim the key is compromised, or that its holder did anything wrong.
  The proof counts concerns. It does not show what they are, or whether they
  are right.
- Do not claim the concerns are independent. Members can coordinate, and the
  collector sees each concern before the count is published.
- Do not claim a concern can be withdrawn. There is no retraction.
- Do not claim nobody can learn who raised a concern. The ring lists every
  member, so a count that reaches the ring's size, less the key's holder where
  the key is a member's, shows that each of them raised one. A collector that
  knows who sent each concern knows who raised it, and whoever holds a member's
  key can find that member's concern from its key image. Nobody else can open a
  signature, the circle's curator included.
- Do not treat the count as a public finding against the key holder.

## Failure handling

- Reject an assertion about another key, from an unknown circle, below the
  threshold once a set-aside signature is taken out, or with an aggregate other
  than `sum`.
- Pause automatic trust in releases signed by the key while the incident
  process runs, rather than revoking the key on the count alone.
- Record the outcome where the process allows, and let the old count expire.
- If a member's key is seized or leaks, rotate the circle. Whoever holds that
  key can find the concerns made with it.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| The count names a person's key and can read as an accusation. | Keep it inside a governed incident process with evidence, a response from the key holder, and appeal. Publish on public relays only if that process decides to. |
| The collector sees each concern before it surfaces, and can learn who sent it. | Choose a collector the circle trusts, and collect over a private channel that does not show the sender, or accept that the collector knows who raised each concern. |
| A count that reaches the ring's size shows that every member raised a concern. | Keep the ring well above the threshold, and at least three more members than the threshold where the key may be a member's. |
| The flagged key may be a ring member's. | Verify through the profile, which sets one signature aside for a subject in the ring. |
| A concern count is not a key revocation. | Combine it with signature, key rotation, and revocation records, and audit the releases the key signed while the concern was open. |
| An old count outlives the review. | Set a NIP-40 `expiration` on the assertion, and name the collector in `acceptedPublishers` so that nobody else can republish the count without it. |

## Policy choices

- How many concerns open an incident, and how large is the circle?
- Who collects concerns, and who sees the count first?
- What happens to releases signed by the key while the incident runs?
- How does the key holder respond, and how is the outcome recorded?
