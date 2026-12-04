# Research papers

Use this when members of a learned society, or an editorial board, want to
score one version of a research paper by its DOI, without the proof showing
which member gave which score. A junior researcher may need to criticise a
senior one, and the authors can know who in their field read the paper and
who objects to it, so most of this page is about what the proof cannot hide,
and about which DOI to score.

## Fit

- Status: supported today, for papers.
- NIP-85 kind: 30385 identifier assertion, with `k = doi`.
- Subject: a DOI that names one version of the paper, as `doi:<DOI name>`.
- Canonical helper: `canonicalDoiSubject`.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Metric: `rank` in coarse steps, aggregated by median, under the review
  criteria the circle publishes: 100 the version supports its conclusions
  with its methods and evidence, 50 supports them in part, 0 does not support
  them.
- Threshold: three distinct signers.

This is not [article, research, and long-form review](./article-research-review.md),
which scores a Nostr long-form record by its address. This page scores a paper
published outside Nostr, by its DOI. Data sets are left to
[model, data set, and firmware review](./model-dataset-firmware-review.md),
which binds a score to the file's SHA-256: a DOI names a registration record,
not the bytes a verifier would load.

The `k` value is `doi`, the NIP-73 type for a paper, and the subject is a DOI:
NIP-73 writes it as `doi:<id, lowercase>`. No other built-in profile uses
`doi`, and proof v2 binds `k`.

## Subject design

- A DOI can name every version of a work or one version. Score a DOI that
  names the version the members read. A repository can register a DOI for each
  version beside one for every version: Zenodo does, and its help says its DOI
  for every version resolves to the latest version's page. Read the version's
  own DOI from that version's record. A preprint server can give one DOI to
  every version of a preprint, as arXiv does, whose DOI always points to the
  latest version: such a DOI names no one version, so score the paper once a
  version of it has a DOI of its own, such as the version a journal publishes.
- The verifier cannot tell a DOI for every version from a DOI for one
  version. The circle checks which it has before anyone scores, and the
  verifier pins the DOI as the expected subject.
- Build the subject with `canonicalDoiSubject` from the DOI name, such as
  `10.88888/veil-example-4k7q2`, with or without `doi:`. NIP-73 writes a DOI in
  lower case, and the DOI Handbook's section on the case insensitivity of the
  DOI name (2025 edition) makes a DOI name case-insensitive only for the
  letters A to Z. The helper writes those letters in lower case and keeps every
  other character as written, as a letter such as `Á` in lower case would make
  another DOI. It refuses a URL, a percent-encoded name, and a name with
  whitespace in it, rather than guess which DOI was meant: give it the DOI name
  itself.
- The ring is formed for the society's members, or for the editorial board,
  not for one paper's readers, and it scores every paper in the round. A
  curator the society trusts checks each member and admits a fresh random key
  used in this ring only. Each member scores only versions they have read: the
  verifier cannot check that rule.
- The subject is a DOI, so the verifier cannot tell when a ring key belongs to
  an author, or to anyone else with a conflict, and it sets no signature
  aside. Form the ring for each round from members who declare no conflict
  with the papers in it, leaving the authors out. Where the curator cannot be
  sure, raise `minDistinctSigners` by one for each ring key that may be theirs.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Name the review criteria in the circle manifest's `purpose`, and
  name the publisher in the deployment policy's `acceptedPublishers`.

## New versions, corrections, and retractions

- A new version with a DOI of its own is a new subject, unscored until the
  circle scores it. The old score stays a score of the version the members
  read, so do not show it beside the new one.
- A correction or a retraction does not change a score. Check the version's
  current status with its registration agency before showing a score, such as
  its Crossmark record where its publisher uses Crossmark, and show a
  retraction or a correction in place of the score.
- The circle can score a corrected or retracted version again, in a new round
  from a new ring with keys used in that ring only: one ring that scores the
  same DOI again gives each member the same key image both times, which ties a
  member's two scores together. A new score from the same publisher replaces
  its last one on relays, and the old one stops verifying once the
  deployment's freshness window has passed.

## What the authors can tell

A society knows its members, and an editorial board is named. The authors of a
paper can know who in their field read it and who objects to it, and a senior
author can act against a junior member's career. It follows that:

- Membership of the society's ring shows that a member belongs to the society,
  and of a board's ring that they sit on the board, which is usually public. A
  board is small, so a score from three of its members is a score from three
  named people out of a few.
