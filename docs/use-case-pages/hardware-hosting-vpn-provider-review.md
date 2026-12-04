# Hardware, hosting, and VPN providers

Use this when a panel of security reviewers wants to score how a provider of
hosting, a VPN, or a hardware device meets a security checklist the panel
publishes, without the proof showing which reviewer gave which score. A
provider can lean on reviewers who criticise it, and it knows its customers,
so a reviewer who tested it as a customer is one it can list. Most of this
page is about what the proof cannot hide.

## Fit

- Status: supported today, for a provider that sells under a domain of its
  own.
- NIP-85 kind: 30385 identifier assertion, with `k = 40007`.
- Subject: the provider's domain, as `domain:<host>`.
- Canonical helper: `canonicalDomainSubject`.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Metric: `rank` in coarse steps, aggregated by median, against the checklist
  the panel publishes for the provider's class of product: 100 meets it, 50
  falls short in places, 0 does not meet it.
- Threshold: three distinct signers.

This is not [NIP-05, domain, and service-provider trust](./nip05-domain-service-provider-trust.md),
which scores a NIP-05 name, a domain, or a payment or upload endpoint for
identity and domain control, or [relay and service reputation](./relay-service-reputation.md),
which scores one relay or service endpoint. This page scores the provider as
an organisation, against a security checklist for the class of product it
sells.

The `40007` namespace keeps these scores apart from other profiles' scores of
the same `domain:` subject, such as NIP-05 and domain trust (`0`).

## Subject design

- Build the subject with `canonicalDomainSubject`, giving it the bare host the
  provider sells under, such as `provider.example`, in its `xn--` form where
  the host is in another script. Agree the host before anyone scores.
- A provider can sell under several brands, each with a domain of its own.
  Score each brand's domain as a subject of its own, the brand whose product
  the reviewers tested, as a score of one brand says nothing about another's
  product, and say which the panel covers.
- One domain can sell several classes of product, such as hosting and a VPN.
  The panel scores each class against its own checklist, from a ring of its
  own with keys used in that ring only, names the class and the checklist in
  that ring's circle manifest `purpose`, and publishes each class's scores
  under a publisher key of its own. One ring that scores a domain twice gives
  each member the same key image in both, which ties a member's two scores
  together; one publisher's score of a domain replaces its last one on relays;
  and the proof does not say which checklist was used.
- A domain can change hands. Before acting on a score, check over HTTPS that
  the domain is still the provider's.
- A firmware image or another single file is scored by its hash on
  [model, data set, and firmware review](./model-dataset-firmware-review.md).
  This page scores the provider that ships it.
- The ring is formed for the whole panel, not for one provider's customers,
  one ring for each class of product, and it scores every provider of that
  class the panel's reviewers test. A curator the panel trusts checks each
  reviewer and admits a fresh random key used in that ring only. Each reviewer
  scores only the providers they tested: the verifier cannot check that rule.
- The subject is a domain, so the verifier cannot tell when a ring key belongs
  to a provider's owners or staff, or to anyone it pays, and it sets no
  signature aside. Keep them out of the ring that scores the provider. Where
  the curator cannot be sure, raise `minDistinctSigners` by one for each ring
  key that may be theirs.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Name the publisher in the deployment policy's
  `acceptedPublishers`.

## What the provider can tell

The provider knows its customers, and a reviewer usually tests a product as a
customer: the provider can list who bought what, and which of them reported a
fault to it. It follows that:

- Membership of the panel's ring for a class of product shows that a member
  reviews that class for the panel, not which providers they use. A ring
  formed for one provider's customers would show that each of its members uses
  it, which for a VPN can matter on its own, so the ring here is the whole
  panel's.
- A score from the few reviewers who tested a provider points at those few.
- Coarse steps hide a value only from those who do not know the facts behind
  it. The provider can match a 0 to the reviewer who reported a fault it has
  not fixed.
- A score from every member of the ring shows that each took part, and a
  collector that sees who sends each score knows who gave it.
- A ring key is a receipt: it shows whether its holder scored and what they
  gave, so a provider that can press reviewers to show their keys can find who
  scored. Nobody can check that a key was destroyed, and a key derived from
  one the reviewer keeps can be derived again.

