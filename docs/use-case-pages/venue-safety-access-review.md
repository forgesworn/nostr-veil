# Venues and places

Use this when a local community group wants to say how venues open to the
public meet a checklist it publishes, such as for safety at night or for
step-free access, without the proof showing which member gave which score. A
score shows that the group's members know the place, a venue's staff can know
its regulars, and a geohash names a cell rather than a venue, so most of this
page is about what the proof cannot hide and what the subject names.

## Fit

- Status: supported today, for a venue open to the public whose location is
  already public.
- NIP-85 kind: 30385 identifier assertion, with `k = geo`.
- Subject: the NIP-73 geohash of the cell that holds the venue's main public
  entrance, at precision 8, as `geo:<geohash>`.
- Canonical helper: `canonicalGeoSubject`.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Metric: `rank` in coarse steps, aggregated by median, against the one
  checklist the circle publishes: 100 meets it, 50 meets it in part, 0 does not
  meet it.
- Threshold: three distinct signers.

Kind 30385 carries one score, `rank`, so a circle scores a venue against one
checklist: safety or access, not both in one score. A group that scores both
scores each checklist from a ring of its own, and publishes its scores under a
publisher key of its own.

This is not [road hazard reports](./vehicle-sensor-hazard-reports.md), which
counts machine reports of a hazard in a cell for an hour. Here people score a
venue, by the cell that holds its entrance.

The `k` value is `geo`, the NIP-73 type for a geohash, and the subject is one:
NIP-73 writes it as `geo:<geohash, lowercase>`, and says geohashes must be
lower case. No other built-in profile uses `geo`, and proof v2 binds `k`. As
its `k` names a geohash, the profile takes no other subject. NIP-73 also names
OpenStreetMap objects, which name a mapped venue rather than a cell, but anyone
can edit, merge, or delete one, and many venues have none, so this profile
scores the cell from the circle's published list.

## Subject design

- A geohash names a cell, not a venue. Before anyone scores, the circle
  publishes the list of venues it scores, each named beside the cell, at
  precision 8, that holds its main public entrance, read from a map. A
  precision 8 cell is about 38 m east to west by 19 m north to south at the
  equator, and narrower east to west away from it: about 24 m by 19 m at 51.5
  degrees north.
- Members take each subject from that list, never from where they stand: a
  phone's position can fall in the next cell, and scores add up only where
  every member writes the same subject.
- Two listed venues can share a cell. Give each the precision 9 cell that holds
  its own entrance, about 4.8 m square at the equator and narrower east to
  west away from it. Where precision 9 does not separate them, as for two
  venues behind one entrance, score neither by cell.
- Build the subject with `canonicalGeoSubject`, from the geohash in the list.
  It writes a geohash in lower case, as NIP-73 requires, and refuses anything
  that is not a geohash of 1 to 12 characters, such as a pair of coordinates.
- Score only a venue open to the public whose location is already public.
  Never score a private home, a place whose location is kept from the public,
  such as a refuge, or anywhere else a score would locate a private person.
- A cell stays the same when the venue in it closes, moves, or changes hands.
  Name the venue beside its cell in the list, and score a new venue in the
  cell in a new round.
- The ring is formed for the whole local group, not for one venue's visitors,
  one ring for each checklist, and it scores every venue on the list. A
  curator the group trusts checks each member's membership and admits a fresh
  random key used in that ring only. Each member scores only the venues they
  have visited: the verifier cannot check that rule.
- The subject is a cell, so the verifier cannot tell when a ring key belongs
  to a venue's owners or staff, and it sets no signature aside. Keep them out
  of the ring that scores the venue. Where the curator cannot be sure, raise
  `minDistinctSigners` by one for each ring key that may be theirs.
- A proof does not say which profile or which checklist it was made for, so
  the circle gives it its meaning. Score each checklist from a ring of its
  own, with keys used in that ring only, name the checklist in that ring's
  circle manifest `purpose`, and name the publisher in the deployment policy's
  `acceptedPublishers`. One ring that scores a cell twice gives each member
  the same key image in both, which ties a member's two scores together.

## What a score shows, and what the venue can tell

A score from a local group shows that its members know the place: that some
of them go there. A venue's staff can know its regulars, and what each of them
found, such as who asked for the ramp. It follows that:

- Membership of the group's ring shows that a member belongs to the group, and
  as the group is local, that they live or spend time near the venues it
  scores. A ring formed for one venue's visitors would show that each of its
  members goes there, which is why the ring here is the whole group's. Admit
  every member to each checklist's ring, so that membership does not show
  which checklist a member cares about, such as step-free access.
- A score of a venue shows that members go there. Leave out a venue where
  being known to go there could harm a member, such as one tied to their
  health, faith, or sexuality.
