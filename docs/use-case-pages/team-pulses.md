# Morale, safety-culture, and satisfaction pulses

Use this when a team answers the same few statements each month, such as that
morale in the team is good, that its members could raise a safety concern
without fear, or that they are satisfied with their work, and wants each
statement's median without the proof showing who gave which answer. A team is
small and its lead knows each member, so most of this page is about what the
proof cannot hide.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion, with `k = 1068`.
- Subject: one statement of the pulse for one month, as
  `pulse:<team id>:<statement id>:<YYYY-MM>`.
- Canonical helper: none. Build the subject as below, and copy it from the
  pulse's announcement.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Metric: `rank` as agreement with the statement, in coarse steps, aggregated
  by median: 100 agree, 50 neither agree nor disagree, 0 disagree. Each
  statement is phrased so that agreeing is the better answer.
- Threshold: three distinct signers. The ring needs at least four members, so
  that one has not answered, and well more than that in practice.

This is not [evaluator panels](./evaluator-panels.md), where judge models score
one output under a rubric. A pulse is a team's answers about itself, by an
identifier with the month, read as a trend from one month to the next. Nor is
it a [member survey](./member-surveys.md), which puts a set of questions to a
wider roster once.

The `k` value is `1068`, NIP-88's kind for a poll: a pulse puts the same
statements to a team each month. Here it is a nostr-veil profile namespace,
not a NIP-73 type: NIP-73 has no type for a team's question and month. No other
built-in profile uses `1068`, and proof v2 binds `k`.

## Subject design

- Build the subject from three parts: the team's id, the statement's id, and
  the month in UTC in which the pulse opens, as `YYYY-MM`. The team's id is a
  name for the team under a domain the organisation holds, such as
  `support.org.example`, in lower case. The statement's id is a short name the
  circle gives it, such as `speak-up`. Neither holds a colon.
- The circle publishes each pulse's exact subjects before it opens, and members
  copy them rather than work the month out from their own clocks: a member who
  answers near midnight at the turn of a month, in another time zone, would
  otherwise write another month and sign another subject.
- Each statement is a subject of its own. Answers signed together in one
  contribution are linked, and a set of answers is far more distinctive than
  one, so in a small team it can single out its author. Signed apart, each
  answer has a key image that does not link it to the member's other answers.
  Kind 30385 carries one score metric in any case.
- The month is in the subject, so each month's pulse is a new subject with key
  images of its own: an answer from May cannot count in June, and the key
  images of a member who answers two months running do not link the two.
- Keep a statement's wording, its id, and its steps the same from month to
  month, so that the medians compare, and give a reworded statement a new id.
- The identifier format accepts any string, so the verifier pins the expected
  subject for the team, statement, and month it asks about.
- The ring is formed for the team, without its lead, from a fresh random key
  each member enrols for the pulse, used in that ring only. Accept only the
  circle formed for that team and month.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the circle member keys that no other circle uses, and name
  the publisher in the deployment policy's `acceptedPublishers`.

## What the team's lead can tell

A team is small, and membership of its ring is no secret: whoever leads the
team knows who is on it, and often how each of them feels from working with
them. It follows that:

- The ring lists the keys of the members who enrolled for the pulse. With keys
  used in this ring only, it shows how many enrolled, not who, but the lead
  knows who could have.
- Every answer is public. The assertion carries each signed value as well as
  the median, so the lead sees, say, two answers of 100 and one of 0, not just
  a median of 100.
- Coarse steps hide a value only from those who do not know the facts behind
  it. A lead who knows a member is unhappy can match a 0 to them.
- A median over a few answers is close to the answers themselves, and each
  member who answered knows their own value and can take it out of the rest:
  in a ring of four, three members comparing their answers know the fourth's.
- An answer from every member of the ring shows that each took part, and a
  collector that sees who sends each answer knows who gave it.
- A ring key is a receipt: it shows whether its holder answered and what they
  gave, so a lead who can press members to show their keys can find who
  answered low. Nobody can check that a key was destroyed, and a key derived
  from one the member keeps can be derived again.

So the ring needs at least one member more than the number who answer, or
every member is known to have answered: four under the profile's threshold of
three, and one more than any threshold a deployment sets. That is a floor, not
a size to aim for. Run a pulse only for a team that gives well more answers
than the threshold, publish only once it has, and treat every value as visible
to the lead. Keep the lead out of the ring and out of the collector role, and
collect answers over a channel that does not show the sender. Have each member
answer with a fresh random key for each pulse, not one derived from a key they
keep, and destroy it once the answers are collected. That protects those who
answered only while those who did not answer destroy theirs too: a member who
keeps a key can clear themselves, which narrows down the rest.

## What to publish

- A kind 30385 assertion for each statement, created with
  `aggregateIdentifierContributions`, with the subject in `d` and `1068` in
  `k`. The aggregator lists the contributions in key-image order.
- A `rank` in the coarse steps above, stated before anyone answers. Collectors
  refuse any rank but 0, 50, or 100, and a contribution that carries any other
  metric. Every value is public and the profile's bound checks only the range,
  so a rank between the steps, such as 37, or a second metric can single out
  its author, and shows whoever told a member which value to give whether they
  gave it. With an even number of answers the median can fall between two
  steps: 100, 100, 50, and 0 publish 75.
- Nothing until well more members have answered than the threshold.
- The median is the answers of the members who chose to answer, not a measure
  of how the team feels. Act on what a low median points to, such as a safety
  concern, rather than on who might have given it. The subject names the team,
  so keep the assertion on the organisation's own relay or hand it to the team,
  and publish it more widely only where the team decides to.
