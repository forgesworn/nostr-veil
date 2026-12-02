# Clients who post jobs and bounties

Use this when freelancers who have worked for a client want to score how it
dealt with them, so that others can decide whether to take its next job or
bounty, without the proof showing which of them gave which score.

## Fit

- Status: supported today.
- NIP-85 kind: 30382 user assertion.
- Subject: the client's pubkey in `d` and `p`: the key that publishes its job
  posts and bounties, such as NIP-99 listings for work.
- Canonical helper: `canonicalPubkeySubject`.
- Helpers: `contributeAssertion`, `aggregateContributions`.
- Proof version: v2.
- Useful metrics: `rank`, in coarse steps.

NIP-99 covers work opportunities as well as goods, and treats the key that
signs a listing as the party that created it. So a job post or a bounty can be
a NIP-99 listing, and the client is the key behind it. A post closes when the
work is taken, and the client posts again, so this profile scores the client,
which outlasts its posts. To score one listing, use
[classifieds and single listings](./classified-listing-review.md).

## Subject design

- Use kind 30382: the client acts under a Nostr key, the one that signs its
  listings.
- Canonicalise the key with `canonicalPubkeySubject`, which trims and
  lower-cases it and checks it is 64 hex characters. Convert an `npub` first,
  and put the key in both `d` and `p`.
- One assertion covers one key. A client that posts under several keys is
  scored under each separately.
- Only members who worked for the client score it. The proof cannot show that
  they did: the guild's collection rule decides who may score.
- If the client is a member of the circle, one valid signature may be its own.
  The profile verifier sets one signature aside when it counts signers, so a
  score about a member needs one more signer than the threshold. If the client
  did sign, its value stays in the median: keep clients out of the circle to
  keep their own values out of their scores.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the freelancer circle member keys that no other circle
  uses, such as per-circle keys derived with nsec-tree, and name its publisher
  in the deployment policy's `acceptedPublishers`.

## What to publish

- A kind 30382 assertion created with `aggregateContributions`, about the
  client key.
- A `rank` in coarse steps, stated before anyone scores, because every
  contributed value is public: 100 paid in full on the agreed terms, 50 paid
  late or only after a dispute, 0 did not pay or misdescribed the work.
  Coarse steps hide a value from outsiders, not from the client: it knows how
  it treated each member, so it can match a 50 or a 0 to whoever it paid late
  or did not pay.
- Nothing until well more members have worked for the client than the
  threshold. The client knows whom it hired, so a score from a few of them
  points at those few.
- Publish under a key used for this profile only. A NIP-85 assertion is
  addressed by its kind, its publisher, and its `d` tag, so one publisher's
  scores for two profiles about the same key would replace one another on
  relays.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a client's score should stand, and score again as new work ends.
- No job details, amounts, invoices, or messages in the assertion.

## Implementation recipe

1. A guild of freelancers forms the circle, and agrees which work counts: a job
   or a bounty taken from a client's listing.
2. A member who worked for the client contributes one coarse score with
   `contributeAssertion`, over a channel that does not show the sender.
3. The guild publishes a client's score only once well more of its members have
   worked for that client than the threshold, aggregated with proof v2.
4. A freelancer's app verifies the subject, circle, threshold, and freshness,
   then uses the score to decide whether to take the work, or to ask for part
   payment up front or escrow.
5. The client can answer a score through the guild's appeal route, and the
   guild publishes a new score when one changes.

## Worked example

<!-- use-case-example: job-bounty-client-reputation -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30382, with `d` and `p` equal to the key that signed the job post or
  bounty in hand.
- The circle is accepted as a freelancer circle, and the assertion came from
  the publisher named in `acceptedPublishers`.
- `proof.subjectInRing` is false, or compare `proof.independentSigners`
  against the threshold. `verifyUseCaseProfile` does this.
- The aggregate is the median the profile pins, and the assertion is fresh
  under the deployment policy's window.

## What this proves

- Distinct members of the accepted circle scored the same client key. Where
  the client is a ring member, the profile sets one signature aside before it
  compares the signers with the threshold, as one may be the client's own.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds the score to kind 30382 and the `p` subject hint.

## What not to claim

- Do not claim the client will pay for the next job or bounty, or that each
  score is fair to the client.
- Do not claim the members who scored worked for the client. The guild's
  collection rule says who may score.
- Do not claim the client cannot tell who scored. It knows whom it hired, and
  where few members have worked for it, a score points at those few. It also
  knows how it treated each of them, so it can match a 50 or a 0 to the members
  it paid late or did not pay. The ring
  lists every member, so a score from every member, less the client where it is
  a member, shows that each took part, and a collector that knows who sent each
  score knows who gave it.
- Do not treat the score as a finding that the client acted in bad faith.

## Failure handling

- Reject events about another key, unknown circles, proofs below the threshold
  once a set-aside signature is taken out, and stale scores.
- Fall back to part payment up front, escrow, or a small first job when no
  accepted circle has scored the client.
- Let the client answer a score, and publish a new score when an appeal or
  later work changes it.
- A client can post under a new key. Treat an unscored key as unscored, not as
  a clean record.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score names a client and can read as an accusation. | Keep the evidence behind each score with the guild, give the client a route to answer it, and publish appeal and correction rules before anyone acts on a score. |
| The client knows whom it hired, and how it treated each of them. | Publish only once well more members have worked for the client than the threshold, and treat a low score as visible to the client, which can match a 50 or a 0 to whoever it paid late or did not pay. |
| The client may be a member of the circle. | Verify through the profile, which sets one signature aside for a subject in the ring when it counts signers, and keep clients out of the circle to keep their own values out of their scores. |
| A score from every member shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and name its publisher in `acceptedPublishers`. |

## Policy choices

- Which work counts: jobs, bounties, or both?
- How does the guild know how many of its members have worked for a client?
- How long does a score stand, and what triggers a new one?
- How does a client answer a score?