So publish a provider's score only once well more reviewers have tested it
than the threshold, collect scores over a channel that does not show the
sender, and treat every value as visible to the provider. The collector sees
how many scores it holds, not how many reviewers tested the provider, so a
reviewer holds back a score where they believe few others on the panel tested
it, and the collector publishes only once it holds well more scores than the
threshold. Have each reviewer score with a fresh random key for the round, not
one derived from a key they keep, and destroy it once the scores are
collected. That protects those who scored only while those who did not score
destroy theirs too: a reviewer who keeps a key can clear themselves, which
narrows down the rest.

## What to publish

- A kind 30385 assertion created with `aggregateIdentifierContributions`, with
  the provider's domain in `d` and `40007` in `k`.
- A `rank` in the coarse steps above, against a checklist published before
  anyone scores. Collectors refuse any rank but 0, 50, or 100, and a
  contribution that carries any other metric. Every value is public and the
  profile's bound checks only the range, so a rank between the steps, such as
  37, or a second metric can single out its author, and shows a provider that
  told a reviewer which value to give whether they gave it. With an even
  number of scores the median can fall between two steps: 100, 100, 50, and 0
  publish 75.
- The score is the panel's opinion against its checklist, not a finding that
  the product is insecure or that the provider broke its own terms. Hand it to
  the panel's own process, and publish it on public relays only where that
  process decides to.
- Publish under a key used for this profile and this class of product only,
  from that class's own ring. `k` is not part of an event's relay address,
  which is its kind, its publisher, and its `d` tag, so one publisher's scores
  of the same domain under two profiles, or for two classes, would replace one
  another.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a score should stand. A NIP-40 `expiration` bounds a score's life
  only while the publisher is named in `acceptedPublishers`, as the circle does
  not sign the tag.
- No findings, account details, names, or account of what happened, in the
  subject, the content, or the tags. A fault the provider has not fixed goes to
  it under the panel's disclosure process, not into a score.

## Implementation recipe

1. The panel publishes its checklist for each class of product, and forms one
   ring for each class for the round: a curator it trusts checks each
   reviewer and admits a fresh random key used in that ring only, leaving out
   the owners and staff of the providers it scores, and anyone they pay.
2. A reviewer contributes one coarse score for each provider they tested,
   with `contributeIdentifierAssertion` under the profile's `k`, over a channel
   that does not show the sender. The collector refuses any rank but 0, 50, or
   100.