- Each round's ring leaves out the authors and the members who declare a
  conflict, so the curator knows who was left out, and the ring's size against
  the society's shows how many were. With one paper in a round, that count is
  its authors and its declared conflicts. Score several papers in each round,
  from one ring that leaves out the authors and declared conflicts of all of
  them, so that the count belongs to no one paper.
- A score from the few members who work in a paper's field points at those
  few.
- Coarse steps hide a value only from those who do not know the facts behind
  it. An author who knows who objects to the paper can match a 0 to them.
- A score from every member of the ring shows that each took part, and a
  collector that sees who sends each score knows who gave it.
- A ring key is a receipt: it shows whether its holder scored and what they
  gave, so a senior author who can press members to show their keys can find
  who scored. Nobody can check that a key was destroyed, and a key derived
  from one the member keeps can be derived again.

So publish a paper's score only once well more members have read it than the
threshold, collect scores over a channel that does not show the sender, and
treat every value as visible to the authors. The collector sees how many
scores it holds, not how many members read the paper, so a member holds back
a score where they believe few others in the field read it, and the collector
publishes only once it holds well more scores than the threshold. Have each
member score with a fresh random key for the round, not one derived from a key
they keep, and destroy it once the scores are collected. That protects those
who scored only while those who did not score destroy theirs too: a member who
keeps a key can clear themselves, which narrows down the rest.

## What to publish

- A kind 30385 assertion created with `aggregateIdentifierContributions`, with
  the version's DOI in `d` and `doi` in `k`.
- A `rank` in the coarse steps above, under criteria published before anyone
  scores. Collectors refuse any rank but 0, 50, or 100, and a contribution
  that carries any other metric. Every value is public and the profile's bound
  checks only the range, so a rank between the steps, such as 37, or a second
  metric can single out its author, and shows an author who told a member
  which value to give whether they gave it. With an even number of scores the
  median can fall between two steps: 100, 100, 50, and 0 publish 75.
- The score is the circle's opinion of one version under its criteria, not a
  finding that the paper is wrong or that its authors did anything wrong, and
  not the paper's peer review. Hand it to the society's own process, and
  publish it on public relays only where that process decides to.
- Publish under a key used for this profile only. `k` is not part of an
  event's relay address, which is its kind, its publisher, and its `d` tag.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a score should stand. A NIP-40 `expiration` bounds a score's life
  only while the publisher is named in `acceptedPublishers`, as the circle does
  not sign the tag.
- No names, review comments, or account of the review, in the subject, the
  content, or the tags.

## Implementation recipe

1. The society publishes its review criteria and the papers in the round, by
   the DOI of the version to score, and forms one ring for the round: a
   curator it trusts checks each member and admits a fresh random key used in
   this ring only, leaving out the authors and anyone who declares a conflict.
2. A member contributes one coarse score for each version they have read, with
   `contributeIdentifierAssertion` under `k = doi`, over a channel that does
   not show the sender. The collector refuses any rank but 0, 50, or 100.
3. Once it holds well more scores than the threshold, the publisher aggregates
   with proof v2 and
   `contributionBounds: { rank: RESEARCH_PAPER_REVIEW_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, and hands the assertion to the society's process.
4. That process decides whether to publish, and gives the authors a route to
   answer.
5. A reader's app verifies the assertion under a deployment policy for that
   DOI, checks the version's current status, and shows the score beside the
   criteria and the authors' answer.

## Worked example

The DOI in this example sits under `10.88888`, a prefix Crossref uses only for
testing: Crossref's registry lists it under its "Test accounts" member, at
`https://api.crossref.org/prefixes/10.88888`, and Crossref's staff say on its
community forum that the prefix is used strictly for testing. The DOI is not
registered, so the example scores no real paper, and it can go to a public
relay. A real score stays with the society's process until it decides to
publish.

<!-- use-case-example: research-paper-review -->

## Deployment policy

A verifier names the society's circle, the publisher, the DOI, how long a
score stands, and the bound on the published rank. A deployment that wants
more members behind a score raises the threshold, as here, and keeps the
number who read the paper well above it:

```ts
const policy = createDeploymentPolicy(RESEARCH_PAPER_REVIEW_PROFILE, {
  acceptedCircleIds: [societyCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: canonicalDoiSubject('10.88888/veil-example-4k7q2'),
  maxAgeSeconds: 365 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 5,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

The policy reads `k` from the profile, and `metricPolicies` bounds the
published `rank`. The profile verifier refuses an assertion that holds a signed
metric the profile does not list, unless `metricPolicies` names it, so a
deployment that adds a metric names it there. The worked example has three
signers, so it would fail this policy's threshold of five. Each round uses
fresh ring keys, so the next round's ring is a new circle: name it in
`acceptedCircleIds` when its scores are published.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the DOI of the version shown and `k` equal to
  `doi`.
- The circle is the society's ring for the round, and the assertion came from
  the publisher named in `acceptedPublishers`.
- The signers meet the deployment's threshold. The verifier sets nothing aside
  for a DOI.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks a rank. Aggregate with the same bound, which
  refuses such a contribution, naming its index, before anything is published.
  The bound checks only the range, not the steps. A bare `verifyProof` checks
  it only when passed the same `contributionBounds`.
- The version's current status, from its registration agency.

## What this proves

- Distinct members of the society's ring scored the same DOI.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds each contribution to kind 30385, the DOI, and the `doi`
  type.

## What not to claim

- Do not claim the paper is right or wrong, or that its authors did anything
  wrong. The score is whether the members who scored found that the version
  supports its conclusions under the circle's criteria.
- Do not claim the score is the paper's peer review, or the journal's view.
- Do not claim the score covers another version, a correction, or the paper's
  authors.
- Do not claim the members who scored read the paper. That rests on the
  society's rule that members score only versions they have read.
- Do not claim the authors cannot tell who scored. They can know who in their
  field read the paper and who objects to it, so a score from a few points at
  those few, and they can match a low value to whoever objects.
- Do not claim the proof hides who took part when every member of the ring
  scores, or from a collector that sees who sends each score.

## Opinion, evidence, and appeal

A score names a paper and so its authors, and can read as an accusation against
them. It is personal data where the authors are identifiable people, as a
paper's authors usually are. Keep the evidence behind a score, and any appeal,
in the society's own process, give the authors a route to answer a score there,
and publish on public relays only where that process decides to. Nobody can
open a signature to find who gave a score, so an appeal is about the paper and
the criteria, not about who scored.

## Failure handling

- Reject assertions about another DOI, under another `k`, from another circle
  or an unknown one, below the threshold, from an unnamed publisher, or stale.
- Show a retraction or a correction in place of a score of the version it
  applies to.
- Treat a new version as unscored, not as scored like the old one.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score names a paper, can read as an accusation against its authors, and is personal data where they are identifiable people, as a paper's authors usually are. | Present it as the circle's opinion, keep evidence and appeal in a governed process, publish on public relays only where that process decides to, and give the authors a route to respond. |
| A society knows its members, a board is named, and the authors can know who in their field read the paper and who objects to it. | Publish only once well more members have read the paper than the threshold, and treat every value as visible to the authors. |
| A ring formed for one paper's readers shows that each of them read it. | Form one ring for the society or the board, and have each member score only the versions they have read. |
| A ring key is a receipt: it shows whether its holder scored and what they gave. Nobody can check that a key was destroyed, and a key derived from one the member keeps can be derived again. | Have each member score with a fresh random key for each round and destroy it once the scores are collected, which protects those who scored only while those who did not destroy theirs too. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a key as retaliation. |
| A DOI can name every version of a work, and the verifier cannot tell which kind it has. | Score only a DOI that names one version, and pin it as the expected subject. |
| A paper can be retracted, corrected, or replaced by a new version after it is scored, and one ring that scores the same DOI again ties each member's two scores together. | Check the version's status with its registration agency before showing a score, show a retraction or a correction in its place, treat a new version as unscored, and score a version again only in a new round, from a new ring. |
| The subject is a DOI, so the verifier sets no signature aside for an author or anyone else with a conflict in the ring. | Form the ring for each round from members who declare no conflict, leave the authors out, and raise `minDistinctSigners` by one for each ring key that may be theirs. |
| Every value is public, and the bound checks only the range, so a second metric or a rank between the steps can single out its author. | Refuse any metric but `rank` and any rank but 0, 50, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A score goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| A score from every member shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Who scores: the society's members in the field, or the editorial board?
- What do the review criteria ask, and how are conflicts declared?
- How many scores must the collector hold before a paper's score is published?
- How long does a score stand, and who decides whether it is published?
