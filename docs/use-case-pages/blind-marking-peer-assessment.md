# Blind marking and peer assessment

Use this when several markers mark each submission to an assessment, a staff
panel or members of a cohort marking one another's work, and the median is
handed on without the proof showing which marker gave which mark, so that a
student cannot press a marker, and no marker reads a colleague's mark before
giving their own. Students know their markers, and markers know one another,
so most of this page is about what the proof cannot hide.

## Fit

- Status: supported today.
- NIP-85 kind: 30383 event assertion.
- Subject: the id of the event the school publishes for one submission when a
  round of marking opens, under a candidate number with no name, in both `d`
  and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helpers: `contributeEventAssertion`, `aggregateEventContributions`.
- Proof version: v2.
- Metric: `rank` as the band the submission falls in under the marking scheme
  the course publishes, in coarse steps: 100 excellent, 75 good, 50
  satisfactory, 25 weak, 0 fail. The profile bounds each mark to a whole number
  from 0 to 100 and requires it, and checks the range, not the steps, so the
  collector refuses any other value. With an even number of marks the median
  can fall between two steps: 75, 75, 50, and 50 publish 63. Refuse a
  contribution that carries any other metric when collecting. The profile
  verifier refuses an assertion that holds one, as it refuses any signed
  metric the profile does not list unless the deployment policy names it in
  `metricPolicies`.
- Threshold: three distinct markers in the profile. The page's deployment, for
  a group of a cohort, raises it to five, as below.

This is not [evaluator panels](./evaluator-panels.md), where judge models score
a model's output: here people mark a student's work, a mark is personal data
about the student and decides part of their result, and students and markers
know one another.

## From double marking to three markers or more

Double marking has two markers. That is below the threshold of three that
every profile asks for, and of two marks each marker can read the other's, so
the proof could hide nothing between them. This page asks for at least three
markers for each submission instead, which costs:

- Marking time: half as much marking again as double marking, and more where
  more markers mark each submission. In peer assessment the cost spreads
  across the cohort, as each student marks a few submissions.
- Reconciling: two markers who disagree talk it through, while anonymous marks
  cannot. The median of three or more settles a split by itself, and a spread
  too wide to accept is marked again in a new round, not settled by asking who
  gave which mark.
- Explaining: the proof does not show who gave which mark, so a moderator or an
  examiner cannot ask a marker to explain their own mark unless they choose to
  say.
- Waiting: under a threshold equal to the number of markers, the median cannot
  be published until every one of them has marked.

## Subject design

- When a round of marking opens, the school publishes one event for each
  submission. It holds the candidate number, the SHA-256 of the submitted file,
  which markers check against what they read, and a value drawn at random.
  That value makes the opening event's id unpredictable while the school
  keeps the event private. Markers mark that event's id, canonicalised with
  `canonicalEventSubject`, in both `d` and `e`.
  No NIP defines such an event, so its kind and tags are the school's own:
  publish them with the marking scheme.
- Marking stays blind only while markers cannot tell whose submission it is.
  Put the candidate number in the event, never a name, keep the list of whose
  number is whose with the school, out of the markers' reach, and take names
  out of the files.
- A second round of marking has a new event, so it is a new subject, and a new
  ring of fresh keys, so its key images do not link to the first.
- A staff panel's ring is the markers for the assessment, wider than the
  markers of any one submission, so that a student who does not know who had
  their work cannot narrow a mark to those few.
- In peer assessment the markers are the cohort, so a student could mark their
  own submission, and the verifier cannot tell, as the subject is an event.
  Split the cohort into groups, form a ring of fresh keys for each group, and
  give each group only other groups' submissions to mark, so that no student
  is in the ring that marks their own work.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give each ring member keys that no other circle uses, and name
  the publisher in the deployment policy's `acceptedPublishers`.

## Who knows the markers, and what they learn

- A student who knows the markers sees every mark of their submission, as the
  assertion carries each signed value, and how many marked it. Where few
  marked, a student who knows how each marker marks can match a value to a
  marker. Coarse steps hide a value only from those who do not know the facts
  behind it.
- Whoever shares submissions out, such as a module leader, knows which markers
  had each submission, so a mark hides from them only among those markers.
- The ring is public, so marks from every member of the ring show that each
  took part, and a collector that sees who sends each mark knows who gave it.
- A marker marks several submissions from the same ring. Their key images
  differ from submission to submission, but a collector that receives a
  marker's marks together can link them. The aggregator lists the
  contributions in key-image order.
- A ring key is a receipt: it shows whether its holder marked and what they
  gave, so a student, or anyone with power over the markers, who can press a
  marker to show their key can find their marks. Nobody can check that a key
  was destroyed, and a key derived from one the marker keeps can be derived
  again.

