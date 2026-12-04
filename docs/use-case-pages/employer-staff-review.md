# Employers

Use this when the staff of an employer want to say whether they would
recommend working there, without the proof showing which of them gave which
score. The employer knows its staff and how it treated each of them, so most
of this page is about what the proof cannot hide.

## Fit

- Status: supported today, for an organisation that trades under a domain of
  its own.
- NIP-85 kind: 30385 identifier assertion, with `k = 40004`.
- Subject: the employer's domain, as `domain:<host>`.
- Canonical helper: `canonicalDomainSubject`.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Metric: `rank` in coarse steps, aggregated by median: 100 would recommend
  working there, 50 would with reservations, 0 would not.
- Threshold: three distinct signers.

This page scores the employer as an organisation. It does not score a manager
or any other person. A manager rarely acts under a key they publish for the
role, a ring of one manager's team is a ring of the few people the manager
knows best, and a score of one names a person to their own employer.

The `40004` namespace keeps these scores apart from NIP-05 and domain trust
scores of the same `domain:` subject, which use `0`.

## Subject design

- Build the subject with `canonicalDomainSubject`, giving it the bare host the
  employer uses for its website and staff email, such as `employer.example`.
  The helper lower-cases the host, drops a trailing dot, and writes a host in
  another script in its `xn--` form, so `bücher.example` gives
  `domain:xn--bcher-kva.example`. It keeps a `www.` prefix, so
  `www.employer.example` is another subject. Given a URL written with `://`,
  it keeps only the host; given a bare host, it drops one trailing slash and
  refuses one that holds anything else, such as a path. Agree the host before
  anyone scores.
- An employer that trades under several domains is several subjects. Score
  each as its own, and say which the circle covers.
- A domain can change hands. Before acting on a score, check over HTTPS that
  the domain is still the employer's.
- A small employer's domain can stand for one person, such as a sole trader.
  Treat a score of an employer run by one person as a score of that person,
  under the personal data rules below.
- The ring is formed for this employer's staff. A curator the staff trust, such
  as their union or staff association, and not the employer, checks each
  member's employment and admits a fresh random key used in this ring only.
  Accept only the circle formed for this employer, in a deployment policy for
  this domain.
- The subject is a domain, so the verifier cannot tell when a ring key belongs
  to the employer's owners, or to staff who decide pay, hiring, or discipline,
  and it sets no signature aside. Keep them out of the ring. Where the curator
  cannot be sure, raise `minDistinctSigners` by one for each ring key that may
  be theirs. With one such key and the threshold raised to four, a ring of six
  leaves one member besides that key who has not scored: keep it well above
  that.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Name the publisher in the deployment policy's
  `acceptedPublishers`.

## What the employer can tell

The employer knows who works for it, and how it treated each of them: whose
pay it held back, whom it disciplined, whom it promoted. It follows that:

- A ring formed for its staff is a list of its staff who enrolled. With keys
  used in this ring only, it shows how many enrolled, not who, but the
  employer knows who could have.
- A score from a few of its staff points at those few, and a ring of few staff
  is a ring of people the employer knows well.
- Coarse steps hide a value only from those who do not know the facts behind
  it. The employer can match a 0 to a member of staff it treated badly.
- A score from every member of the ring shows that each took part, and a
  collector that sees who sends each score knows who gave it.
- A ring key is a receipt: it shows whether its holder scored and what they
  gave, so an employer that can press members to show their keys can find who
  scored. Nobody can check that a key was destroyed, and a key derived from one
  the member keeps can be derived again.

So publish nothing until the ring is well above the threshold, collect scores
over a channel that does not show the sender, and treat every value as visible
to the employer. An employer with too few staff for that is not one to score.
Have each member score with a fresh random key for the round, not one derived
from a key they keep, and destroy it once the scores are collected. That
protects those who scored only while those who did not score destroy theirs
too: a member who keeps a key can clear themselves, which narrows down the
rest.

## What to publish

- A kind 30385 assertion created with `aggregateIdentifierContributions`, with
  the employer's domain in `d` and `40004` in `k`.
- A `rank` in the coarse steps above, stated before anyone scores. Collectors
  refuse any rank but 0, 50, or 100, and a contribution that carries any other
  metric. Every value is public and the profile's bound checks only the range,
  so a rank between the steps, such as 37, or a second metric can single out
  its author, and shows a subject that told a member which value to give
  whether they gave it. With an even number of scores the median can fall
  between two steps: 100, 100, 50, and 0 publish 75.
- The score is the circle's opinion, not a finding about how the employer
  treats anyone. Hand it to the union's or staff association's own process,
  and publish it on public relays only where that process decides to.
- Publish under a key used for this profile only. `k` is not part of an
  event's relay address, which is its kind, its publisher, and its `d` tag, so
  one publisher's employer score and domain trust score of the same domain
  would replace one another.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a score should stand. A NIP-40 `expiration` bounds a score's life
  only while the publisher is named in `acceptedPublishers`, as the circle does
  not sign the tag.
- No names, no roles, no teams, and no account of what happened, in the
  subject, the content, or the tags.

## Implementation recipe

1. The staff's union or association forms a ring for the employer: it checks
   each member's employment and admits a fresh random key used in this ring
   only, leaving out owners and staff who decide pay, hiring, or discipline.
