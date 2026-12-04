# Letting agents, landlord businesses, and contractors

Use this when tenants want to score a business that lets or repairs their
homes, such as a letting agent, a landlord that lets as a business, or a
contractor that does repairs for them, without the proof showing which tenant
gave which score. The business knows its tenants, and can refuse a repair, keep
a deposit, or end a tenancy, so most of this page is about what the proof
cannot hide.

## Fit

- Status: supported today, for a business that trades under a domain of its
  own.
- NIP-85 kind: 30385 identifier assertion, with `k = 40005`.
- Subject: the business's domain, as `domain:<host>`.
- Canonical helper: `canonicalDomainSubject`.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Metric: `rank` in coarse steps, aggregated by median: how the business kept
  to what the tenancy or the job required of it, such as repairs, deposits,
  notice, and access. 100 kept to it, 50 kept to it late or only after a
  complaint, 0 did not keep to it.
- Threshold: three distinct signers.

This page scores businesses only. A private landlord is a person, and the only
things that name one, a name or the address of a property, would locate the
landlord and the tenants too. Do not score a private landlord, or a sole trader
without a domain of their own, with this profile.

The `40005` namespace keeps these scores apart from NIP-05 and domain trust
scores (`0`) and employer scores (`40004`) of the same `domain:` subject.

## Subject design

- Build the subject with `canonicalDomainSubject`, giving it the bare host the
  business uses for its website and email, such as `lettings.example`. The
  helper lower-cases the host, drops a trailing dot, and writes a host in
  another script in its `xn--` form, so `bücher.example` gives
  `domain:xn--bcher-kva.example`. It keeps a `www.` prefix. Given a URL
  written with `://`, it keeps only the host; given a bare host, it drops one
  trailing slash and refuses one that holds anything else, such as a path.
  Agree the host before anyone scores.
- Put no name and no property address in the subject, the content, or the
  tags. The tenancy behind a score stays with the curator.
- A business that trades under several domains is several subjects. A domain
  can change hands, so check over HTTPS that it is still the business's before
  acting on a score.
- Where the business is one person, such as a contractor who trades alone,
  treat a score of it as a score of that person, under the personal data rules
  below.
- The ring is formed for this business's tenants, or for those it did work for.
  A curator the tenants trust, such as a tenants' union, checks each member's
  tenancy or job and admits a fresh random key used in this ring only. Accept
  only the circle formed for this business, in a deployment policy for this
  domain.
- The subject is a domain, so the verifier cannot tell when a ring key belongs
  to the business's owners or staff, and it sets no signature aside. Keep them
  out of the ring. Where the curator cannot be sure, raise `minDistinctSigners`
  by one for each ring key that may be theirs. With one such key and the
  threshold raised to four, a ring of six leaves one member besides that key
  who has not scored: keep it well above that.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Name the publisher in the deployment policy's
  `acceptedPublishers`.

## What the business can tell

The business knows its tenants, and how it treated each of them: whose repair
it left, whose deposit it kept, whose tenancy it ended. It follows that:

- A ring formed for its tenants is a list of tenants who enrolled. With keys
  used in this ring only, it shows how many enrolled, not who, but the business
  knows who could have.
- A score from a few tenants points at those few, and a business with few
  tenants knows each of them.
- Coarse steps hide a value only from those who do not know the facts behind
  it. The business can match a 0 to the tenant whose repair it left.
- A score from every member of the ring shows that each took part, and a
  collector that sees who sends each score knows who gave it.
- A ring key is a receipt: it shows whether its holder scored and what they
  gave, so a business that can press members to show their keys can find who
  scored. Nobody can check that a key was destroyed, and a key derived from one
  the member keeps can be derived again.

So publish nothing until the ring is well above the threshold, collect scores
over a channel that does not show the sender, and treat every value as visible
to the business. Have each member score with a fresh random key for the round,
not one derived from a key they keep, and destroy it once the scores are
collected. That protects those who scored only while those who did not score
destroy theirs too: a member who keeps a key can clear themselves, which
narrows down the rest.

## What to publish

- A kind 30385 assertion created with `aggregateIdentifierContributions`, with
  the business's domain in `d` and `40005` in `k`.
- A `rank` in the coarse steps above, stated before anyone scores. Collectors
  refuse any rank but 0, 50, or 100, and a contribution that carries any other
  metric. Every value is public and the profile's bound checks only the range,
  so a rank between the steps, such as 37, or a second metric can single out
  its author, and shows a subject that told a member which value to give
  whether they gave it. With an even number of scores the median can fall
  between two steps: 100, 100, 50, and 0 publish 75.
- The score is the circle's opinion, not a finding that the business broke a
  tenancy, a contract, or the law. Hand it to the tenants' union's own process,
  and publish it on public relays only where that process decides to.
- Publish under a key used for this profile only. `k` is not part of an
  event's relay address, which is its kind, its publisher, and its `d` tag, so
  one publisher's scores of the same domain under two profiles would replace
  one another.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a score should stand. A NIP-40 `expiration` bounds a score's life
  only while the publisher is named in `acceptedPublishers`, as the circle does
  not sign the tag.

## Implementation recipe

