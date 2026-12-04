# Exchanges, custodians, and trading platforms

Use this when a traders' guild wants to say how an exchange, a custodian, or a
trading platform kept to what it told its members about their funds and
trades, without the proof showing which member gave which score, or which
members trade there. The platform knows its customers and how it dealt with
each of them, so most of this page is about what the proof cannot hide.

## Fit

- Status: supported today, for a platform that trades under a domain of its
  own.
- NIP-85 kind: 30385 identifier assertion, with `k = 40006`.
- Subject: the platform's domain, as `domain:<host>`.
- Canonical helper: `canonicalDomainSubject`.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Metric: `rank` in coarse steps, aggregated by median: 100 the platform kept
  to what it told the member about their funds and trades, such as deposits,
  withdrawals, and orders, 50 kept to it late or only after a complaint, 0 did
  not keep to it.
- Threshold: three distinct signers.

This is not [ecash mint reliability](./ecash-mint-reliability.md) or
[Lightning service providers and wallet back ends](./lightning-service-providers-wallet-backends.md),
which score one service endpoint by its URL or host. This page scores the
business that holds members' funds or runs their trades, by the domain it
trades under.

The `40006` namespace keeps these scores apart from other profiles' scores of
the same `domain:` subject, such as NIP-05 and domain trust (`0`), employers
(`40004`), and letting businesses (`40005`).

## Subject design

- Build the subject with `canonicalDomainSubject`, giving it the bare host the
  platform uses for its website and customer accounts, such as
  `exchange.example`, in its `xn--` form where the host is in another script.
  Agree the host before anyone scores.
- A platform often trades under several domains, such as one for each country
  it is licensed in, and each can be a separate business that holds funds
  under its own terms. Score each domain as a subject of its own, the one the
  members dealt with, and say which the guild covers.
- A domain can change hands. Before acting on a score, check over HTTPS that
  the domain is still the platform's.
- A small platform's domain can stand for one person, such as a sole trader.
  Treat a score of a platform run by one person as a score of that person,
  under the opinion and appeal rules below.
- The ring is formed for the whole guild, not for one platform's customers,
  and it scores every platform the guild's members deal with. A curator the
  guild trusts checks each member's membership and admits a fresh random key
  used in this ring only. Each member scores only the platforms they dealt
  with: the verifier cannot check that rule.
- The subject is a domain, so the verifier cannot tell when a ring key belongs
  to a platform's owners or staff, and it sets no signature aside. Keep the
  owners and staff of a platform out of the ring that scores it. Where the
  curator cannot be sure, raise `minDistinctSigners` by one for each ring key
  that may be theirs.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Name the publisher in the deployment policy's
  `acceptedPublishers`.

## What the platform can tell

The platform knows its customers and how it dealt with each of them: whose
withdrawal it delayed, whose account it froze, whose complaint it answered. It
follows that:

- Membership of the guild's ring shows that a member belongs to the guild, and
  so that they trade, but not where. A ring formed for one platform's
  customers would show that each of its members trades there, which is why
  the ring here is the whole guild's.
- A score from the few members who trade on a platform points at those few,
  and the platform knows which of its customers are in the guild wherever the
  guild's membership is known.
- Coarse steps hide a value only from those who do not know the facts behind
  it. The platform can match a 0 to the customer whose withdrawal it held
  back.
- A score from every member of the ring shows that each took part, and a
  collector that sees who sends each score knows who gave it.
- A ring key is a receipt: it shows whether its holder scored and what they
  gave, so a platform that can press members to show their keys can find who
  scored. Nobody can check that a key was destroyed, and a key derived from
  one the member keeps can be derived again.

So publish a platform's score only once well more members have dealt with it
than the threshold, collect scores over a channel that does not show the
sender, and treat every value as visible to the platform. The collector sees
how many scores it holds, not how many members dealt with the platform, and
asking each member would tell whoever asks where each one trades. So a member
holds back a score where they believe few others in the guild dealt with the
platform, and the collector publishes only once it holds well more scores than
the threshold. Have each member score with a fresh random key for the round,
not one derived from a key they keep, and destroy it once the scores are
collected. That protects those who scored only while those who did not score
destroy theirs too: a member who keeps a key can clear themselves, which
narrows down the rest.

## What to publish

- A kind 30385 assertion created with `aggregateIdentifierContributions`, with
  the platform's domain in `d` and `40006` in `k`.
- A `rank` in the coarse steps above, stated before anyone scores. Collectors
  refuse any rank but 0, 50, or 100, and a contribution that carries any other
  metric. Every value is public and the profile's bound checks only the range,
  so a rank between the steps, such as 37, or a second metric can single out
  its author, and shows a platform that told a member which value to give
  whether they gave it. With an even number of scores the median can fall
  between two steps: 100, 100, 50, and 0 publish 75.
- The score is the guild's opinion, not a finding that the platform is
  insolvent or broke a promise or the law. Hand it to the guild's own process,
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
- No balances, amounts, account details, names, or account of what happened,
  in the subject, the content, or the tags.

