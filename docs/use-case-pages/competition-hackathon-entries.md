# Competition and hackathon entries

Use this when the judges of a contest, such as a hackathon, score each entry
under criteria the contest publishes, and the median is published without the
proof showing which judge gave which score, so that entrants and sponsors
cannot tell which judge to lobby or blame. Entrants often know the panel, and
a judge can know an entrant, so most of this page is about what the proof
cannot hide.

## Fit

- Status: supported today.
- NIP-85 kind: 30383 event assertion.
- Subject: the id of the event the organiser publishes for one entry when a
  round's judging opens, in both `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helpers: `contributeEventAssertion`, `aggregateEventContributions`.
- Proof version: v2.
- Metric: `rank` as a judge's score under the criteria, in coarse steps: 100
  outstanding, 75 strong, 50 sound, 25 weak, 0 does not meet the criteria. The
  profile bounds each score to a whole number from 0 to 100 and requires it,
  and checks the range, not the steps, so the collector refuses any other
  value. With an even number of scores the median can fall between two steps:
  100, 75, 75, and 50 publish 75, and 100, 100, 75, and 75 publish 88. Refuse a
  contribution that carries any other metric when collecting. The profile
  verifier refuses an assertion that holds one, as it refuses any signed
  metric the profile does not list unless the deployment policy names it in
  `metricPolicies`.
- Aggregate: the median, which the profile pins. A trimmed mean drops the
  highest and lowest scores before averaging. It uses `custom` and every
  verifier needs the same aggregation function as code. The median depends
  on the middle scores after sorting. One judge can change which scores are
  in the middle. For example, changing the 0 in 0, 50, 50, 100, 100 to 100
  moves the median from 50 to 100.
- Threshold: three distinct judges in the profile. The page's deployment
  raises it to five, as below.

This is not [evaluator panels](./evaluator-panels.md), where judge models run
by different operators score a model's output and the producer can estimate
each judge's score by running the models. Here people judge an entry, the
entrants often know the panel and may know a judge, a judge can have a
conflict with an entrant, and judging is held back until a round opens.

Where entries are judged without their authors' names, and an author may
want to claim one later, see
[anonymous entries, claimable later](./claimable-anonymous-entries.md).

## Subject design

- When a round's judging opens, the organiser publishes one event for each
  entry in the round. It names the entry's own event id, or the hash of its
  files, so that each entrant can check that the judges score what it
  submitted, and holds a value drawn at random. Judges check the organiser's
  signature and score that event's id, canonicalised with
  `canonicalEventSubject`, in both `d` and `e`. No NIP
  defines such an event, so its kind and tags are the organiser's own: publish
  them with the criteria.
- A contribution signs no time, and an entry's own event id is known from the
  moment it is posted, so a judge could otherwise sign a score before judging
  opens. The random value makes the opening event's id unpredictable to
  judges while the organiser keeps it private. The contest relies on the
  organiser to keep it private until judging opens.
- Each round is judged under a new event, so a later round is a new subject,
  and by a new ring of fresh keys, so its key images do not link to the last.
- The proof does not say which criteria the judges used. Publish the criteria
  before judging opens, and name them in the circle manifest's `purpose`.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the panel member keys that no other circle uses, and name
  the publisher in the deployment policy's `acceptedPublishers`.

## Who knows the panel, and what they learn

Contests usually publish their panel, entrants can often guess how each judge
sees their work, and a judge can know an entrant. It follows that:

- An entrant who knows the panel sees every judge's score of its entry, as the
  assertion carries each signed value, and how many judges scored it. Where
  few judges scored, an entrant who knows which judge favours its approach can
  match a value to that judge. Coarse steps hide a value only from those who
  do not know the facts behind it.
- The ring is public, so a score from every judge in the ring shows that each
  took part, and a collector that sees who sends each score knows who gave it.
- A judge scores many entries in a round, from the same ring. Their key images
  differ from entry to entry, but a collector that receives a judge's scores
  together can link them, and a set of scores is far more distinctive than
  one. The aggregator lists the contributions in key-image order.
- A ring key is a receipt: it shows whether its holder scored and what they
  gave, so an entrant or a sponsor who can press a judge to show their key can
  find their scores. Nobody can check that a key was destroyed, and a key
  derived from one the judge keeps can be derived again.