- A score from the few members who go to a venue points at those few.
- Coarse steps hide a value only from those who do not know the facts behind
  it. A venue's staff can match a 0 to the regular who could not get in.
- A score from every member of the ring shows that each took part, and a
  collector that sees who sends each score knows who gave it.
- A ring key is a receipt: it shows whether its holder scored and what they
  gave, so anyone who can press members to show their keys can find who
  scored. Nobody can check that a key was destroyed, and a key derived from
  one the member keeps can be derived again.

So publish a venue's score only once well more members have visited it than
the threshold, collect scores over a channel that does not show the sender,
and treat every value as visible to the venue. The collector sees how many
scores it holds, not how many members visited the venue, so a member holds
back a score where they believe few others in the group go there, and the
collector publishes only once it holds well more scores than the threshold.
Have each member score with a fresh random key for the round, not one derived
from a key they keep, and destroy it once the scores are collected. That
protects those who scored only while those who did not score destroy theirs
too: a member who keeps a key can clear themselves, which narrows down the
rest.

## What to publish

- A kind 30385 assertion created with `aggregateIdentifierContributions`, with
  the venue's cell in `d` and `geo` in `k`.
- A `rank` in the coarse steps above, against the one checklist published
  before anyone scores. Collectors refuse any rank but 0, 50, or 100, and a
  contribution that carries any other metric. Every value is public and the
  profile's bound checks only the range, so a rank between the steps, such as
  37, or a second metric can single out its author, and shows a venue that
  told a member which value to give whether they gave it. With an even number
  of scores the median can fall between two steps: 100, 100, 50, and 0 publish
  75.
- The score is the group's opinion against its checklist, not a finding that
  the venue is unsafe, inaccessible, or breaks the law. Hand it to the group's
  own process, and publish it on public relays only where that process
  decides to.
- Publish under a key used for this profile and this checklist only, from
  that checklist's own ring. `k` is not part of an event's relay address,
  which is its kind, its publisher, and its `d` tag, so one publisher's scores
  of one cell against two checklists would replace one another.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a score should stand, and no longer than the venue is likely to
  stay as it was scored. A NIP-40 `expiration` bounds a score's life only while
  the publisher is named in `acceptedPublishers`, as the circle does not sign
  the tag.
- No names, times of visits, or account of what happened, in the subject, the
  content, or the tags.

## Implementation recipe

1. The group publishes its checklist and its list of venues by cell, and forms
   one ring for the checklist for the round: a curator it trusts checks each
   member's membership and admits a fresh random key used in that ring only,
   leaving out the owners and staff of the venues on the list.
2. A member contributes one coarse score for each listed venue they have
   visited, with `contributeIdentifierAssertion` under `k = geo` and the cell
   from the list, over a channel that does not show the sender. The collector
   refuses any rank but 0, 50, or 100.