## Implementation recipe

1. The guild forms one ring for the round: a curator it trusts checks each
   member's membership and admits a fresh random key used in this ring only,
   leaving out the owners and staff of the platforms it scores.
2. A member contributes one coarse score for each platform they dealt with,
   with `contributeIdentifierAssertion` under the profile's `k`, over a channel
   that does not show the sender. The collector refuses any rank but 0, 50, or
   100.
3. Once it holds well more scores than the threshold, the publisher aggregates
   with proof v2 and
   `contributionBounds: { rank: EXCHANGE_CUSTODIAN_REVIEW_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, and hands the assertion to the guild's process.
4. That process decides whether to publish, and gives the platform a route to
   answer.
5. A trader's app verifies the assertion under a deployment policy for that
   domain, and shows the score beside the platform's answer.

## Worked example

The platform in this example is a made-up domain, which is why the example can
go to a public relay. A real score stays with the guild's process until it
decides to publish.

<!-- use-case-example: exchange-custodian-review -->

## Deployment policy

A verifier names the guild's circle, the publisher, the domain, how long a
score stands, and the bound on the published rank. A deployment that wants
more of the guild behind a score raises the threshold, as here, and keeps the
number of members who dealt with the platform well above it:

```ts
const policy = createDeploymentPolicy(EXCHANGE_CUSTODIAN_REVIEW_PROFILE, {
  acceptedCircleIds: [guildCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: canonicalDomainSubject('exchange.example'),
  maxAgeSeconds: 30 * 24 * 60 * 60,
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
- Kind 30385, with `d` equal to the platform's domain subject and `k` equal to
  `40006`.
- The circle is the guild's ring for the round, and the assertion came from
  the publisher named in `acceptedPublishers`.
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

- Distinct members of the guild's ring scored the same platform domain.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds each contribution to kind 30385, the domain, and the `40006`
  namespace.

## What not to claim

- Do not claim the platform is solvent, holds the funds it owes, or broke a
  promise or the law. The score is whether the members who scored found that
  it kept to what it told them.
- Do not claim anything about a person who runs or works for the platform.
- Do not claim the members who scored dealt with the platform. That rests on
  the guild's rule that members score only platforms they dealt with.
- Do not claim the platform cannot tell who scored. It knows its customers and
  how it dealt with each of them, so a score from a few points at those few,
  and it can match a low value to whoever it dealt with badly.
- Do not claim the proof hides who took part when every member of the ring
  scores, or from a collector that sees who sends each score.

## Opinion, evidence, and appeal

A score names an organisation, can read as an accusation against whoever runs
it, and is personal data where that is an identifiable person, such as a sole
trader. A low score of a platform that holds funds can also lead its customers
to withdraw at once. Keep the evidence behind a score, and any appeal, in the
guild's own process, give the platform a route to answer a score there, and
publish on public relays only where that process decides to. Nobody can open a
signature to find who gave a score, so an appeal is about the platform's
conduct, not about who scored.

## Failure handling

- Reject assertions about another domain, under another `k`, from another
  circle or an unknown one, below the threshold, from an unnamed publisher, or
  stale.
- Treat a low score as a reason to check how the platform holds funds and pays
  out, not as a finding.
- A platform can trade under a new domain. Treat an unscored domain as
  unscored, not as a good platform.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score names an organisation, can read as an accusation against whoever runs it, and is personal data where that is an identifiable person, such as a sole trader. | Present it as the circle's opinion, keep evidence and appeal in a governed process, publish on public relays only where that process decides to, and give the platform a route to respond. |
| The platform knows its customers, and how it dealt with each of them. | Publish only once well more members have dealt with it than the threshold, and treat every value as visible to it. |
| A ring formed for one platform's customers shows where each of them trades. | Form one ring for the whole guild, and have each member score only the platforms they dealt with. |
| A ring key is a receipt: it shows whether its holder scored and what they gave. Nobody can check that a key was destroyed, and a key derived from one the member keeps can be derived again. | Have each member score with a fresh random key for each round and destroy it once the scores are collected, which protects those who scored only while those who did not destroy theirs too. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a key as retaliation. |
| The subject is a domain, so the verifier sets no signature aside for a platform's owners or staff in the ring. | Keep them out of the ring that scores their platform, and raise `minDistinctSigners` by one for each ring key that may be theirs. |
| A domain can change hands, and a platform can trade under several. | Pass the bare host, in its `xn--` form where it is in another script, check over HTTPS that it is still the platform's, and score each domain as a subject of its own. |
| Every value is public, and the bound checks only the range, so a second metric or a rank between the steps can single out its author. | Refuse any metric but `rank` and any rank but 0, 50, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A score goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| A score from every member shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Who curates the guild's ring, and what does membership of the guild show
  about a member?
- Do former customers score, and for how long after they stop trading on a
  platform?
- How many scores must the collector hold before a platform's score is
  published?
- How long does a score stand, and who decides whether it is published?