So publish an entry's score only once well more judges have scored it than the
profile's threshold of three, which the page's deployment does by raising the
threshold to five, and keep the panel larger than the number who score, so
that a published score does not show that every judge scored: at least six
judges under a threshold of five, and better seven or more. Treat every value
as visible to whoever knows the panel. Have each judge
score with a fresh random key for the round and destroy it once the scores
are collected. That protects those who scored only while those who did not
score destroy theirs too: a judge who keeps a key can clear themselves, which
narrows down the rest.

## Conflicts of interest

The ring hides which judge gave which score, a judge with a conflict included,
so the proof cannot show that a judge recused. Handle conflicts outside it:

- Each judge declares their conflicts with the entrants before judging opens,
  and scores no entry they declared a conflict with. The organiser records
  each recusal, and publishes the declared conflicts with the results.
- A judge who scores an entry despite a conflict is hidden among the ring.
  Where a recusal must be shown, form that entry's ring without the judge,
  from keys used in that ring only, so that the judge had no key to score it
  with, as far as the curator says whose each key is.
- Keep the judges' notes out of the assertion: a judge's wording can show who
  wrote it.

## Size

Each signature carries one ring-signature response for every ring member, so
the event grows with the ring's size times the scores, and relays cap event
size: a stock strfry relay turns away an event over 64 KiB. With this page's
subject and three-digit scores, 24 scores from a ring of 24 came to 61,552
bytes as a signed event, within that cap, and 25 from a ring of 25 to 65,817
bytes, over it. A ring of 30 can carry 21 scores, a ring of 50 14, and a ring
of 100 7. A panel is far smaller than that, so size limits only the largest
panels.

## What to publish

- A kind 30383 assertion for each entry and round from
  `aggregateEventContributions`, with the round's event id in `d` and `e`,
  `veil-agg` set to `median`, and `rank` equal to the median score. The
  aggregator lists the contributions in key-image order.
- Published only once well more judges have scored the entry than the
  threshold, under a key used for this profile only, named in the deployment
  policy's `acceptedPublishers`. `k` is not part of an event's relay address,
  which is its kind, its publisher, and its `d` tag.
- The criteria, the panel, and the declared conflicts, beside the results, and
  not which judge scored which entry.
- The profile allows 300 seconds after `created_at`, so a score goes stale
  five minutes after it is published. Set `maxAgeSeconds` in the deployment
  policy to how long a score should stand, such as until results and appeals
  are final. A NIP-40 `expiration` bounds its life only while the publisher is
  named in `acceptedPublishers`, as the circle does not sign the tag.
- A score is the panel's opinion of the entry, not a finding about whoever made
  it, and where the entrants are identifiable people it is personal data about
  them. Keep appeals in the contest's own process.
- No names, no comments, and no judges' notes in the assertion.

## Implementation recipe

1. The organiser publishes the criteria and the panel, takes each judge's
   declared conflicts, and admits a fresh random key from each judge for the
   round.
2. When the round's judging opens, the organiser publishes one event for each
   entry, naming the entry's own event or files and holding a value drawn at
   random.
3. Each judge fetches that event and the entry, checks their ids and
   signatures with `verifySignedEvent()`, and checks that the opening event's
   `pubkey` matches the organiser's published key and that the event names
   the entry they received. They use `contributeEventAssertion` to score entries where
   they have no conflict and send each score over a channel that protects
   the sender's identity. The collector refuses any
   rank but 0, 25, 50, 75, or 100.
