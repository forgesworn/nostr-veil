# Community moderators and admins

Use this when members of a community want to score how one of its moderators
or admins applies the community's rules, without the proof showing which
member gave which score. The moderator can remove posts and members, and knows
whose cases it handled, so most of this page is about what the proof cannot
hide.

## Fit

- Status: supported today.
- NIP-85 kind: 30382 user assertion.
- Subject: the moderator's pubkey, in `d` and `p`.
- Canonical helper: `canonicalPubkeySubject`.
- Helpers: `contributeAssertion`, `aggregateContributions`.
- Proof version: v2.
- Metric: `rank` in coarse steps, aggregated by median: 100 applied the
  community's published rules fairly and consistently, 50 inconsistently or
  only after an appeal, 0 outside the rules.
- Threshold: three distinct signers, or four where the moderator's own key is
  in the ring.

A NIP-72 community definition (kind 34550) lists its moderators as `p` tags
with the role `moderator`, and the relay that hosts a NIP-29 group signs a list
of the group's admins (kind 39001). Either way a moderator acts under a Nostr
key, and this profile scores that key. To score how a NIP-72 community is
moderated as a whole, use
[moderated communities](./moderated-community-review.md), which scores its
definition by address.

## Subject design

- The subject is the moderator's key as 64 lowercase hex characters, exactly
  as the definition's `p` tag or the admin list carries it.
  `canonicalPubkeySubject` trims and lower-cases a key and checks its length.
  Convert an `npub` first, and put the key in both `d` and `p`.
- Name the moderator by that key only: never by a name, a handle on another
  service, or anything else that points at the person behind the key.
- One assertion covers one key. A moderator with two keys is two subjects.
- The ring is formed for one community, from its members, by a curator the
  members trust. Accept only that community's circle for its moderators: a
  moderator can serve several communities, and a score from one says nothing
  about the others.
- A moderator is usually a member too. Keep the moderators and admins out of
  the circle that scores them. With the fresh random keys this page asks for,
  the verifier cannot see which ring key is the moderator's, so only the
  curator can keep it out. A ring of members' own keys cannot follow the key
  control above, as an own key cannot be destroyed and stays a receipt. Where a
  curator admits own keys anyway and the moderator's is among them, the profile
  verifier sets one signature aside, as
  it may be the moderator's own: the builders refuse a contribution about the
  signer's own key, but a modified client can still make one. A score then
  needs four signers under the profile's threshold of three, and the ring needs
  at least six members so that one member besides the moderator has not scored.
  Keep it well above that. A signature of the moderator's own would still count
  in the median: only keeping the moderator out of the circle keeps their value
  out of their score.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the circle member keys that no other circle uses, such as
  fresh random keys for each round, and name its publisher in the deployment
  policy's `acceptedPublishers`.

## What the moderator can tell

The moderator knows whose posts, reports, and appeals it handled, and how it
ruled on each. In a NIP-29 group an admin removes a member with an event it
signs that names the member (kind 9001), and NIP-29 expects the group's state
to be rebuilt from such events. It follows that:

- A score from the few members whose cases the moderator handled points at
  those few, however large the ring is.
- Coarse steps hide a value only from those who do not know the facts behind
  it. The moderator can match a 0 to a member it ruled against.
- The ring is public. A score from every member, less the moderator where it
  is a member, shows that each of them took part.
- Every contributed value is public, and a collector that sees who sends each
  score knows who gave it.
- A ring key is a receipt: it shows whether its holder scored and what they
  gave, so a moderator that can press members to show their keys can find who
  scored. Nobody can check that a key was destroyed, and a key derived from one
  the member keeps can be derived again.

So publish a score only once well more members have had a case handled by the
moderator than the threshold, collect scores over a channel that does not show
the sender, and treat every value as visible to the moderator. Have each member
score with a fresh random key for the round, not one derived from a key they
keep, and destroy it once the scores are collected. That protects those who
scored only while those who did not score destroy theirs too: a member who
keeps a key can clear themselves, which narrows down the rest.

## What to publish

- A kind 30382 assertion created with `aggregateContributions`, about the
  moderator's key.
- A `rank` in the coarse steps above, stated before anyone scores. Collectors
  refuse any rank but 0, 50, or 100, and a contribution that carries any other
  metric. Every value is public and the profile's bound checks only the range,
  so a rank between the steps, such as 37, or a second metric can single out
  its author, and shows a subject that told a member which value to give
  whether they gave it. With an even number of scores the median can fall
  between two steps: 100, 100, 50, and 0 publish 75.
- Nothing until well more members have had a case handled by the moderator
  than the threshold.
- The score is the circle's opinion of how the moderator applied the rules,
  not a finding that it abused the role. Hand it to whoever runs the
  community's own review of its moderators, and publish it on public relays
  only where that review decides to.
- Publish under a key used for this profile and this community only. A NIP-85
  assertion is addressed by its kind, its publisher, and its `d` tag, so one
  publisher's scores of the same key under two profiles, or for two
  communities, would replace one another on relays.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a score should stand. A NIP-40 `expiration` on the assertion
  bounds its life only while the publisher is named in `acceptedPublishers`:
  the circle does not sign the tag, so anyone else could strip it and sign the
  proof again under their own key.
