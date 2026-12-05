# Reference checks

Use this when a prospective employer asks referees the candidate nominated
whether they would recommend the candidate for a role, and wants the median
without the proof showing which referee gave which answer, so that a referee
can answer candidly. The candidate nominated every referee, so it knows the
ring: the proof hides only which of them gave which value. Read what that
leaves the candidate able to tell before you rely on it.

## Fit

- Status: supported today.
- NIP-85 kind: 30382 user assertion.
- Subject: the candidate's own key, in both `d` and `p`, outside the ring.
- Canonical helper: `canonicalPubkeySubject`.
- Helpers: `contributeAssertion`, `aggregateContributions`.
- Proof version: v2.
- Metric: `rank` as whether the referee, from their own work with the
  candidate, would recommend them for the role the check names, in coarse
  steps: 100 would recommend, 50 would with reservations, 0 would not. The
  profile bounds each score to a whole number from 0 to 100 and requires it,
  and checks the range, not the steps, so the collector refuses any other
  value. With an even number of scores the median can fall between two steps:
  100, 100, 50, and 50 publish 75. Refuse a contribution that carries any
  other metric when collecting. The profile verifier refuses an assertion that
  holds one, as it refuses any signed metric the profile does not list unless
  the deployment policy names it in `metricPolicies`.
- Threshold: three distinct referees in the profile. The page's deployment
  raises it to four, as below.

This is not [employers](./employer-staff-review.md), where staff score an
organisation that knows its staff but did not choose the ring, nor
[peer bonus scores](./peer-bonus-scores.md), where teammates score one another
from a ring that holds the teammate scored. Here the candidate chose every
referee in the ring, the candidate's own key stays out of it, and the score
goes to one employer for one decision.

## What the candidate can tell

The candidate nominated the referees, so it knows every key in the ring
belongs to someone it named, and every contributed value is public. It
follows that:

- Every referee's value is in the assertion beside the median. A 0 among
  three 100s does not move the median, but the candidate can see it, and
  knows it came from one of the people it named.
- A value hides only among the referees, and a candidate who knows which
  referee had cause to give it can match it. Coarse steps hide a value only
  from those who do not know the facts behind it.
- The count shows how many of the referees answered, and an answer from every
  referee in the ring shows that each took part.
- A ring key is a receipt: it shows whether its holder scored and what they
  gave, so a candidate who can press a referee to show their key can find
  their answer. Nobody can check that a key was destroyed, and a key derived
  from one the referee keeps can be derived again.

So ask for at least five referees, where many checks ask for two or three:
with three, each value hides among only three people the candidate chose.
Read a score only once at least four have answered, which the page's
deployment does by raising the threshold to four, so that a ring of five or
more is never filled by the least a score needs. Treat every value as visible
to the candidate, and have each referee answer with a fresh random key for
the check and destroy it once the answers are collected. That protects those
who answered only while those who did not destroy theirs too: a referee who
keeps a key can clear themselves, which narrows down the rest.

## Subject design

- The subject is the candidate's own key, as 64 lowercase hex characters from
  `canonicalPubkeySubject`, in both `d` and `p`.
- Form a ring for each check from fresh random keys the referees enrol, used in
  that ring only, and accept only the circle formed for the check in hand. A
  key a referee used in another ring would link the two.
- The candidate chooses the referees, so it can nominate friends, or keys it
  holds itself under other names. Have the employer, not the candidate, reach
  each referee through an organisation where they worked with the candidate,
  ask how each knows the candidate, check that each is a different person, and
  take each referee's fresh key from the referee.
- The ring hides which referee gave which answer, a referee with a conflict of
  interest included, such as a relative or a business partner of the
  candidate, so the proof cannot show that such a referee stayed out. Ask each
  referee to declare one when the employer reaches them, and leave out of the
  ring a referee who does.