4. Once well more judges than the threshold have scored an entry, the
   collector aggregates with proof v2 and
   `contributionBounds: { rank: COMPETITION_HACKATHON_ENTRIES_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, and publishes.
5. Readers verify under the deployment policy, and the contest ranks entries
   by their medians under its own rules. Judges destroy their round keys once
   the scores are collected.

## Worked example

The organiser, the entry, the round's event, and the judges' keys in this
example are stand-ins, which is why the example can go to a public relay. Five
of the round's seven judges score the entry.

<!-- use-case-example: competition-hackathon-entries -->

## Deployment policy

A verifier names the round's panel, the publisher, the round's event for the
entry, how long a score stands, the one metric it accepts, and a threshold of
five:

```ts
const policy = createDeploymentPolicy(COMPETITION_HACKATHON_ENTRIES_PROFILE, {
  acceptedCircleIds: [roundPanelCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: roundEventId,
  maxAgeSeconds: 30 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 5,
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

The worked example's five scores meet this policy, and four would not, failing
with `proof.threshold_not_met`. A score stands for 30 days here, until results
and appeals are final. `rejectUnknownMetrics: true` refuses every metric that
`metricPolicies` does not name, so `rank` must be named there: set alone, it
refuses the profile's own metric too. The profile verifier refuses an
assertion that holds a signed metric the profile does not list, unless
`metricPolicies` names it, whether or not the switch is set. Each round uses a
new ring of fresh keys, so name the next round's circle in
`acceptedCircleIds` when its scores are published.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30383, with `d` and `e` equal to the round's event for the entry the
  reader asks about.
- The ring is the panel enrolled for the round, accepted by the deployment,
  and the assertion came from the publisher named in `acceptedPublishers`.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks one. A bare `verifyProof` checks that only when
  passed the same `contributionBounds`.
- `distinctSigners` meets the deployment's threshold of five.

## What this proves

- At least the threshold of distinct judges of the round's panel scored the
  same round event for the entry, each counted once.
- The published `rank` is the median of the scores they signed.
- Proof v2 binds each score to kind 30383 and the `e` subject hint.

## What not to claim

- Do not claim the entry is good, or the result fair. The median is the
  opinion of the judges who scored it.
- Do not claim a judge with a conflict stayed out. The ring hides which judge
  gave which score, so the proof cannot show a recusal.
- Do not claim the judges scored after judging opened. That rests on the
  organiser keeping the round's event back.
- Do not claim entrants cannot tell which judge gave which score. An entrant
  who knows the panel and how each judge sees its work can match a value to a
  judge where few scored.
- Do not claim nobody can learn which judges took part. Scores from every key
  in the ring show that each did, and a collector that knows who sent each
  score knows who gave it.

## Failure handling

- Reject an assertion about another entry or another round's event, from a
  ring other than the round's panel or an unknown one, below the deployment's
  threshold, with an aggregate other than `median`, from a publisher not in
  `acceptedPublishers`, or stale.
- Treat an entry with too few scores to publish as not yet judged, not as
  scored low.
- Hear an appeal under the contest's own rules. Nobody can open a signature to
  find who gave a score, the organiser included, so an appeal is about the
  entry, not about which judge scored it.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| An entry's own event id is known from when it is posted, so a judge could sign a score before judging opens. | Have the organiser publish, when a round's judging opens, one event for each entry, naming the entry and holding a value drawn at random, and have judges score that event. |
| A score of another entry or another round's event passes the format check. | Pin the round's event for the entry as the expected subject, and judge each round under a new event and a new ring. |
| A panel is small and often published, so a median over a few scores can be matched to its authors. | Publish only once well more judges have scored than the threshold, and treat every value as visible to whoever knows the panel. |
| The ring hides which judge scored, a judge with a conflict included. | Take declared conflicts before judging, have a conflicted judge score nothing they declared, record each recusal, and where it must be shown, form that entry's ring without the judge. |
| Entrants and sponsors can lobby or retaliate against a judge they can tie to a score. | Publish the panel and the criteria, not who scored which entry, and keep judges' notes out of the assertion. |
| A collector that receives a judge's scores together can link them. | Collect each score apart from the judge's others, over a channel that does not show the sender. |
| A score can read as a judgement of whoever made the entry, and is personal data where that is an identifiable person. | Present it as the panel's opinion, keep appeals in the contest's process, and publish on public relays only where that process decides to. |
| A ring key is a receipt, and a derived key can be derived again. | Use a fresh random key for each round, destroy it once the scores are collected, and treat a demand to show one as retaliation. |
| Every value is public, and the bound checks only the range. | Refuse any metric but `rank` and any rank but 0, 25, 50, 75, or 100 when collecting. |
| A score goes stale five minutes after its `created_at`. | Raise `maxAgeSeconds` to how long a score should stand, and name the publisher in `acceptedPublishers`. |
| Scores from every judge show who took part, and a collector who sees each sender learns who gave each score. | Keep the panel well above the threshold, and collect over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the panel member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- What do the criteria ask, and how are the steps applied?
- How many judges, and how many must score an entry before it is published?
- How are conflicts declared, and is a recusal shown by forming an entry's ring
  without the judge?
- How are ties and appeals settled?