3. Once it holds well more scores than the threshold, the publisher aggregates
   with proof v2 and
   `contributionBounds: { rank: VENUE_SAFETY_ACCESS_REVIEW_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, and hands the assertion to the group's process.
4. That process decides whether to publish, and gives the venue a route to
   answer.
5. An app verifies the assertion under a deployment policy for that cell and
   the checklist's publisher key, and shows the score beside the venue the
   list names and the venue's answer.

## Worked example

The cell in this example is open sea in the South Pacific, far from any land,
where there is no venue and nobody lives, which is why the example can go to a
public relay. A real score stays with the group's process until it decides to
publish.

<!-- use-case-example: venue-safety-access-review -->

## Deployment policy

A verifier names the group's ring for the checklist it shows and the key that
publishes that checklist, the cell, how long a score stands, and the bound on
the published rank. A deployment that wants more members behind a score raises
the threshold, as here, and keeps the number who visited the venue well above
it:

```ts
const policy = createDeploymentPolicy(VENUE_SAFETY_ACCESS_REVIEW_PROFILE, {
  acceptedCircleIds: [accessCircleId],
  acceptedPublishers: [accessPublisherPubkey],
  expectedSubject: canonicalGeoSubject('1r23bn78'),
  maxAgeSeconds: 90 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 5,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

`acceptedPublishers` names the key that publishes the group's access scores,
and `acceptedCircleIds` its access ring: a deployment that shows its safety
scores of the same cell names the safety key and ring instead, and refuses the
others. The policy reads `k` from the profile, and `metricPolicies` bounds the
published `rank`. The profile verifier refuses an assertion that holds a signed
metric the profile does not list, unless `metricPolicies` names it, so a
deployment that adds a metric names it there. The worked example has three
signers, so it would fail this policy's threshold of five. Each round uses
fresh ring keys, so the next round's ring is a new circle: name it in
`acceptedCircleIds` when its scores are published.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the cell the group's list gives for the venue
  and `k` equal to `geo`.
- The circle is the group's ring for the checklist shown, in that round, and
  the assertion came from the key named in `acceptedPublishers` for that
  checklist.
- The signers meet the deployment's threshold. The verifier sets nothing aside
  for a cell.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks a rank. Aggregate with the same bound, which
  refuses such a contribution, naming its index, before anything is published.
  The bound checks only the range, not the steps. A bare `verifyProof` checks
  it only when passed the same `contributionBounds`.

## What this proves

- Distinct members of the group's ring scored the same cell.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds each contribution to kind 30385, the cell, and the `geo`
  type.

## What not to claim

- Do not claim the venue is safe, unsafe, or accessible. The score is whether
  the members who scored found that it met the group's checklist.
- Do not claim the score is about whatever is in the cell now, or about
  another venue in it. It is about the venue the list named for the cell when
  the members scored.
- Do not claim the members who scored visited the venue. That rests on the
  group's rule that members score only venues they have visited.
- Do not claim the proof hides that the group's members go to the venue. A
  score shows that they do.
- Do not claim the venue cannot tell who scored. Its staff can know its
  regulars, so a score from a few points at those few, and they can match a
  low value to whoever it turned away.
- Do not claim the proof hides who took part when every member of the ring
  scores, or from a collector that sees who sends each score.

## Opinion, evidence, and appeal

A score names a place, can read as an accusation against whoever runs it, and
is personal data where that is an identifiable person, such as a sole trader.
Keep the evidence behind a score, and any appeal, in the group's own process,
give the venue a route to answer a score there, and publish on public relays
only where that process decides to. Nobody can open a signature to find who
gave a score, so an appeal is about the venue and the checklist, not about who
scored.

## Failure handling

- Reject assertions about another cell, under another `k`, from another
  circle or an unknown one, below the threshold, from a publisher not named
  for the checklist shown, or stale.
- Treat a low score as a reason to check the venue against the checklist, not
  as a finding.
- A venue can close or move, and another can open in its cell. Treat a cell
  whose venue has changed as unscored until the group scores the new venue.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score names a place, can read as an accusation against whoever runs it, and is personal data where that is an identifiable person, such as a sole trader. | Present it as the circle's opinion, keep evidence and appeal in a governed process, publish on public relays only where that process decides to, and give the venue a route to respond. |
| A geohash locates whatever is in its cell. | Score only a venue open to the public whose location is already public, and never a private home, a place whose location is kept from the public, or anywhere else a score would locate a private person. |
| A score from a local group shows that its members go to the place, and a venue's staff can know its regulars. | Leave out venues where being known to go there could harm a member, publish only once well more members have visited than the threshold, and treat every value as visible to the venue. |
| A ring formed for one venue's visitors shows that each of them goes there. | Form one ring for the whole group, and have each member score only the venues they have visited. |
| A ring key is a receipt: it shows whether its holder scored and what they gave. Nobody can check that a key was destroyed, and a key derived from one the member keeps can be derived again. | Have each member score with a fresh random key for each round and destroy it once the scores are collected, which protects those who scored only while those who did not destroy theirs too. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a key as retaliation. |
| A geohash names a cell, not a venue: two venues can share a cell, and members can work out different cells for one venue. | Publish the list of venues by the precision 8 cell that holds each entrance, give two venues in one cell their precision 9 cells, score neither by cell where precision 9 does not separate them, and pin the listed cell as the expected subject. |
| The proof does not say which checklist was used, one publisher's score of a cell replaces its last one, and one ring that scores a cell twice ties each member's two scores together. | Name the checklist in the circle manifest's `purpose`, and score each checklist from a ring of its own, with keys used in that ring only, under a publisher key of its own, named in `acceptedPublishers`. |
| The subject is a cell, so the verifier sets no signature aside for a venue's owners or staff in the ring. | Keep them out of the ring that scores the venue, and raise `minDistinctSigners` by one for each ring key that may be theirs. |
| A cell stays the same when the venue in it changes. | Name the venue beside its cell in the list, keep `maxAgeSeconds` within how long the venue is likely to stay as scored, and score a new venue in a new round. |
| Every value is public, and the bound checks only the range, so a second metric or a rank between the steps can single out its author. | Refuse any metric but `rank` and any rank but 0, 50, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A score goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| A score from every member shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Which checklist does the group score against, and who writes it?
- Which venues go on the list, and which are left off because being known to
  go there could harm a member?
- How many scores must the collector hold before a venue's score is published?
- How long does a score stand, and who decides whether it is published?