- Keep the candidate's key out of the ring. The profile verifier reports
  whether the subject is a ring member, and sets one signature aside where it
  is, as it may be the candidate's own. A check formed as this page says never
  holds the candidate's key, so check that `proof.subjectInRing` is false, and
  treat a ring that holds it as formed wrongly. The verifier looks only for the
  candidate's own key, so it sets nothing aside for a fresh key the candidate
  holds under another name: that rests on the employer's checks.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the ring member keys that no other circle uses, and name
  the publisher in the deployment policy's `acceptedPublishers`.

## Personal data

A score of the candidate's key is personal data about the candidate, and can
read as a judgement of them. It is the referees' opinion of the candidate for
one role, one input to a hiring decision that hears the candidate, not a
finding. Hand each check's assertion to the employer that asked for it over a
private channel rather than a public relay, and keep it with the hiring
decision it was for: a publisher's next check of the same candidate replaces
its last one on relays, as an assertion is addressed by its kind, its
publisher, and its `d` tag. Give the candidate a route to respond before
acting on a low value. Nobody can open a signature to find who gave a value,
the employer included.

## Size

Each signature carries one ring-signature response for every ring member, so
the event grows with the ring's size times the answers, and relays cap event
size: a stock strfry relay turns away an event over 64 KiB. With this page's
subject and three-digit answers, 24 answers from a ring of 24 came to 61,552
bytes as a signed event, within that cap, and 25 from a ring of 25 to 65,817
bytes, over it. A reference check's ring is a handful of referees, so size
does not limit it.

## What to publish

- A kind 30382 assertion for each check from `aggregateContributions`, with
  the candidate's key in `d` and `p`, `veil-agg` set to `median`, and `rank`
  equal to the median answer. The aggregator lists the contributions in
  key-image order.
- Handed to the employer only once at least four referees have answered,
  under a key used for this profile only, named in the deployment policy's
  `acceptedPublishers`.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long the score should stand, such as until the hiring decision. A
  NIP-40 `expiration` bounds its life only while the publisher is named in
  `acceptedPublishers`, as the circle does not sign the tag.
- No names, no comments, and no free text in the assertion: a referee's
  wording can show who wrote it.

## Implementation recipe

1. The candidate nominates at least five referees. The employer reaches each
   through an organisation where they worked with the candidate, checks that
   each is a different person, and takes a fresh random key from each, forming
   a ring for this check without the candidate's key.
2. Each referee answers with `contributeAssertion` about the candidate's key,
   over a channel that does not show the sender. The collector refuses any
   rank but 0, 50, or 100.
3. Once at least four have answered, the collector aggregates with proof v2
   and `contributionBounds: { rank: REFERENCE_CHECKS_PROFILE.metrics[0].contribution }`,
   which refuses a contribution without a rank rather than let it void the
   proof, and hands the assertion to the employer.
4. The employer verifies it under the deployment policy below, checks that
   `proof.subjectInRing` is false, hears the candidate before acting on a low
   value, and never decides on the score alone.
5. Referees destroy their keys once the answers are collected.

## Worked example

The candidate's key and the referees' keys in this example are stand-ins,
which is why the example can go to a public relay. A real check goes to the
employer alone. Four of the six referees answer.

<!-- use-case-example: reference-checks -->

## Deployment policy

A verifier names the check's circle, the publisher, the candidate's key, how
long a score stands, the one metric it accepts, and a threshold of four:

```ts
const policy = createDeploymentPolicy(REFERENCE_CHECKS_PROFILE, {
  acceptedCircleIds: [checkCircleId],
  acceptedPublishers: [publisherPubkey],
  expectedSubject: candidatePubkey,
  maxAgeSeconds: 30 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 4,
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedAssertion, policy, { now })
const accepted = decision.decision === 'accept'
  && decision.profileVerification.events.every(event => !event.proof.subjectInRing)
```

