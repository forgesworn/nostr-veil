# Member surveys

Use this when the members of a roster, such as an association, a union branch,
or a society, respond to a survey, and the roster wants each question's median
and number of responses without the proof showing who gave which response. The
key image keeps one response per member to each question. Whoever keeps the
roster knows its members, so most of this page is about what the proof cannot
hide.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion, with `k = 40010`.
- Subject: one question of one survey, as
  `survey:<roster id>:<survey id>:<question id>`.
- Canonical helper: none. Build the subject as below, and copy it from the
  survey's announcement.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Metric: `rank` as the member's response on the five-step scale the circle
  publishes with the question, such as from strongly agree to strongly
  disagree, aggregated by median: 100, 75, 50, 25, or 0.
- Threshold: three distinct signers. The ring needs at least four members, so
  that one has not responded, and well more than that in practice, but few
  enough that one question's responses fit in one event: see below.

This is not [anonymous group decisions](./anonymous-group-decisions.md), which
sums ballots of 0 or 1 on a motion to decide it, or
[petitions and open letters](./petitions-open-letters.md), which counts only
those who sign. A survey decides nothing: every response counts whatever its
value, and each question's median and number of responses are published. Nor
is it a [team pulse](./team-pulses.md), which puts the same statements to a
team each month and is read as a trend.

The `k` value is `40010`, a nostr-veil profile namespace. NIP-73 has no type
for a question of a survey. NIP-88's poll kind is the namespace of the team
pulse profile, whose subjects overlap these, and its poll response kind names a
response rather than a question, so the profile takes the next number in
nostr-veil's block from 40000. No other built-in profile uses `40010`, and
proof v2 binds `k`.

## Subject design

- Build the subject from three parts: the roster's id, the survey's id, and the
  question's id. The roster's id is a name under a domain the roster holds,
  such as `branch.union.example`, in lower case. The survey's id and the
  question's id are short names the circle gives them, such as
  `2026-conditions` and `workload`. None holds a colon. Give each survey an id
  of its own.
- The circle publishes the survey's exact subjects, with each question and its
  scale, before it opens, and members copy them.
- Each question is a subject of its own. Responses signed together in one
  contribution are linked, and a set of responses is far more distinctive than
  one, so in a small roster it can single out its author. Signed apart, each
  response has a key image that does not link it to the member's other
  responses. Kind 30385 carries one score metric in any case. The cost is that
  the survey cannot relate one member's responses to each other, so it cannot
  break one question's responses down by another's.
- One response per member to each question: the key image is the same for
  every response a member signs to one question, so a second response shows
  the collector that it came from the member who sent the first, though not
  who that is. A contribution signs no time, so a response sent again can
  arrive after a later one: keep the first response for each key image and
  refuse any later one, as aggregation refuses two contributions with one key
  image in any case. A member cannot change a response once the collector holds
  it, and whoever holds a member's ring key can respond first in their place.
- The key image does not keep one response per member across the survey: a
  member can respond to some questions and not others.
- The identifier format accepts any string, so the verifier pins the expected
  subject for the roster, survey, and question it asks about.
- The ring is formed for the roster for the survey, from a fresh random key
  each member enrols for it, used in that ring only. Accept only the circle
  formed for that roster and survey.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the circle member keys that no other circle uses, and name
  the publisher in the deployment policy's `acceptedPublishers`.

## What whoever keeps the roster can tell

Membership of a roster's ring is no secret: whoever keeps the roster knows its
members, and often how each of them sees a question. It follows that:

- The ring lists the keys of the members who enrolled for the survey. With keys
  used in this ring only, it shows how many enrolled, not who, but whoever
  keeps the roster knows who could have.
- Each question's number of responses is public, and a question few members
  responded to points at those few.
- Every response is public. The assertion carries each signed value as well as
  the median, and coarse steps hide a value only from those who do not know
  the facts behind it: a member known to hold a view can be matched to the
  value that fits it.
- A response from every member of the ring shows that each took part, and a
  collector that sees who sends each response knows who gave it. A collector
  that receives a member's responses to several questions together can link
  them.
- A ring key is a receipt: it shows whether its holder responded and what they
  gave, so anyone who can press members to show their keys can find who gave
  which response. Nobody can check that a key was destroyed, and a key derived
  from one the member keeps can be derived again.

So the ring needs at least one member more than the number who respond to a
question, or every member is known to have responded to it: four under the
profile's threshold of three, and one more than any threshold a deployment
sets. Publish a question's median only once well more members have responded
to it than the threshold, collect each response on its own over a channel that
does not show the sender, and treat every value as visible to whoever keeps
the roster. Have each member respond with a fresh random key for each survey,
not one derived from a key they keep, and destroy it once the responses are
collected. That protects those who responded only while those who did not
respond destroy theirs too: a member who keeps a key can clear themselves,
which narrows down the rest.

## Size

Each signature carries one ring-signature response for every ring member, so the
event grows with the ring's size times the number of members who respond, and
relays cap event size: a stock strfry relay turns away an event over 64 KiB.
With this page's example subject, one question's responses from a ring of 25 who
all responded came to 62,170 bytes as a signed event, within that cap, and from
a ring of 26 to 66,429 bytes, over it. Size the roster to the event limit of the
relays in use, and do not promise a count that one event cannot carry.

## What to publish

- A kind 30385 assertion for each question, created with
  `aggregateIdentifierContributions`, with the subject in `d` and `40010` in
  `k`, shown with its number of responses out of the ring's size. The
  aggregator lists the contributions in key-image order.