2. A member contributes one coarse score with `contributeIdentifierAssertion`,
   under the profile's `k`, over a channel that does not show the sender. The
   collector refuses any rank but 0, 50, or 100.
3. Once the ring is well above the threshold, the publisher aggregates with
   proof v2 and
   `contributionBounds: { rank: EMPLOYER_STAFF_REVIEW_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, and hands the assertion to the union's process.
4. That process decides whether to publish, and gives the employer a route to
   answer.
5. A job seeker's app verifies the assertion under a deployment policy for that
   domain, and shows the score beside the employer's answer.

## Worked example

The employer in this example is a made-up domain, which is why the example can
go to a public relay. A real score stays with the union's or staff
association's process until it decides to publish.

<!-- use-case-example: employer-staff-review -->

## Deployment policy

A verifier names the employer's circle, the publisher, the domain, how long a
score stands, and the one metric it accepts. A deployment that wants more of
the staff behind a score raises the threshold, as here, and keeps the ring
well above it:

```ts
const policy = createDeploymentPolicy(EMPLOYER_STAFF_REVIEW_PROFILE, {
  acceptedCircleIds: [employerCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: canonicalDomainSubject('employer.example'),
  maxAgeSeconds: 90 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 5,
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

`rejectUnknownMetrics: true` refuses every metric that `metricPolicies` does not
name, so `rank` must be named there: set alone, it refuses the profile's own
metric too. The profile verifier refuses an assertion that holds a signed metric
the profile does not list, unless `metricPolicies` names it, whether or not the
switch is set. The policy reads `k` from the profile. The worked example has
three signers, so it would fail this policy's threshold of five. Each round uses
fresh ring keys, so the next round's ring is a new circle: name it in
`acceptedCircleIds` when its scores are published.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the employer's domain subject and `k` equal to
  `40004`.
- The circle is the one formed for this employer, and the assertion came from
  the publisher named in `acceptedPublishers`.
- The signers meet the deployment's threshold. The verifier sets nothing aside
  for a domain subject.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks a rank. Aggregate with the same bound, which refuses
  such a contribution, naming its index, before anything is published. The
  bound checks only the range, not the steps. A bare `verifyProof` checks it
  only when passed the same `contributionBounds`.

## What this proves

- Distinct members of the ring formed for the employer's staff scored the same
  employer domain.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds each contribution to kind 30385, the domain, and the `40004`
  namespace.

## What not to claim

- Do not claim the employer treats its staff well or badly. The score is
  whether the members who scored would recommend working there.
- Do not claim anything about a manager or any other person.
- Do not claim the members who scored work for the employer. That rests on
  the curator who admitted their keys.
- Do not claim the employer cannot tell who scored. It knows its staff and how
  it treated each of them, so a score from a few points at those few, and it
  can match a low value to whoever it treated badly.
- Do not claim the proof hides who took part when every member of the ring
  scores, or from a collector that sees who sends each score.

## Personal data and appeal

A score names an organisation, can read as an accusation against whoever runs
it, and is personal data where that is an identifiable person, such as a sole
trader. Keep the evidence behind a score, and any appeal, in the union's or
staff association's own process, give the employer a route to answer a score
there, and publish on public relays only where that process decides to. Nobody
can open a signature to find who gave a score, so an appeal is about the
employer's conduct, not about who scored.

## Failure handling

- Reject assertions about another domain, under another `k`, from another
  employer's circle or an unknown one, below the threshold, from an unnamed
  publisher, or stale.
- Treat a low score as a reason to ask the employer about it, not as a finding.
- An employer can trade under a new domain. Treat an unscored domain as
  unscored, not as a good employer.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score names an organisation, can read as an accusation against whoever runs it, and is personal data where that is an identifiable person, such as a sole trader. | Present it as the circle's opinion, keep evidence and appeal in a governed process, publish on public relays only where that process decides to, and give the employer a route to respond. |
| The employer knows its staff, and how it treated each of them. | Publish only once the ring is well above the threshold, and treat every value as visible to the employer. |
| A ring key is a receipt: it shows whether its holder scored and what they gave. Nobody can check that a key was destroyed, and a key derived from one the member keeps can be derived again. | Have each member score with a fresh random key for each round and destroy it once the scores are collected, which protects those who scored only while those who did not destroy theirs too. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a key as retaliation. |
| A ring formed for one employer lists the staff who enrolled. | Accept only the circle formed for this employer, with keys used in that ring only. |
| The subject is a domain, so the verifier sets no signature aside for an owner or a manager in the ring. | Have a curator the staff trust admit keys, keep owners and those who decide pay, hiring, or discipline out, and raise `minDistinctSigners` by one for each ring key that may be theirs. |
| A score of an employer can be read as a score of its managers. | Name no person in the subject, the scale, or the assertion. |
| A domain can change hands, and the helper keeps `www.`. | Pass the bare host, check over HTTPS that it is still the employer's, and score each domain as a subject of its own. |
| Every value is public, and the bound checks only the range, so a second metric or a rank between the steps can single out its author. | Refuse any metric but `rank` and any rank but 0, 50, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A score goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| A score from every member shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Who curates the ring, and how does it check employment without telling the
  employer who enrolled?
- Do former staff score, and for how long after they leave?
- How large must the ring be before anything is published?
- How long does a score stand, and who decides whether it is published?