The worked example's four answers meet this policy, and three would not,
failing with `proof.threshold_not_met`. The policy does not refuse a ring that
holds the candidate's key, so the check beside it reads `subjectInRing` from
the profile's verification. A score stands for 30 days here, until the hiring
decision. `rejectUnknownMetrics: true` refuses every metric that
`metricPolicies` does not name, so `rank` must be named there: set alone, it
refuses the profile's own metric too. The profile verifier refuses an
assertion that holds a signed metric the profile does not list, unless
`metricPolicies` names it, whether or not the switch is set. Each check uses a
new ring of fresh keys, so name its circle in `acceptedCircleIds`.

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30382, with `d` and `p` equal to the candidate's key.
- The circle is the one formed for this check, and the assertion came from the
  publisher named in `acceptedPublishers`.
- `proof.subjectInRing` is false.
- The aggregate is the median the profile pins, `rank` is the only metric, and
  the assertion is fresh under the deployment policy's window.
- Every signature carries a `rank`, a whole number from 0 to 100. The profile
  bounds each contribution and requires it, so it turns away the whole proof
  when any signature lacks one. A bare `verifyProof` checks that only when
  passed the same `contributionBounds`.
- `distinctSigners` meets the deployment's threshold of four.

## What this proves

- At least the threshold of distinct members of the check's ring answered about
  the same candidate key, each counted once.
- The published `rank` is the median of the answers they signed.
- Proof v2 binds each answer to kind 30382 and the `p` subject hint.

## What not to claim

- Do not claim how the candidate works. The score is the opinion of referees
  the candidate chose.
- Do not claim the referees are different people who worked with the
  candidate. That rests on the employer's checks.
- Do not claim the candidate cannot tell who gave which value. It named every
  referee, and can match a value where it knows who had cause to give it.
- Do not claim nobody can learn which referees answered. Answers from every
  key in the ring show that each did, and a collector that knows who sent each
  answer knows who gave it.

## Failure handling

- Reject an assertion about another key, from a circle other than the check's
  or an unknown one, below the deployment's threshold, with an aggregate other
  than `median`, from a publisher not in `acceptedPublishers`, stale, or whose
  ring holds the candidate's key.
- Treat a check with too few answers as incomplete, not as a poor reference.
- Hear the candidate before acting on a low value, and never decide on the
  score alone.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score names a person, can read as an accusation, and is personal data. | Present it as the referees' opinion, keep evidence and appeal in the hiring process, and give the candidate a route to respond. |
| The candidate nominated every referee, so a value hides only among them. | Ask for at least five referees, read a score only once at least four have answered, and treat every value as visible to the candidate. |
| A panel is small and known, so a median over a few answers can be matched to its authors. | Publish only once well more have answered than the threshold, and treat every value as visible to whoever knows the referees. |
| The candidate can nominate friends, or keys it holds under other names. | Have the employer reach each referee through an organisation where they worked with the candidate, check each is a different person, and take each fresh key from the referee. |
| The profile sets one signature aside where the candidate's key is in the ring. | Keep the candidate's key out of the ring, check that `proof.subjectInRing` is false, and treat a ring that holds it as formed wrongly. |
| A ring formed for one check shows how many referees it has, and a key shared with another ring links the two. | Accept only the circle formed for the check in hand, with keys used in that ring only. |
| A ring key is a receipt, and a derived key can be derived again. | Use a fresh random key for each check, destroy it once the answers are collected, and treat a demand to show one as retaliation. |
| A score could follow the candidate to every later employer. | Hand each check to the employer that asked for it over a private channel, and keep it with the hiring decision it was for. |
| Every value is public, and the bound checks only the range. | Refuse any metric but `rank` and any rank but 0, 50, or 100 when collecting. |
| A score goes stale five minutes after its `created_at`. | Raise `maxAgeSeconds` to how long a score should stand, and name the publisher in `acceptedPublishers`. |
| Answers from every referee show who took part, and a collector who sees each sender learns who gave each answer. | Keep the ring well above the threshold, and collect over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the ring member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- How many referees does the candidate nominate, and how many must answer?
- How does the employer reach and check each referee?
- Who sees the score: the employer alone, or the candidate too?
- How long is a check kept, and when is it deleted?
