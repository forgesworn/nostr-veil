# Moderated communities

Use this when members of a NIP-72 moderated community want to score how it is
moderated, without the proof showing its moderators which member gave which
score.

## Fit

- Status: supported today.
- NIP-85 kind: 30384 addressable event assertion.
- Subject: the community definition's address,
  `34550:<owner-pubkey>:<d-tag>`.
- Canonical helper: `canonicalAddressSubject`.
- Helpers: `contributeAddressableAssertion`,
  `aggregateAddressableContributions`.
- Proof version: v2.
- Useful metrics: `rank`.

A NIP-72 community definition (kind 34550) names a community, describes it,
and lists its moderators as `p` tags. Members post with kind 1111 events that
tag its address, moderators approve posts with kind 4550 events, and clients
show the posts its moderators approve. Members have reason not to criticise
the moderators in public. This profile lets members score the moderation
without showing which member gave which score.

A NIP-29 relay-based group is a different subject. Its metadata (kind 39000)
is signed by the relay that hosts it, and its admins are listed in a separate
relay-signed event (kind 39001), so a pin on the metadata's revision does not
cover them. This page covers NIP-72 communities.

## Subject design

- Use kind 30384: the definition is an addressable event, identified by its
  kind, its owner's pubkey, and its `d` tag.
- Build the subject with `canonicalAddressSubject(34550, ownerPubkey, dTag)`.
  It lower-cases and checks the pubkey, and trims the `d` tag without changing
  its case, so copy the `d` tag from the definition as published. Pin the exact
  address as `expectedSubject`: the profile's address format accepts an
  address of any kind.
- The definition is replaceable. Its owner can change the description, the
  rules, or the moderator list without changing the address. Record the event
  id of the revision the circle reviewed, and treat any other revision, a new
  moderator list included, as unreviewed.
  An outside verifier reads that id from the circle's published review
  record, or from the assertion's `content` under a publisher pinned in
  `acceptedPublishers`, where it is the publisher's claim and not the
  circle's. Keep a copy of the reviewed event, as relays may drop an old
  revision, and ask more than one relay for the current one.
- Score the community's moderation, not its owner or one moderator. Their keys
  are other subjects.
- Keep the owner and the moderators the definition lists out of the circle.
  The subject is an address, so the proof cannot detect them scoring their own
  moderation.
- A curator decides who counts as a member, and whether former members score.
  The proof cannot show that a scorer belongs to the community.
- The ring lists every member key, so a circle of one community's members
  publishes who belongs to it. Have members enrol per-circle keys, such as keys
  derived with nsec-tree, so that the ring does not show their main keys. A
  proof does not say which profile it was made for, so the circle gives it its
  meaning: use those keys in no other circle, and name the circle's publisher
  in the deployment policy's `acceptedPublishers`.

## What to publish

- A kind 30384 assertion created with `aggregateAddressableContributions`,
  with the definition's address in `d` and `a`.
- A `rank` whose meaning is stated before anyone scores: for example, whether
  the moderators the definition lists apply the community's stated rules
  fairly and consistently. Ask members to score in coarse steps, because every
  contributed value is public and a distinctive one can point the moderators at
  its author.
- Publish under a key used for this profile only. A NIP-85 assertion is
  addressed by its kind, its publisher, and its `d` tag, so one publisher's
  scores for two profiles about the same community would replace one another
  on relays.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a review should stand, and score again after the moderator list
  changes.
- The reviewed revision's event id in the circle's published review record.

## Implementation recipe

1. A curator admits members of the community, keeping out its owner and its
   moderators, and each member enrols a per-circle key.
2. Fetch the definition, and note its event id and the moderators it lists.
3. Members contribute with `contributeAddressableAssertion`, over a channel
   that does not show the sender, and the assertion is aggregated with proof
   v2.
4. Before showing the score, fetch the current definition and check its event
   id is the one the circle reviewed. `fetchAddressableEventFromRelay()`
   returns the newest revision a relay sends for the address. Check its
   signature with `verifySignedEvent()` before comparing ids.
5. Show the score where people choose a community to join or post in.

## Worked example

<!-- use-case-example: moderated-community-review -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30384, with `d` and `a` equal to the definition's address, which starts
  with `34550:`. Pin it as `expectedSubject`.
- The circle is accepted for this community, and `proof.distinctSigners` meets
  the threshold. Per-circle keys hide whose key is whose, so keeping the owner
  and the moderators out of the ring rests on the curator.
- The current definition is the revision the circle reviewed.
- The assertion came from the publisher named in `acceptedPublishers`, the
  aggregate is the median the profile pins, and the assertion is fresh under
  the deployment policy's window.

## What this proves

- Distinct members of the accepted circle scored the same community definition
  address.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds the score to kind 30384 and the `a` subject hint.

## What not to claim

- Do not claim the moderators act fairly, or that any approval or removal was
  right. The proof carries the members' consensus.
- Do not claim the scorers belong to the community. The curator's admission
  rule decides who may score.
- Do not claim the score covers a later revision of the definition, such as a
  new moderator list.
- Do not claim nobody can learn who scored. The ring lists every member key, so
  a score from every member shows that each took part, and a collector that
  knows who sent each score knows who gave it.

## Failure handling

- Reject events about another address, unknown circles, stale scores, and
  scores for a revision that is no longer current.
- Show a community whose definition has changed since the review as
  unreviewed.
- If a member's per-circle key becomes linked to their main key, rotate the
  circle.
- Show disagreement between circles as disagreement.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| The owner can change the rules or the moderators after the review. | Record the reviewed event id, check it before acting, and review again on change. |
| The ring publishes who is in the circle. | Have members enrol per-circle keys, and keep the ring well above the threshold. |
| The owner or a moderator can score their own moderation. | Keep them out of the circle. |
| A collector can see who sent each score, and a distinctive value can point at its author. | Collect scores over a channel that does not show the sender, and score in coarse steps. |
| A proof does not say which profile it was made for. | Use the members' per-circle keys in no other circle, and name the circle's publisher in `acceptedPublishers`. |

## Policy choices

- Who counts as a member, and do former members score?
- What does `rank` measure: fairness, consistency, responsiveness, or all of
  these?
- Does a new moderator list lose the score at once?
- How long does a score stand?