3. Once it holds well more scores than the threshold, the publisher aggregates
   with proof v2 and
   `contributionBounds: { rank: HARDWARE_HOSTING_VPN_PROVIDER_REVIEW_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, and hands the assertion to the panel's process.
4. That process decides whether to publish, and gives the provider a route to
   answer.
5. An app verifies the assertion under a deployment policy that names the
   domain and the key that publishes the class it shows, and shows the score
   beside the checklist and the provider's answer.

## Worked example

The provider in this example is a made-up domain, scored against a VPN
checklist, which is why the example can go to a public relay. A real score
stays with the panel's process until it decides to publish.

<!-- use-case-example: hardware-hosting-vpn-provider-review -->

## Deployment policy

A verifier names the panel's ring for the class of product it shows and the key
that publishes that class, the domain, how long a score stands, and the bound
on the published rank. A deployment that wants more reviewers behind a score
raises the threshold, as here, and keeps the number who tested the provider
well above it:

```ts
const policy = createDeploymentPolicy(HARDWARE_HOSTING_VPN_PROVIDER_REVIEW_PROFILE, {
  acceptedCircleIds: [vpnCircleId],
  acceptedPublishers: [vpnPublisherPubkey],
  expectedSubject: canonicalDomainSubject('provider.example'),
  maxAgeSeconds: 90 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 5,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

`acceptedPublishers` names the key that publishes the panel's VPN scores, and
`acceptedCircleIds` its VPN ring: a deployment that shows its hosting scores of
the same domain names the hosting key and ring instead, and refuses the others.
The policy reads `k` from the profile, and `metricPolicies` bounds the
published `rank`. The profile verifier refuses an assertion that holds a signed
metric the profile does not list, unless `metricPolicies` names it, so a
deployment that adds a metric names it there. The worked example has three
signers, so it would fail this policy's threshold of five. Each round uses
fresh ring keys, so the next round's ring is a new circle: name it in
`acceptedCircleIds` when its scores are published.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the provider's domain subject and `k` equal to
  `40007`.
- The circle is the panel's ring for the class of product shown, in that
  round, and the assertion came from the key named in `acceptedPublishers` for
  that class.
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

- Distinct members of the panel's ring scored the same provider domain.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds each contribution to kind 30385, the domain, and the `40007`
  namespace.

## What not to claim

- Do not claim the provider is secure or insecure, keeps to its own terms, or
  keeps no more data than it says. The score is whether the reviewers who
  scored found that it met the panel's checklist.
- Do not claim the score covers a class of product the panel did not score
  under that publisher key, or a firmware image or other file.
- Do not claim the reviewers who scored tested the provider. That rests on the
  panel's rule that reviewers score only providers they tested.
- Do not claim the provider cannot tell who scored. It knows its customers,
  so a score from a few points at those few, and it can match a low value to
  whoever reported a fault to it.
- Do not claim the proof hides who took part when every member of the ring
  scores, or from a collector that sees who sends each score.

## Opinion, evidence, and appeal

A score names an organisation, can read as an accusation against whoever runs
it, and is personal data where that is an identifiable person, such as a sole
trader. Keep the evidence behind a score, and any appeal, in the panel's own
process, give the provider a route to answer a score there, and publish on
public relays only where that process decides to. Nobody can open a signature
to find who gave a score, so an appeal is about the provider and the checklist,
not about who scored.

## Failure handling

- Reject assertions about another domain, under another `k`, from another
  circle or an unknown one, below the threshold, from a publisher not named
  for the class of product shown, or stale.
- Treat a low score as a reason to check the provider against the checklist,
  not as a finding.
- A provider can sell under a new brand or a new domain. Treat an unscored
  domain as unscored, not as a good provider.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score names an organisation, can read as an accusation against whoever runs it, and is personal data where that is an identifiable person, such as a sole trader. | Present it as the circle's opinion, keep evidence and appeal in a governed process, publish on public relays only where that process decides to, and give the provider a route to respond. |
| The provider knows its customers, and a reviewer who tested it as a customer is one of them. | Publish only once well more reviewers have tested it than the threshold, and treat every value as visible to it. |
| A ring formed for one provider's customers shows that each of them uses it. | Form one ring for the whole panel, and have each reviewer score only the providers they tested. |
| A ring key is a receipt: it shows whether its holder scored and what they gave. Nobody can check that a key was destroyed, and a key derived from one the reviewer keeps can be derived again. | Have each reviewer score with a fresh random key for each round and destroy it once the scores are collected, which protects those who scored only while those who did not destroy theirs too. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a key as retaliation. |
| The proof does not say which checklist was used, one publisher's score of a domain replaces its last one, and one ring that scores a domain twice ties each member's two scores together. | Name the class and the checklist in the circle manifest's `purpose`, and score each class from a ring of its own, with keys used in that ring only, under a publisher key of its own, named in `acceptedPublishers`. |
| The subject is a domain, so the verifier sets no signature aside for a provider's owners or staff, or anyone it pays, in the ring. | Keep them out of the ring that scores the provider, and raise `minDistinctSigners` by one for each ring key that may be theirs. |
| A domain can change hands, and a provider can sell under several brands. | Pass the bare host, in its `xn--` form where it is in another script, check over HTTPS that it is still the provider's, and score each brand's domain as a subject of its own. |
| Every value is public, and the bound checks only the range, so a second metric or a rank between the steps can single out its author. | Refuse any metric but `rank` and any rank but 0, 50, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A score goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| A score from every member shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Who sits on the panel, and who curates its ring?
- What does the checklist for each class of product ask, and who can see it?
- How many scores must the collector hold before a provider's score is
  published?
- How long does a score stand, and who decides whether it is published?
