# Investors, funders, and grant programmes

Use this when applicants want to say how an investor, a funder, or a grant
programme handled their applications, without the proof showing which
applicant gave which score. Applicants fear that a funder will turn down their
next application, and a funder knows who applied to it, whom it turned down,
and how it dealt with each of them, so most of this page is about what the
proof cannot hide.

## Fit

- Status: supported today, for a funder that runs its programmes from a domain
  of its own.
- NIP-85 kind: 30385 identifier assertion, with `k = 40008`.
- Subject: the funder's domain, as `domain:<host>`.
- Canonical helper: `canonicalDomainSubject`.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Metric: `rank` in coarse steps, aggregated by median: 100 the funder handled
  the member's application as it publishes its criteria, its timing, and its
  terms, 50 late or in part, 0 not as published.
- Threshold: three distinct signers.

This is the reverse of
[grant, funding, and proposal review](./grant-funding-proposal-review.md),
where reviewers score a proposal. Here applicants score the funder, by the
domain it runs its programmes from.

The `40008` namespace keeps these scores apart from other profiles' scores of
the same `domain:` subject, such as NIP-05 and domain trust (`0`).

## Subject design

- Build the subject with `canonicalDomainSubject`, giving it the bare host the
  funder runs its programmes from, such as `funder.example`, in its `xn--` form
  where the host is in another script. Agree the host before anyone scores.
- One domain can run several programmes, each with its own criteria and terms.
  A `domain:` subject names a host, so a score of the domain covers every
  programme run from it: say beside the score which programmes the members
  applied to. Score a programme on its own only where it runs on a host of its
  own, such as `fellowship.funder.example`, as a subject of its own. The
  funder decides and pays under all of its programmes, so the domain is the
  subject it answers for.
- A funder can run programmes under several domains. Score each domain as a
  subject of its own, and say which the circle covers.
- A domain can change hands. Before acting on a score, check over HTTPS that
  the domain is still the funder's.
- Score the funder, not a person. An investor who invests alone is a person:
  treat a score of a funder run by one person as a score of that person, under
  the opinion and appeal rules below.
- The ring is formed for a whole association of applicants, such as a
  founders' network or a researchers' association, not for one funder's
  applicants, and it scores every funder its members apply to. A curator the
  association trusts checks each member's membership and admits a fresh random
  key used in this ring only. Each member scores only the funders they applied
  to: the verifier cannot check that rule.
- The subject is a domain, so the verifier cannot tell when a ring key belongs
  to the funder's staff or assessors, and it sets no signature aside. Keep them
  out of the ring that scores the funder. Where the curator cannot be sure,
  raise `minDistinctSigners` by one for each ring key that may be theirs.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Name the publisher in the deployment policy's
  `acceptedPublishers`.

## What the funder can tell

The funder knows who applied to it, whom it turned down, and how it dealt with
each of them, and it can turn a member's next application down. It follows
that:

- Membership of the association's ring shows that a member belongs to the
  association, and so may seek funding, but not where they applied. A ring
  formed for one funder's applicants would show that each of its members
  applied there, which is why the ring here is the whole association's.
- A score from the few members who applied to a funder points at those few.
- Coarse steps hide a value only from those who do not know the facts behind
  it. The funder can match a 0 to the applicant it turned down on a criterion
  it never published.
- A score from every member of the ring shows that each took part, and a
  collector that sees who sends each score knows who gave it.
- A ring key is a receipt: it shows whether its holder scored and what they
  gave, so a funder that can press applicants to show their keys can find who
  scored. Nobody can check that a key was destroyed, and a key derived from
  one the member keeps can be derived again.

So collect a member's score only once the funder has decided the member's
application, publish a funder's score only once well more members have
applied to it than the threshold, collect scores over a channel that does not
show the sender, and treat every value as visible to the funder. The collector
sees how many scores it holds, not how many members applied, and asking each
member would tell whoever asks where each one applied. So a member holds back
a score where they believe few others in the association applied to the
funder, and the collector publishes only once it holds well more scores than
the threshold. Have each member score with a fresh random key for the round,
not one derived from a key they keep, and destroy it once the scores are
collected. That protects those who scored only while those who did not score
destroy theirs too: a member who keeps a key can clear themselves, which
narrows down the rest.

## What to publish

- A kind 30385 assertion created with `aggregateIdentifierContributions`, with
  the funder's domain in `d` and `40008` in `k`.
- A `rank` in the coarse steps above, stated before anyone scores. It scores
  how the funder ran its process against what it publishes, not whether it
  should have funded the member. Collectors refuse any rank but 0, 50, or 100,
  and a contribution that carries any other metric. Every value is public and
  the profile's bound checks only the range, so a rank between the steps, such
  as 37, or a second metric can single out its author, and shows a funder that
  told an applicant which value to give whether they gave it. With an even
  number of scores the median can fall between two steps: 100, 100, 50, and 0
  publish 75.
- The score is the association's opinion, not a finding about any decision the
  funder made or about anyone who works for it. Hand it to the association's
  own process, and publish it on public relays only where that process decides
  to.
- Publish under a key used for this profile only. `k` is not part of an
  event's relay address, which is its kind, its publisher, and its `d` tag, so
  one publisher's scores of the same domain under two profiles would replace
  one another.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a score should stand. A NIP-40 `expiration` bounds a score's life
  only while the publisher is named in `acceptedPublishers`, as the circle does
  not sign the tag.
- No names, amounts, application details, or account of what happened, in the
  subject, the content, or the tags.

## Implementation recipe