1. A tenants' union forms a ring for the business: it checks each member's
   tenancy or job, and admits a fresh random key used in this ring only,
   leaving out the business's owners and staff.
2. A member contributes one coarse score with `contributeIdentifierAssertion`,
   under the profile's `k`, over a channel that does not show the sender. The
   collector refuses any rank but 0, 50, or 100.
3. Once the ring is well above the threshold, the publisher aggregates with
   proof v2 and
   `contributionBounds: { rank: LETTING_AGENT_CONTRACTOR_REVIEW_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, and hands the assertion to the union's process.
4. That process decides whether to publish, and gives the business a route to
   answer.
5. A tenant's app verifies the assertion under a deployment policy for that
   domain, and shows the score beside the business's answer.

## Worked example

The business in this example is a made-up domain, which is why the example can
go to a public relay. A real score stays with the tenants' union's process
until it decides to publish.

<!-- use-case-example: letting-agent-contractor-review -->

## Deployment policy

A verifier names the business's circle, the publisher, the domain, how long a
score stands, and the one metric it accepts:

```ts
const policy = createDeploymentPolicy(LETTING_AGENT_CONTRACTOR_REVIEW_PROFILE, {
  acceptedCircleIds: [tenantCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: canonicalDomainSubject('lettings.example'),
  maxAgeSeconds: 90 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

`rejectUnknownMetrics: true` refuses every metric that `metricPolicies` does not
name, so `rank` must be named there: set alone, it refuses the profile's own
metric too. The profile verifier refuses an assertion that holds a signed metric
the profile does not list, unless `metricPolicies` names it, whether or not the
switch is set. The policy reads `k` from the profile. Each round uses fresh ring
keys, so the next round's ring is a new circle: name it in `acceptedCircleIds`
when its scores are published.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the business's domain subject and `k` equal to
  `40005`.
- The circle is the one formed for this business, and the assertion came from
  the publisher named in `acceptedPublishers`.
- The signers meet the threshold. The verifier sets nothing aside for a domain
  subject.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks a rank. Aggregate with the same bound, which refuses
  such a contribution, naming its index, before anything is published. The
  bound checks only the range, not the steps. A bare `verifyProof` checks it
  only when passed the same `contributionBounds`.

## What this proves

- Distinct members of the ring formed for the business scored the same
  business domain.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds each contribution to kind 30385, the domain, and the `40005`
  namespace.

## What not to claim

- Do not claim the business broke a tenancy, a contract, or the law. The score
  is the circle's opinion.
- Do not claim anything about a private landlord, a property, or any person.
- Do not claim the members who scored rent from the business. That rests on
  the curator who admitted their keys.
- Do not claim the business cannot tell who scored. It knows its tenants and
  how it treated each of them, so a score from a few points at those few, and
  it can match a low value to whoever it treated badly.
- Do not claim the proof hides who took part when every member of the ring
  scores, or from a collector that sees who sends each score.

## Personal data and appeal

A score names a business and can read as an accusation, and where the business
is one person, a score about it is personal data. Keep the evidence behind a
score, the tenancy included, and any appeal in the tenants' union's own
process, give the business a route to answer a score there, and publish on
public relays only where that process decides to. A score does not replace a
deposit protection scheme, a redress scheme, or a complaint to a regulator.

## Failure handling

- Reject assertions about another domain, under another `k`, from another
  business's circle or an unknown one, below the threshold, from an unnamed
  publisher, or stale.
- Treat a low score as a reason to check a tenancy or a quote more closely,
  not as a finding.
- A business can trade under a new domain. Treat an unscored domain as
  unscored, not as a good record.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score names a business, can read as an accusation, and can be personal data where the business is one person. | Present it as the circle's opinion, keep evidence and appeal in a governed process, publish on public relays only where that process decides to, and give the business a route to respond. |
| The business knows its tenants, and how it treated each of them. | Publish only once the ring is well above the threshold, and treat every value as visible to the business. |
| A ring key is a receipt: it shows whether its holder scored and what they gave. Nobody can check that a key was destroyed, and a key derived from one the member keeps can be derived again. | Have each member score with a fresh random key for each round and destroy it once the scores are collected, which protects those who scored only while those who did not destroy theirs too. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a key as retaliation. |
| A private landlord is a person, and a property address locates the landlord and the tenants. | Score only a business, by the domain it trades under, and put no name or property address in the subject or the assertion. |
| A ring formed for one business lists the tenants who enrolled. | Accept only the circle formed for this business, with keys used in that ring only. |
| The subject is a domain, so the verifier sets no signature aside for an owner or a member of staff in the ring. | Have a curator the tenants trust admit keys, keep owners and staff out, and raise `minDistinctSigners` by one for each ring key that may be theirs. |
| A domain can change hands, and the helper keeps `www.`. | Pass the bare host, check over HTTPS that it is still the business's, and score each domain as a subject of its own. |
| Every value is public, and the bound checks only the range, so a second metric or a rank between the steps can single out its author. | Refuse any metric but `rank` and any rank but 0, 50, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A score goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| A score from every member shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Which businesses does the union score: agents, landlord businesses,
  contractors, or all three?
- Do former tenants score, and for how long after a tenancy ends?
- How large must the ring be before anything is published?
- How long does a score stand, and who decides whether it is published?