So hand a submission's median on only once well more markers have marked it
than the profile's threshold of three, which the page's deployment for a group
of a cohort does by raising the threshold to five, and keep the ring larger
than the number who mark each submission: at least four under the profile's
threshold of three, at least six under a threshold of five, and better eight
or more. A staff panel of three markers for each submission keeps the
profile's threshold of three, and each mark then hides only among the three
for anyone who knows who had the submission. Share
submissions out at random, keep the share-out from the students until marks
are confirmed, and treat every value as visible to whoever knows the markers.
Have each marker mark with a fresh random key for the round and destroy it
once the marks are collected, which protects those who marked only while
those who did not destroy theirs too.

## Conflicts and collusion

The ring hides which marker gave which mark, a marker with a conflict
included, so the proof cannot show that a marker recused. Handle conflicts
outside it:

- Each marker declares their conflicts before marking opens, such as a student
  they supervise, and is given none of those submissions. The school records
  each recusal.
- Where a recusal must be shown, form that submission's ring without the
  marker, from keys used in that ring only, so that the marker had no key to
  mark it with, as far as the curator says whose each key is.
- A key image stops a marker marking one submission twice, not marking every
  friend's submission high, and markers can agree to lift one another. Share
  submissions out at random, and moderate a sample.

## Size

Each signature carries one ring-signature response for every ring member, so
the event grows with the ring's size times the marks, and relays cap event
size: a stock strfry relay turns away an event over 64 KiB. With this page's
subject and three-digit marks, 24 marks from a ring of 24 came to 61,552 bytes
as a signed event, within that cap, and 25 from a ring of 25 to 65,817 bytes,
over it. A ring of 30 can carry 21 marks, a ring of 50 14, and a ring of 100
7, which leaves room for a whole group of a cohort.

## What to publish

- A kind 30383 assertion for each submission and round from
  `aggregateEventContributions`, with the marking event's id in `d` and `e`,
  `veil-agg` set to `median`, and `rank` equal to the median mark. The
  aggregator lists the contributions in key-image order.
- Handed on only once well more markers have marked the submission than the
  threshold, under a key used for this profile only, named in the deployment
  policy's `acceptedPublishers`. `k` is not part of an event's relay address,
  which is its kind, its publisher, and its `d` tag.
- A mark is personal data about the student whose candidate number it is, and
  the markers' opinion, one input to the mark the examining board confirms.
  Keep the assertion on the school's own relay, or hand it to the examining
  board, and publish on public relays only where the school's process decides
  to.
- The profile allows 300 seconds after `created_at`, so a mark goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a median should stand, such as until the examining board meets.
  A NIP-40 `expiration` bounds its life only while the publisher is named in
  `acceptedPublishers`, as the circle does not sign the tag.
- No names, no comments, and no feedback in the assertion: a marker's wording
  can show who wrote it.

## Implementation recipe

1. The school publishes the marking scheme, takes each marker's declared
   conflicts, and admits a fresh random key from each marker, a ring for the
   staff panel or one for each group of the cohort.
2. When a round of marking opens, the school publishes one event for each
   submission, holding its candidate number, the file's hash, and a value drawn
   at random, and shares submissions out at random to markers of a ring that
   holds none of their authors.
3. Each marker checks the opening event with `verifySignedEvent()`, checks
   that its `pubkey` matches the school's published key, and checks the file
   against the hash. They mark with `contributeEventAssertion` and send each
   mark over a channel that protects the sender's identity. The collector
   accepts ranks of 0, 25, 50, 75, and 100.