1. The association forms one ring for the round: a curator it trusts checks
   each member's membership and admits a fresh random key used in this ring
   only, leaving out the staff and assessors of the funders it scores.
2. Once a funder has decided their application, a member contributes one
   coarse score for it with `contributeIdentifierAssertion` under the
   profile's `k`, over a channel that does not show the sender. The collector
   refuses any rank but 0, 50, or 100.
3. Once it holds well more scores than the threshold, the publisher aggregates
   with proof v2 and
   `contributionBounds: { rank: FUNDER_GRANT_PROGRAMME_REVIEW_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, and hands the assertion to the association's process.
4. That process decides whether to publish, and gives the funder a route to
   answer.
5. An applicant's app verifies the assertion under a deployment policy for
   that domain, and shows the score beside the funder's answer and the
   programmes it covers.

## Worked example

The funder in this example is a made-up domain, which is why the example can
go to a public relay. A real score stays with the association's process until
it decides to publish.

<!-- use-case-example: funder-grant-programme-review -->

## Deployment policy

A verifier names the association's circle, the publisher, the domain, how long
a score stands, and the bound on the published rank. A deployment that wants
more applicants behind a score raises the threshold, as here, and keeps the
number who applied to the funder well above it:

```ts
const policy = createDeploymentPolicy(FUNDER_GRANT_PROGRAMME_REVIEW_PROFILE, {
  acceptedCircleIds: [associationCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: canonicalDomainSubject('funder.example'),
  maxAgeSeconds: 180 * 24 * 60 * 60,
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
- Kind 30385, with `d` equal to the funder's domain subject and `k` equal to
  `40008`.
- The circle is the association's ring for the round, and the assertion came
  from the publisher named in `acceptedPublishers`.
- The signers meet the deployment's threshold. The verifier sets nothing aside
  for a domain subject.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks a rank. Aggregate with the same bound, which
  refuses such a contribution, naming its index, before anything is published.
  The bound checks only the range, not the steps. A bare `verifyProof` checks
  it only when passed the same `contributionBounds`.

## What this proves

- Distinct members of the association's ring scored the same funder domain.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds each contribution to kind 30385, the domain, and the `40008`
  namespace.

## What not to claim

- Do not claim the funder decided any application wrongly or broke its terms.
  The score is whether the members who scored found that it handled their
  applications as it publishes.
- Do not claim anything about a person who works for the funder or assesses
  for it.
- Do not claim the score is about one programme where the domain runs several.
- Do not claim the members who scored applied to the funder. That rests on the
  association's rule that members score only funders they applied to.
- Do not claim the funder cannot tell who scored. It knows who applied and how
  it dealt with each of them, so a score from a few points at those few, and
  it can match a low value to an applicant it refused.
- Do not claim the proof hides who took part when every member of the ring
  scores, or from a collector that sees who sends each score.

## Opinion, evidence, and appeal

A score names an organisation, can read as an accusation against whoever runs
it, and is personal data where that is an identifiable person, such as a sole
trader. A low score from applicants the funder turned down can read as a
complaint about its decisions, which is why the metric scores the process
against what the funder publishes. Keep the evidence behind a score, and any
appeal, in the association's own process, give the funder a route to answer a
score there, and publish on public relays only where that process decides to.
Nobody can open a signature to find who gave a score, so an appeal is about the
funder's process, not about who scored.

## Failure handling

- Reject assertions about another domain, under another `k`, from another
  circle or an unknown one, below the threshold, from an unnamed publisher, or
  stale.
- Treat a low score as a reason to ask the funder how it runs its process, not
  as a finding.
- A funder can run a programme from a new domain. Treat an unscored domain as
  unscored, not as a good funder.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score names an organisation, can read as an accusation against whoever runs it, and is personal data where that is an identifiable person, such as a sole trader. | Present it as the circle's opinion, keep evidence and appeal in a governed process, publish on public relays only where that process decides to, and give the funder a route to respond. |
| The funder knows who applied, whom it turned down, and how it dealt with each of them, and can turn a member's next application down. | Collect a member's score only once the funder has decided the member's application, publish only once well more members have applied than the threshold, and treat every value as visible to the funder. |
| A ring formed for one funder's applicants shows where each of them applied. | Form one ring for the whole association, and have each member score only the funders they applied to. |
| A ring key is a receipt: it shows whether its holder scored and what they gave. Nobody can check that a key was destroyed, and a key derived from one the member keeps can be derived again. | Have each member score with a fresh random key for each round and destroy it once the scores are collected, which protects those who scored only while those who did not destroy theirs too. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a key as retaliation. |
| One domain can run several programmes, and a score of the domain reads as a score of all of them. | Score a programme on its own only where it runs on a host of its own, and name the programmes the members applied to beside the score. |
| The subject is a domain, so the verifier sets no signature aside for the funder's staff or assessors in the ring. | Keep them out of the ring that scores the funder, and raise `minDistinctSigners` by one for each ring key that may be theirs. |
| A domain can change hands, and a funder can run programmes under several. | Pass the bare host, in its `xn--` form where it is in another script, check over HTTPS that it is still the funder's, and score each domain as a subject of its own. |
| Every value is public, and the bound checks only the range, so a second metric or a rank between the steps can single out its author. | Refuse any metric but `rank` and any rank but 0, 50, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A score goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| A score from every member shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Who curates the association's ring, and what does membership of it show
  about a member?
- Do applicants the funder turned down score, as well as those it funded?
- How long after a decision may a member score, and how many scores must the
  collector hold before a funder's score is published?
- How long does a score stand, and who decides whether it is published?
