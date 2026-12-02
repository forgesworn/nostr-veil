# Protocol proposals

Use this when client and relay developers want to say whether they would
implement a proposed protocol change, without the proof showing which
developer took which stance.

## Fit

- Status: supported today.
- NIP-85 kind: 30383 event assertion.
- Subject: the id of the NIP-34 event that carries the revision the circle
  read: a patch (kind 1617), a pull request (kind 1618), or a pull request
  update (kind 1619).
- Canonical helper: `canonicalEventSubject`.
- Helpers: `contributeEventAssertion`, `aggregateEventContributions`.
- Proof version: v2.
- Useful metrics: `rank`, as a stance in coarse steps.

NIP-34 lets anyone send a patch or a pull request to a git repository
announced on Nostr (kind 30617), such as one that holds a protocol's specs. A
patch carries the change in its content, and a pull request or an update names
the tip commit of the change in its `c` tag. An event cannot change, and a
revision is a new event, so a score on an event's id stays with the exact
change the circle read. A public thread shows who supports a proposal, and an
implementer may not want to oppose a colleague or a large project in public.
This profile lets implementers state a stance that counts without showing
whose stance is whose.

## Subject design

- Use kind 30383: the subject is one event, by its id. Canonicalise it with
  `canonicalEventSubject`, which lower-cases the id and checks it is 64 hex
  characters, and put it in both `d` and `e`.
- Score the event that carries the revision the circle read. A revised patch,
  or a pull request update, is a new event and so a new subject: state stances
  on it afresh, and read the old score as a score of the old revision.
- One patch of a set does not pin the rest. Score a proposal sent as a single
  patch, or as a pull request, whose tip commit covers every change in it.
- A proposal opened only outside NIP-34, such as a pull request on a code
  host, has no event id until someone sends it as a NIP-34 event, and that
  event's author is whoever sent it, who need not be the proposal's author.
- Leave a proposal's authors out of the ring that scores it. The subject is an
  event id, so the proof cannot detect an author scoring their own proposal.
- Admit one key per implementation, and say which implementations the circle
  covers. Distinct keys are not distinct projects.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the implementer circle member keys that no other circle
  uses, such as per-circle keys derived with nsec-tree, and name its publisher
  in the deployment policy's `acceptedPublishers`.

## What to publish

- A kind 30383 assertion created with `aggregateEventContributions`, with the
  event id in `d` and `e`.
- A `rank` stance in coarse steps, stated before anyone scores, because every
  contributed value is public: 100 would implement as written, 50 would
  implement with changes, 0 would not implement.
- Publish under a key used for this profile only. A NIP-85 assertion is
  addressed by its kind, its publisher, and its `d` tag, so one publisher's
  scores for two profiles about the same event would replace one another on
  relays.
- The profile allows 300 seconds after `created_at`, so a stance goes stale
  five minutes after it is published. Set `maxAgeSeconds` in the deployment
  policy to how long a stance should count, such as the review period for the
  proposal.
- Reasons and suggested changes elsewhere, not in the assertion. A comment
  signed with a member's own key shows who wrote it.

## Implementation recipe

1. A curator admits one key per client or relay implementation.
2. For each proposal, form the ring without the proposal's authors, each
   member with a key used in that ring only, such as one derived per ring with
   nsec-tree. Fetch the
   patch or pull request, check its id and its author's signature with
   `verifySignedEvent()`, and read the change it names.
3. Members state a stance with `contributeEventAssertion`, over a channel that
   does not show the sender, and the assertion is aggregated with proof v2.
4. Readers verify the event id, circle, threshold, and freshness, and read the
   stance beside the public discussion.
5. When the proposal is revised, members state stances on the new event.

## Worked example

<!-- use-case-example: protocol-proposal-review -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30383, with `d` and `e` equal to the id of the patch, pull request, or
  pull request update the reader holds.
- The circle is the one formed for this proposal, accepted for it alone, and
  `proof.distinctSigners` meets the threshold. A circle formed for another
  proposal can hold this one's authors. Per-circle keys hide whose key is whose, so keeping a
  proposal's authors out of its ring rests on the curator.
- The assertion came from the publisher named in `acceptedPublishers`, the
  aggregate is the median the profile pins, and the assertion is fresh under
  the deployment policy's window.

## What this proves

- Distinct members of the accepted circle stated a stance on the same proposal
  revision.
- The published `rank` matches the median of the signed stances.
- Proof v2 binds the stance to kind 30383 and the `e` subject hint.

## What not to claim

- Do not claim the proposal is sound, secure, or compatible. The proof carries
  implementers' stated stances.
- Do not claim any member will implement it. A stance is stated intent.
- Do not claim the score covers a later revision of the proposal.
- Do not claim the members maintain distinct implementations. Distinct keys are
  not distinct projects.
- Do not claim nobody can learn who took which stance. The ring lists every
  member, so a stance from every member shows that each took part, and a
  collector that knows who sent each stance knows who gave it.

## Failure handling

- Reject events about another event id, unknown circles, proofs below the
  threshold, and stale stances.
- Show a revised proposal as unscored until the circle states stances on the
  new revision.
- Show disagreement between implementer circles as disagreement.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score for one revision can be read as a score for the proposal as it now stands. | Score the event that carries the revision read, and treat a later revision as unscored. |
| One patch of a set does not pin the rest. | Score a single patch or a pull request, whose tip commit covers the whole change. |
| A proposal's authors, or one developer with several keys, can sit in the circle. | Admit one key per implementation, and leave a proposal's authors out of the ring that scores it. |
| A stance from every member shows who took part, and a collector can see who sent each stance. | Keep the ring well above the threshold, and collect stances over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and name its publisher in `acceptedPublishers`. |

## Policy choices

- Which implementations does the circle cover, and who holds each key?
- How long does a stance count?
- How long does the circle wait for stances before publishing?