4. Once well more markers than the threshold have marked a submission, the
   collector aggregates with proof v2 and
   `contributionBounds: { rank: BLIND_MARKING_PEER_ASSESSMENT_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, and hands the assertion to the examining board.
5. The board verifies under the deployment policy, moderates a sample, and
   confirms marks. Markers destroy their round keys once the marks are
   collected.

## Worked example

The school, the assessment, the candidate number, the file's hash, and the
markers' keys in this example are stand-ins, which is why the example can go
to a public relay. A real mark stays with the school. Five of a group's eight
markers mark one submission from another group.

<!-- use-case-example: blind-marking-peer-assessment -->

## Deployment policy

A verifier names the group's ring, the publisher, the marking event, how long
a median stands, the one metric it accepts, and a threshold of five:

```ts
const policy = createDeploymentPolicy(BLIND_MARKING_PEER_ASSESSMENT_PROFILE, {
  acceptedCircleIds: [groupCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: markingEventId,
  maxAgeSeconds: 60 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 5,
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
```

The worked example's five marks meet this policy, and four would not, failing
with `proof.threshold_not_met`. A staff panel of three markers for each
submission leaves `minDistinctSigners` at the profile's three. A median stands
for 60 days here, until the examining board meets. `rejectUnknownMetrics:
true` refuses every metric that `metricPolicies` does not name, so `rank` must
be named there: set alone, it refuses the profile's own metric too. The
profile verifier refuses an assertion that holds a signed metric the profile
does not list, unless `metricPolicies` names it, whether or not the switch is
set. Each round uses a new ring of fresh keys, so name the next round's circle
in `acceptedCircleIds` when its marks are handed on.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30383, with `d` and `e` equal to the marking event for the submission
  and round the reader asks about.
- The ring is the one the school formed for the round, accepted by the
  deployment, and the assertion came from the publisher named in
  `acceptedPublishers`.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks one. A bare `verifyProof` checks that only when
  passed the same `contributionBounds`.
- `distinctSigners` meets the deployment's threshold.

## What this proves

- At least the threshold of distinct markers of the ring marked the same
  marking event, each counted once.
- The published `rank` is the median of the marks they signed.
- Proof v2 binds each mark to kind 30383 and the `e` subject hint.

## What not to claim

- Do not claim the mark is right, or that the markers marked independently.
  The median is the opinion of the markers who marked.
- Do not claim a marker with a conflict stayed out, that no student marked
  their own work, or that markers did not lift one another's friends. That
  rests on how rings are formed and submissions shared out.
- Do not claim a student cannot tell which marker gave which mark. A student
  who knows the markers and how each marks can match a value where few marked,
  and whoever shares submissions out knows who had each.
- Do not claim nobody can learn which markers took part. Marks from every key
  in the ring show that each did, and a collector that knows who sent each
  mark knows who gave it.

## Failure handling

- Reject an assertion about another submission or another round's event, from
  a ring other than the round's or an unknown one, below the deployment's
  threshold, with an aggregate other than `median`, from a publisher not in
  `acceptedPublishers`, or stale.
- Mark again in a new round, under a new event and a new ring, where the marks
  spread too widely, rather than ask who gave which mark.
- Treat a submission with too few marks as not yet marked, not as marked low.
- Hear an appeal under the school's own rules. Nobody can open a signature to
  find who gave a mark, the school included, so an appeal is about the work.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| Double marking has two markers, below the threshold, and each can read the other's mark. | Have at least three markers mark each submission, and settle a wide spread by marking again in a new round. |
| A mark of another submission or another round's event passes the format check. | Have the school publish, when marking opens, one event for each submission with its candidate number, the file's hash, and a value drawn at random, pin it as the expected subject, and mark each round under a new event and a new ring. |
| A marker who learns whose submission it is no longer marks blind. | Put only the candidate number in the event, keep the list of whose number is whose from the markers, and take names out of the files. |
| In peer assessment a student could mark their own submission. | Split the cohort into groups, and give each group's ring only other groups' submissions to mark. |
| Nothing limits how a marker spreads marks, and markers can agree to lift one another. | Share submissions out at random, keep the share-out from the students until marks are confirmed, and moderate a sample. |
| A panel is small and often known, so a median over a few marks can be matched to its authors. | Hand a median on only once well more markers have marked than the threshold, and treat every value as visible to whoever knows the markers. |
| The ring hides which marker marked, a marker with a conflict included. | Take declared conflicts before marking, give a conflicted marker none of those submissions, record each recusal, and where it must be shown, form that submission's ring without the marker. |
| A collector that receives a marker's marks together can link them. | Collect each mark apart from the marker's others, over a channel that does not show the sender. |
| A mark is personal data about the student, and can read as a judgement of them. | Present it as the markers' opinion, keep it on the school's relay or with the examining board, and keep appeals in the school's process. |
| A ring key is a receipt, and a derived key can be derived again. | Use a fresh random key for each round, destroy it once the marks are collected, and treat a demand to show one as retaliation. |
| Every value is public, and the bound checks only the range. | Refuse any metric but `rank` and any rank but 0, 25, 50, 75, or 100 when collecting. |
| A mark goes stale five minutes after its `created_at`. | Raise `maxAgeSeconds` to how long a median should stand, and name the publisher in `acceptedPublishers`. |
| Marks from every member show who took part, and a collector who sees each sender learns who gave each mark. | Keep the ring well above the threshold, and collect over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the ring member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- How many markers mark each submission, and how many must mark before a
  median is handed on?
- A staff panel, or a cohort split into groups?
- How wide a spread sends a submission to a new round of marking?
- Who moderates, and how large a sample?
