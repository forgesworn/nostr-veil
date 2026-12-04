# Peer bonus scores

Use this when the members of a team score how each of the others contributed
in a bonus round, without the proof showing which member gave which score, as
one input to whoever decides bonuses. Every teammate both scores and is scored,
so the teammate scored is always a member of the ring that scores them, and
teammates know how they worked with one another: most of this page is about
what the proof cannot hide.

## Fit

- Status: supported today.
- NIP-85 kind: 30382 user assertion.
- Subject: the round key the teammate enrolled in the ring, in `d` and `p`.
- Canonical helper: `canonicalPubkeySubject`.
- Helpers: `contributeAssertion`, `aggregateContributions`.
- Proof version: v2.
- Metric: `rank` in coarse steps, aggregated by median: 100 contributed well
  beyond their part in the round, 50 their part, 0 short of their part.
- Threshold: three distinct signers, counted once one is set aside, as the
  teammate is a ring member: a score needs four signers, and the ring at least
  six members.

This is not [community moderators and admins](./community-moderator-review.md),
where members score a moderator from a circle the moderator is kept out of, or
[user reputation and abuse reporting](./user-reputation-abuse-reporting.md),
where reviewers score any account's trust or abuse risk. Here every teammate
both scores and is scored, so the teammate is always in the ring that scores
them, and the profile verifier sets one signature aside for it.

## Subject design

- Each teammate enrols a fresh random key for the bonus round. The round's ring
  is those keys, and a teammate is scored by the key they enrolled: that key,
  as 64 lowercase hex characters from `canonicalPubkeySubject`, goes in both
  `d` and `p`.
- Name a teammate by their round key only: never by a name, a handle, or a key
  they use elsewhere, such as their own Nostr key. A key they use elsewhere
  would tie every score to everything else it signs, and could not be
  destroyed after the round.
- The proof does not tie a round key to a person. A curator the team trusts
  admits one round key for each teammate and keeps the list of which key is
  whose. Members need that list to score the right key, and whoever decides
  bonuses needs it to read the scores, so share it with them and no one else:
  if it leaks, it ties every score to a person.
- The teammate's key is in the ring, so the teammate may sign about
  themselves. The builders refuse a contribution about the signer's own key,
  but a modified client can still make one. Where the subject is a ring member
  the profile verifier sets one signature aside, as it may be the teammate's
  own: a score then needs four signers under the profile's threshold of three,
  and the ring needs at least six members, so that one member besides the
  teammate has not scored. Keep it well above that. A signature of the
  teammate's own would still count in the median: the set-aside keeps it out
  of the count only.
- The profile verifier reports whether the subject is a ring member, and does
  not require it: a score about a key outside the round's ring passes the
  profile with nothing set aside. Check that `proof.subjectInRing` is true.
- One ring scores every teammate in the round. A key image stops a member
  scoring one teammate twice in the round. It does not stop a member scoring
  every teammate, or giving every friend 100 and every rival 0: nothing limits
  how a member spreads scores across teammates, and members can agree to lift
  one another.
- Each round has a new ring of new keys, so a teammate is a new subject each
  round, and the key images of one round do not link to the next.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the circle member keys that no other circle uses, and name
  the publisher in the deployment policy's `acceptedPublishers`.

## What the team can tell

Teammates know how they worked with one another, and whoever leads the team
knows who is on it. It follows that:

- A score from the few who worked with a teammate points at those few, and a
  teammate who knows who was unhappy with its work can match a low value to
  them. Coarse steps hide a value only from those who do not know the facts
  behind it.
- Every score is public. The assertion carries each signed value as well as
  the median.
- A member never scores their own round key, so a batch of one member's scores
  narrows its sender to the keys it leaves out, and a batch that covers every
  key but one names them: a collector that receives a member's scores together
  can learn whose they are.
- A score from every member of the ring but the teammate shows that each of
  them took part, and a collector that sees who sends each score knows who
  gave it.
- A ring key is a receipt: it shows whether its holder scored and what they
  gave, so a lead or a teammate who can press members to show their keys can
  find who gave which score. Nobody can check that a key was destroyed, and a
  key derived from one the member keeps can be derived again.