- Publish under a key used for this profile only. `k` is not part of an
  event's relay address, which is its kind, its publisher, and its `d` tag.
- The profile allows 300 seconds after `created_at`, so a median goes stale
  five minutes after it is published. Set `maxAgeSeconds` in the deployment
  policy to how long a month's median should stand, such as until the next
  pulse. A NIP-40 `expiration` bounds its life only while the publisher is
  named in `acceptedPublishers`, as the circle does not sign the tag.
- No names, no comments, and no free text in the subject, the content, or the
  tags: a member's own words can show who wrote them.

## Implementation recipe

1. The team agrees its statements, their ids and steps, and a curator it
   trusts, other than its lead. Each month the curator admits a fresh random
   key from each member, leaving the lead out, and publishes the pulse's
   subjects before it opens.
2. A member answers each statement with `contributeIdentifierAssertion` under
   the profile's `k`, sending each answer on its own over a channel that does
   not show the sender. The collector refuses any rank but 0, 50, or 100.
3. Once well more members have answered a statement than the threshold, the
   publisher aggregates its answers with proof v2 and
   `contributionBounds: { rank: TEAM_PULSES_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof.
4. The team reads each median beside its number of answers and the ring's
   size, as a trend from month to month, and acts on what a low one points to.
5. Members destroy their keys once the answers are collected, and the next
   pulse has a new ring.

## Worked example

The team and the statement in this example are made up, which is why the
example can go to a public relay. A real pulse stays on the organisation's own
relay, or with the team.

<!-- use-case-example: team-pulses -->

## Deployment policy

A verifier names the month's circle, the publisher, the subject, how long a
median stands, and the one metric it accepts. A team that wants more answers
behind a median raises the threshold, as here, and keeps the ring well above
it:

```ts
const policy = createDeploymentPolicy(TEAM_PULSES_PROFILE, {
  acceptedCircleIds: [pulseCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: 'pulse:support.org.example:speak-up:2026-05',
  maxAgeSeconds: 31 * 24 * 60 * 60,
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
three answers, so it would fail this policy's threshold of five, and a ring for
five answers needs at least six members. Each pulse uses fresh ring keys, so
next month's ring is a new circle: name it in `acceptedCircleIds` when its
answers are published.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the team, statement, and month asked about, and
  `k` equal to `1068`.
- The circle is the one formed for that team and month, and the assertion came
  from the publisher named in `acceptedPublishers`.
- The signers meet the deployment's threshold. The verifier sets nothing aside
  for an identifier.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks a rank. Aggregate with the same bound, which refuses
  such a contribution, naming its index, before anything is published. The
  bound checks only the range, not the steps. A bare `verifyProof` checks it
  only when passed the same `contributionBounds`.

## What this proves

- Distinct members of the ring formed for the team answered the same statement
  for the same month.
- The published `rank` matches the median of the signed answers.
- Proof v2 binds each answer to kind 30385, the subject, and the `1068`
  namespace.

## What not to claim

- Do not claim the median is how the team feels. It is the answers of the
  members who chose to answer.
- Do not claim a trend among the same members. Key images do not link a
  member's answers across months, so the proof cannot show whether the same
  members answered each month.
- Do not claim the lead cannot tell who answered. The lead knows the team, so
  an answer from a few points at those few, and the lead can match a low value
  to a member it knows is unhappy.
- Do not claim the proof hides who took part when every member of the ring
  answers, or from a collector that sees who sends each answer.

## Failure handling

- Reject assertions about another team, statement, or month, under another
  `k`, from another circle or an unknown one, below the threshold, from an
  unnamed publisher, or stale.
- Treat a low median as a reason to act on what the statement asks about, not
  as a reason to look for who answered low.
- Treat a month with too few answers to publish as unknown, not as a good
  month.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A team is small, and its lead knows each member and often how each of them feels. | Form the ring without the lead, keep the lead out of the collector role, publish only once well more members have answered than the threshold, and treat every value as visible to the lead. |
| A ring key is a receipt: it shows whether its holder answered and what they gave. Nobody can check that a key was destroyed, and a key derived from one the member keeps can be derived again. | Have each member answer with a fresh random key for each pulse and destroy it once the answers are collected, which protects those who answered only while those who did not destroy theirs too. Form a new ring for the next pulse, name its circle in the deployment policy, and treat a demand to show a key as retaliation. |
| Answers signed together are linked, and a set of answers can single out its author. | Give each statement a subject of its own, and collect each answer apart from the member's others. |
| The identifier format accepts any string, and members who work the month out themselves can write different subjects. | Publish each pulse's exact subjects before it opens for members to copy, and pin the expected subject. |
| A low median reads as a concern only where agreeing is the better answer, and a reworded statement asks something else. | Phrase each statement so that agreeing is the better answer, keep its wording, id, and steps from month to month, and give a reworded statement a new id. |
| A low median can lead to a hunt for whoever answered low, and the subject names the team. | Act on what the median points to, keep the assertion on the organisation's own relay or with the team, and publish more widely only where the team decides to. |
| Every value is public, and the bound checks only the range, so a second metric or a rank between the steps can single out its author. | Refuse any metric but `rank` and any rank but 0, 50, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A median goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| An answer from every member shows who took part, and a collector can see who sent each answer. | Keep the ring well above the threshold, and collect answers over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Which statements does the pulse ask, and who words them?
- Who curates the ring, and does a member who joined this month answer?
- How many answers must a statement have before its median is published?
- How long does a month's median stand, and who sees it?