- A `rank` in the five steps above, stated with the question before anyone
  responds. Collectors refuse any rank but 0, 25, 50, 75, or 100, and a
  contribution that carries any other metric. Every value is public and the
  profile's bound checks only the range, so a rank between the steps, such as
  37, or a second metric can single out its author, and shows whoever told a
  member which value to give whether they gave it. With an even number of
  responses the median can fall between two steps: 75 and 50 publish 63.
- Nothing for a question until well more members have responded to it than
  the threshold.
- The median is the responses of the members who chose to respond, not what
  the roster thinks, and it decides nothing: a member who did not respond is
  not counted either way.
- Publish under a key used for this profile only. `k` is not part of an
  event's relay address, which is its kind, its publisher, and its `d` tag.
- The profile allows 300 seconds after `created_at`, so a median goes stale
  five minutes after it is published. Set `maxAgeSeconds` in the deployment
  policy to how long a survey's results should stand. A NIP-40 `expiration`
  bounds their life only while the publisher is named in `acceptedPublishers`,
  as the circle does not sign the tag.
- No names, comments, or free text in the subject, the content, or the tags: a
  member's own words can show who wrote them.

## Implementation recipe

1. The circle publishes the survey, with each question, its scale, and its
   subject, before it opens. A curator the roster trusts admits a fresh random
   key from each member for the survey.
2. A member responds to each question with `contributeIdentifierAssertion`
   under the profile's `k`, sending each response on its own over a channel
   that does not show the sender. The collector refuses any rank but 0, 25, 50,
   75, or 100, keeps the first response for each key image, and refuses any
   later one.
3. Once the survey closes, the publisher aggregates each question that has
   well more responses than the threshold, with proof v2 and
   `contributionBounds: { rank: MEMBER_SURVEYS_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof.
4. The roster reads each median beside its number of responses out of the
   ring's size.
5. Members destroy their keys once the responses are collected, and the next
   survey has a new ring.

## Worked example

The roster, the survey, and the question in this example are made up, which is
why the example can go to a public relay.

<!-- use-case-example: member-surveys -->

## Deployment policy

A verifier names the survey's circle, the publisher, the subject, how long a
median stands, and the one metric it accepts. A roster that wants more
responses behind a median raises the threshold, as here, and keeps the ring
well above it:

```ts
const policy = createDeploymentPolicy(MEMBER_SURVEYS_PROFILE, {
  acceptedCircleIds: [surveyCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: 'survey:branch.union.example:2026-conditions:workload',
  maxAgeSeconds: 180 * 24 * 60 * 60,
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
three responses, so it would fail this policy's threshold of five. Each survey
uses fresh ring keys, so the next survey's ring is a new circle: name it in
`acceptedCircleIds` when its results are published.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the roster, survey, and question asked about,
  and `k` equal to `40010`.
- The circle is the one formed for that roster and survey, and the assertion
  came from the publisher named in `acceptedPublishers`.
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

- Distinct members of the survey's ring responded to the same question, each
  once.
- The published `rank` matches the median of the signed responses.
- Proof v2 binds each response to kind 30385, the subject, and the `40010`
  namespace.

## What not to claim

- Do not claim the median is what the roster thinks. It is the responses of
  the members who chose to respond.
- Do not claim one response per member across the survey. The key image keeps
  one per member to each question.
- Do not claim the survey can break its responses down by another answer, or
  by any group within the roster.
- Do not claim whoever keeps the roster cannot tell who responded. It knows the
  members, so a response from a few points at those few, and a value that fits
  a known view points at whoever holds it.
- Do not claim the proof hides who took part when every member of the ring
  responds, or from a collector that sees who sends each response.

## Failure handling

- Reject assertions about another roster, survey, or question, under another
  `k`, from another circle or an unknown one, below the threshold, from an
  unnamed publisher, or stale.
- Treat a question with too few responses to publish as unanswered, not as
  agreed.
- Treat a median as the roster's response to one question, not as a decision
  or a vote.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| Responses signed together are linked, and a set of responses can single out its author. | Give each question a subject of its own, and collect each response apart from the member's others. |
| A member can send a second response to a question, which its key image ties to the first, and a contribution signs no time, so a response sent again can arrive after a later one. | Keep the first response for each key image, refuse any later one, and tell members that a response cannot be changed once sent. |
| Each question's number of responses is public, and whoever keeps the roster knows its members. | Show each question's responses out of the ring's size, publish only once well more members have responded than the threshold, and treat every value as visible to whoever keeps the roster. |
| The event grows with the roster's size times the responses, and relays cap event size. | Size the roster to the event limit of the relays in use, and do not promise a count that one event cannot carry. |
| A ring key is a receipt: it shows whether its holder responded and what they gave. Nobody can check that a key was destroyed, and a key derived from one the member keeps can be derived again. | Have each member respond with a fresh random key for each survey and destroy it once the responses are collected, which protects those who responded only while those who did not destroy theirs too. Name each survey's circle in the deployment policy, and treat a demand to show a key as retaliation. |
| The identifier format accepts any string. | Publish the survey's exact subjects before it opens for members to copy, and pin the expected subject. |
| Every value is public, and the bound checks only the range, so a second metric or a rank between the steps can single out its author. | Refuse any metric but `rank` and any rank but 0, 25, 50, 75, or 100 when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless `metricPolicies` names it. |
| A median goes stale five minutes after its `created_at`, and an expiration holds only while the publisher is pinned. | Raise `maxAgeSeconds`, and name the publisher in `acceptedPublishers`. |
| A response from every member shows who took part, and a collector can see who sent each response. | Keep the ring well above the threshold, and collect responses over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Who sits on the roster, and who curates the ring for each survey?
- Which questions does a survey ask, and on what scales?
- How many responses must a question have before its median is published?
- How long do a survey's results stand, and who sees them?