So publish a teammate's score only once well more teammates have scored them
than the threshold, so that a few cannot set the median. Have members score
only the teammates they worked with in the round, collect each score on its
own, over a channel that does not show the sender or tie one score to the
next, and treat every value as visible to the teammate and to the lead. Have
each member destroy their round key once the scores are collected. That
protects those who scored only while those who did not score destroy theirs
too: a member who keeps a key can clear themselves, which narrows down the
rest.

## What to publish

- A kind 30382 assertion created with `aggregateContributions`, about the
  teammate's round key. The aggregator lists the contributions in
  key-image order.
- A `rank` in the coarse steps above, stated before anyone scores. Collectors
  refuse any rank but 0, 50, or 100, and a contribution that carries any other
  metric. Every value is public and the profile's bound checks only the range,
  so a rank between the steps, such as 37, or a second metric can single out
  its author, and shows whoever told a member which value to give whether they
  gave it. With an even number of scores the median can fall between two
  steps: 100, 100, 50, and 0 publish 75.
- Nothing until well more teammates have scored the teammate than the
  threshold.
- The score is the team's opinion of how the teammate contributed in the round,
  not a finding about their work, and it is personal data about the teammate.
  Hand it to the process that decides bonuses, which hears the teammate and
  reads the score beside the team's own record of the round, never on its own.
  Publish it on public relays only where that process decides to.
- Publish under a key used for this profile only. A NIP-85 assertion is
  addressed by its kind, its publisher, and its `d` tag, so one publisher's
  scores of the same key under two profiles would replace one another on
  relays.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a score should stand, such as until the round's bonuses are
  decided. A NIP-40 `expiration` bounds its life only while the publisher is
  named in `acceptedPublishers`, as the circle does not sign the tag.
- No names, no comments, and no account of the work in the assertion.

## Implementation recipe

1. The team agrees the steps and a curator it trusts. For each bonus round the
   curator admits a fresh random key from each teammate, keeps the list of
   which key is whose, and shares it with the team and with whoever decides
   bonuses.
2. A member scores each teammate they worked with in the round with
   `contributeAssertion`, sending each score on its own over a channel that
   does not show the sender. The builders refuse a score of the member's own
   key, and the collector refuses any rank but 0, 50, or 100.