- No account of a case, no post, and no member's name in the assertion.

## Implementation recipe

1. The members choose a curator, who admits to the community's circle a fresh
   random key from each member for the round and keeps its moderators and
   admins out.
2. A member who had a post, a report, or an appeal handled by the moderator
   contributes one coarse score with `contributeAssertion`, over a channel that
   does not show the sender. The collector refuses any rank but 0, 50, or 100.
3. Once well more members have had a case handled than the threshold, the
   publisher aggregates with proof v2 and
   `contributionBounds: { rank: COMMUNITY_MODERATOR_REVIEW_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, and hands the assertion to the community's review.
4. The review verifies it under a deployment policy for that moderator, hears
   the moderator, and decides what to do and whether to publish.
5. The moderator answers a score through the review. A later round, with a
   new ring, gives a new score.

## Worked example

The moderator in this example is a stand-in key, which is why the example can
go to a public relay. A real score stays with the community's review until it
decides to publish.

<!-- use-case-example: community-moderator-review -->

## Deployment policy

A verifier names the community's circle, the publisher, the moderator, how
long a score stands, and the one metric it accepts:

```ts
const policy = createDeploymentPolicy(COMMUNITY_MODERATOR_REVIEW_PROFILE, {
  acceptedCircleIds: [communityCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: moderatorPubkey,
  maxAgeSeconds: 30 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

`rejectUnknownMetrics: true` refuses every metric that `metricPolicies` does not
name, so `rank` must be named there: set alone, it refuses the profile's own
metric too. The profile verifier refuses an assertion that holds a signed metric
the profile does not list, unless `metricPolicies` names it, whether or not the
switch is set. Each round uses fresh ring keys, so the next round's ring is a
new circle: name it in `acceptedCircleIds` when its scores are published.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30382, with `d` and `p` equal to the moderator key in hand.
- The circle is the one formed for the community the moderator serves, and the
  assertion came from the publisher named in `acceptedPublishers`.
- `proof.subjectInRing` is false, or compare `proof.independentSigners`
  against the threshold. The profile verifier does this.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks a rank. Aggregate with the same bound, which refuses
  such a contribution, naming its index, before anything is published. The
  bound checks only the range, not the steps. A bare `verifyProof` checks it
  only when passed the same `contributionBounds`.

## What this proves

- Distinct members of the accepted circle scored the same moderator key.
  Where that key is a ring member, the profile sets one signature aside before
  it compares the signers with the threshold.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds each contribution to kind 30382 and the `p` subject hint.

## What not to claim

- Do not claim the moderator acted unfairly, or fairly. The score is the
  circle's opinion.
- Do not claim the members who scored had a case handled by the moderator. The
  circle's collection rule says who may score.
- Do not claim the moderator cannot tell who scored. It knows whose cases it
  handled and how it ruled on each, so a score from a few points at those few,
  and it can match a low value to a member it ruled against.
- Do not claim the proof hides who took part when every member of the ring
  scores, less the moderator where it is a member, or from a collector that
  sees who sends each score.

## Personal data and appeal

A moderator's key points at a person, so a score about it is personal data,
and a low score can read as an accusation. Keep the evidence behind a score,
and any appeal, in the community's own process for reviewing its moderators.
Give the moderator a route to answer a score through that process, and publish
on public relays only where it decides to. Nobody can open a signature to find
who gave a score, the curator included, so an appeal is about the moderation,
not about who scored.

## Failure handling

- Reject assertions about another key, from another community's circle or an
  unknown one, below the threshold once a set-aside signature is taken out,
  from an unnamed publisher, or stale.
- Treat a low score as a reason to review the moderator's actions, not as the
  outcome of that review.
- A moderator can act under a new key. Treat an unscored key as unscored, not
  as a clean record.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score names a person and can read as an accusation. | Present it as the circle's opinion, keep evidence and appeal in the community's review, publish on public relays only where that review decides to, and give the moderator a route to respond. |
| The moderator knows whose cases it handled, and how it ruled on each. | Publish only once well more members have had a case handled than the threshold, and treat every value as visible to the moderator. |
| A ring key is a receipt: it shows whether its holder scored and what they gave. Nobody can check that a key was destroyed, and a key derived from one the member keeps can be derived again. | Have each member score with a fresh random key for each round and destroy it once the scores are collected, which protects those who scored only while those who did not destroy theirs too. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a key as retaliation. |
| The moderator may hold a key in the ring. | Keep moderators and admins out of the circle: with fresh random keys only the curator can. A ring of members' own keys cannot follow the key control, as an own key cannot be destroyed; where a curator admits own keys anyway, the profile sets one signature aside, so keep the ring at least three members above the threshold, and well above that. |
| A moderator serves several communities. | Accept only the circle formed for the community in question, with the moderator's key as the expected subject. |
| Every value is public, and the bound checks only the range, so a second metric or a rank between the steps can single out its author. | Refuse any metric but `rank` and any rank but 0, 50, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A score goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| A score from every member shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Who counts as a member, and does a former member score?
- Which cases let a member score a moderator: a post, a report, an appeal?
- How does the community know how many members have had a case handled by a
  moderator?
- How long does a score stand, and who decides whether it is published?