3. Once well more teammates have scored a teammate than the threshold, the
   publisher aggregates with proof v2 and
   `contributionBounds: { rank: PEER_BONUS_SCORES_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, and hands the assertion to the bonus process.
4. The bonus process verifies the score through the profile under a deployment
   policy for that round key, hears the teammate, and decides.
5. Members destroy their round keys once the scores are collected, and the
   next round has a new ring.

## Worked example

The team's keys in this example are stand-ins, which is why the example can go
to a public relay. A real score stays with the bonus process until it decides
to publish.

<!-- use-case-example: peer-bonus-scores -->

## Deployment policy

A verifier names the round's circle, the publisher, the teammate's round key,
how long a score stands, and the one metric it accepts:

```ts
const policy = createDeploymentPolicy(PEER_BONUS_SCORES_PROFILE, {
  acceptedCircleIds: [roundCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: teammateRoundKey,
  maxAgeSeconds: 30 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
const accepted = decision.decision === 'accept'
  && decision.profileVerification.events.every(event => event.proof.subjectInRing)
```

The policy does not require the round key to be in the ring, so the check
beside it reads `subjectInRing` from the profile's verification: a score about
a key outside the ring passes the policy with nothing set aside. The policy
keeps the profile's threshold of three, which the verifier holds to the signers
left once one is set aside, so the worked example's four signers meet it and
three would not. A deployment that raises the threshold raises it
on that count: five needs six signers, and a ring of at least eight.
`rejectUnknownMetrics: true` refuses every metric that `metricPolicies` does not
name, so `rank` must be named there: set alone, it refuses the profile's own
metric too. The profile verifier refuses an assertion that holds a signed metric
the profile does not list, unless `metricPolicies` names it, whether or not the
switch is set. Each round uses fresh ring keys, so the next round's ring is a
new circle: name it in `acceptedCircleIds` when its scores are published.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30382, with `d` and `p` equal to the teammate's round key in hand.
- The circle is the one formed for the team's round, and the assertion came
  from the publisher named in `acceptedPublishers`.
- `proof.subjectInRing` is true. The profile verifier reports it and does not
  require it: a score about a key outside the round's ring passes the profile
  with nothing set aside, so the verifier must check it.
- Do not pass `rejectSubjectInRing` to a bare `verifyProof` for these scores.
  The teammate is in the ring by design, so it turns away every peer bonus
  score, the worked example's included (`Subject is a veil-ring member`).
  Verify through the profile, which sets one signature aside instead.
- `proof.independentSigners` meets the threshold. The profile verifier does
  this.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks a rank. Aggregate with the same bound, which refuses
  such a contribution, naming its index, before anything is published. The
  bound checks only the range, not the steps. A bare `verifyProof` checks it
  only when passed the same `contributionBounds`.

## What this proves

- Distinct members of the round's ring scored the same round key, with one
  signature set aside from the count where that key is a ring member, as it
  may be the teammate's own.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds each contribution to kind 30382 and the `p` subject hint.

## What not to claim

- Do not claim the teammate contributed well or badly. The score is the team's
  opinion.
- Do not claim the teammate did not score themselves. The set-aside keeps such
  a signature out of the count, not out of the median.
- Do not claim the scores were spread fairly across teammates. Nothing limits
  how a member spreads scores, and members can agree to lift one another.
- Do not claim the teammate cannot tell who scored. Teammates know how they
  worked with one another, so a score from a few points at those few, and a
  teammate can match a low value to whoever was unhappy with its work.
- Do not claim the proof hides who took part when every member of the ring but
  the teammate scores, or from a collector that sees who sends each score or
  receives a member's scores together.

## Personal data and appeal

A round key points at a teammate through the curator's list, so a score about
it is personal data about the teammate, and a low score can read as a
judgement of their work. Keep the evidence behind a score, and any appeal, in
the process that decides bonuses, give the teammate a route to answer a score
there, and publish on public relays only where that process decides to. Nobody
can open a signature to find who gave a score, the curator included, so an
appeal is about the work, not about who scored.

## Failure handling

- Reject assertions about another round key or a key outside the round's ring,
  from another round's circle or an unknown one, below the threshold once a
  set-aside signature is taken out, from an unnamed publisher, or stale.
- Treat a low score as a reason to talk with the teammate about the round, not
  as the outcome of that talk.
- Treat a teammate with too few scores to publish as unscored, not as scored
  low.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score names a teammate through the curator's list, can read as a judgement of their work, and is personal data. | Present it as the team's opinion, keep evidence and appeal in the bonus process, publish on public relays only where that process decides to, and give the teammate a route to respond. |
| The teammate is a ring member and may sign about themselves, which the builders refuse only in a client that has not been modified, and the profile passes a score about a key outside the ring with nothing set aside. | Check that `proof.subjectInRing` is true, and verify through the profile, which then sets one signature aside, so a score needs four signers and the ring at least six members. The set-aside keeps such a signature out of the count, not out of the median. |
| Nothing limits how a member spreads scores across teammates, and members can agree to lift one another. | Publish a score only once well more teammates have scored than the threshold, and decide bonuses on the team's own record as well as the score, never on the score alone. |
| The proof does not tie a round key to a person, and the list that does ties every score to a person if it leaks. | Have a curator the team trusts keep the list, share it only with the team and whoever decides bonuses, and name a teammate by their round key only. |
| A member never scores their own round key, so a batch of one member's scores narrows its sender to the keys it leaves out, and one covering every key but one names them. | Collect each score on its own, over a channel that does not show the sender or tie one score to the next, and keep no record of which scores arrived together. |
| Teammates know how they worked with one another. | Have members score only the teammates they worked with, publish only once well more have scored than the threshold, and treat every value as visible to the teammate and the lead. |
| A ring key is a receipt: it shows whether its holder scored and what they gave. Nobody can check that a key was destroyed, and a key derived from one the member keeps can be derived again. | Have each member score with a fresh random key for each round and destroy it once the scores are collected, which protects those who scored only while those who did not destroy theirs too. Name each round's circle in the deployment policy, and treat a demand to show a key as retaliation. |
| Every value is public, and the bound checks only the range, so a second metric or a rank between the steps can single out its author. | Refuse any metric but `rank` and any rank but 0, 50, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A score goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| A score from every member but the teammate shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Who curates the ring, and who holds the list of which key is whose?
- Which teammates does a member score: those they worked with, or every one?
- How much does a score weigh in a bonus decision, and who decides?
- How long does a score stand, and who decides whether it is published?
