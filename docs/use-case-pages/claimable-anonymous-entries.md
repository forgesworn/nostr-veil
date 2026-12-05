# Anonymous entries, claimable later

Use this when entries to a contest, a blind audition, or a bounty programme
should be judged without their authors' names. Each entry shows that keys of
the entrants' ring stand behind it. Later, the holder of a ring key can use
it to sign again and name a claimant's public key. Anyone can check that the
same ring key signed the entry. Read what a claim reveals, and
what keeping the key costs, before you use it.

## Fit

- Status: supported today.
- NIP-85 kind: 30383 event assertion.
- Subject: the submission's event id, in both `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helpers: `contributeEventAssertion`, then `aggregateEventContributions` with
  `{ aggregate: 'sum' }`, from a circle created with a `scope` of the
  contest's own.
- Proof version: v2.
- Metric: `rank` as a signature. Each entrant who made the submission
  contributes exactly 1, so the published `rank` is the number of entrant keys
  that stand behind it and equals `distinctSigners`. Refuse a contribution that
  carries any other metric when collecting. The profile verifier refuses an
  assertion that holds one, as it refuses any signed metric the profile does
  not list unless the deployment policy names it in `metricPolicies`.
- Threshold: three signatures in the profile, as a team of three gives. A solo
  entry carries one, and verifies under a deployment policy that sets
  `minDistinctSigners: 1`, as below. One signature shows that one key of the
  ring stands behind the entry, and no more.

This is not [leak authentication](./leak-authentication.md), where insiders
sign a statement from a ring they chose and coming forward is what they fear:
here the ring is formed from a contest's entrants, and an author keeps the
choice to come forward. Nor is it
[clients who post jobs and bounties](./job-bounty-client-reputation.md), where
freelancers score a client: here nobody is scored, and the proof stands
behind a submission while it is judged. The judges' scores are a separate
assertion, as on
[competition and hackathon entries](./competition-hackathon-entries.md).

## How a claim works

- Each signature carries a key image, fixed by the signer's private key and
  the election id it was signed under. The election id names the circle's
  scope, the kind, the subject hint, and the subject. Signed again with the
  same key under the same election id, a signature carries the same key image,
  whatever ring it is made in.
- The entrants' circle has a scope of the contest's own, so an entry's
  election id does not depend on who is in the ring. Each author signs their
  submission with their ring key, and the entry holds that signature's key
  image.
- To claim, an author signs the same subject again with the same ring key,
  from a circle of two keys under the same scope: the ring key, and the key
  they want to be known by, such as their own Nostr key. They aggregate that
  one signature into an assertion of the same kind and subject, and publish it
  signed by the key they named.
- A claim's signature can only be from one of its two ring keys. The key that
  published it is not in the entry's ring, and a key image is fixed by the key
  that made it, so where the entry holds the claim's key image, the claim was
  signed with the other key: a ring key that signed the entry. The claim's
  ring, which its signature covers, names the claimant, and the claimant
  published it, so no other key can present it as theirs.
- So a claim that passes shows that the holder of a ring key that signed the
  entry named the claimant's key, and that the claimant published it. It does
  not show that the claimant made the work.

## What a claim reveals, and who can make one

- A claim reveals which entry-signing ring key named the claimant's public
  key. Ownership of that ring key and authorship of the work are matters for
  the contest's own checks. Claims may help identify other authors when
  combined with what people already know about the entrants or their work.
  This matters especially where the contest can independently establish a
  one-to-one match between entrants and entries.
- Only whoever holds the ring key can claim, and a lost ring key can never
  claim. A ring key shared, seized, or stolen can claim an entry for someone
  else. Group claims by the accepted entry's id and the claim's key image.
  Different keys named within one group are disputed. The publisher sets its
  claim's `created_at`, so the contest resolves that dispute under its own rules.
- A claim is a choice the author makes, and it can be compelled. Anyone who can
  press the author can make them claim, and an entrant who did not sign an
  entry can prove it by showing their ring key, so whoever can press every
  entrant can find an author.
- Keeping the ring key is what makes a claim possible, and the key is a
  receipt: anyone who seizes it, or can press its holder, can show which
  entries it signed. An entrant who will never claim can destroy theirs once
  judging closes, which protects them only while the others do too, as an
  entrant who keeps one can clear themselves and narrow down the rest. Nobody
  can check that a key was destroyed, and a key derived from one the entrant
  keeps can be derived again, so ring keys are fresh and random.

## Subject design

- Post each submission as an ordinary Nostr event under a throwaway key, with
  names and metadata taken out of the work, and fix its id with
  `canonicalEventSubject`. The id goes in both `d` and `e`.
- Do not edit a submission after signing. A revised submission is a new event
  and needs signing again.
- Each entrant enrols a fresh random key for the contest only, and the curator
  forms one circle of those keys with `createTrustCircle(keys, { scope })`.
  The scope is a lower-case name used for this contest only, such as
  `entries.prize.example-2026`. Aggregating with that circle refuses a
  contribution signed under any other scope. The deployment policy does not
  check the scope, so a verifier checks that an entry's `veil-scope` is the
  contest's before accepting it.
- A key image stops one key signing a submission twice, not signing several
  submissions, so nothing in the proof holds an entrant to one entry. Where the
  rules allow one entry each, check it outside the proof, such as when prizes
  are claimed.
- A new contest is a new scope and a new ring of fresh keys.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the circle member keys that no other circle uses, and name
  the publisher in the deployment policy's `acceptedPublishers`. An author's
  claim is the one exception: its circle of two keys holds their ring key
  again, after judging. A claim's ring is not the entrants' circle, and the
  claimant is not the organiser, so a policy that accepts only that circle and
  that publisher refuses a claim as an entry.

## Who can see what

- The ring is public. It lists every entrant's key for the contest and, with
  keys used in that ring only, not who holds them. The curator that admitted
  the keys knows whose each is.
- A team that signs with every key in the ring shows that each of them signed.
  The ring needs more keys than any team that signs, at least four for a team
  of three, and a solo entry hides only among the ring, so keep it well wider
  than any team.
- A collector that sees who sends a submission or a signature knows who
  entered it. Take both over a channel that does not show the sender, and keep
  no record of senders, network addresses, or arrival times.
- The work's wording, the metadata of its files, and when it was sent can name
  its author whatever the ring hides.

## Conflicts of interest

A judge cannot declare a conflict with an entry whose author is hidden. Have
judges declare their conflicts with the entrants, by name, before judging
opens. Once a claim names an author, check the claimant against those
declarations before giving credit or a prize, and where a judge declared a
conflict with the claimant, let the contest's own rule decide, such as judging
the entry again without that judge. Neither the entry nor the judges' scores
show a conflict, or which judge scored the entry.

## Size

Each signature carries one ring-signature response for every ring member, so
the event grows with the ring's size times the signatures, and relays cap event
size: a stock strfry relay turns away an event over 64 KiB. With this page's
subject and scope, one signature fits from a ring of up to 471 entrants, so a
solo entry hides among at most 471 on such a relay. A team of three fits a ring
of 100 with room to spare, and a ring of 100 carries at most 7 signatures, a
ring of 50 14, and a ring of 30 22. A claim's ring is two keys, so a claim is
small: about 1.7 KB with this page's subject. Size the ring to the event limit
of the relays in use.

## What to publish

- Before entries open, the curator publishes the ring and the contest's scope.
- For each submission, a kind 30383 assertion from
  `aggregateEventContributions`, with the submission's id in `d` and `e`,
  `veil-scope` set to the contest's scope, `veil-agg` set to `sum`, and `rank`
  equal to the number of entrant keys that signed. The aggregator lists the
  contributions in key-image order.
- Published by the organiser, under a key used for this profile only, named in
  the deployment policy's `acceptedPublishers`. `k` is not part of an event's
  relay address, which is its kind, its publisher, and its `d` tag.
- A submission that must stay private, such as a bounty report, goes to the
  programme over a private channel with its assertion, not to a public relay.
- No names, no comments, and no free text in the assertion.

## Implementation recipe

1. The curator admits a fresh random key from each entrant, forms the circle
   with the contest's scope, and publishes it.
2. An entrant posts their submission under a throwaway key. Each entrant who
   made it contributes `{ rank: 1 }` with `contributeEventAssertion`, over a
   channel that does not show the sender.
3. The organiser aggregates with that circle, `{ aggregate: 'sum' }`, and
   `contributionBounds: { rank: CLAIMABLE_ANONYMOUS_ENTRIES_PROFILE.metrics[0].contribution }`,
   which refuses a signature other than 1, or one signed under another scope,
   rather than let it void the proof, and publishes the assertion.
4. A verifier accepts the entry under the deployment policy below, checks its
   `veil-scope`, and keeps a copy. The judges judge the submission without a
   name.
5. An author who chooses to claim signs the same subject with the same ring
   key, from a circle of that key and the key they claim under, with the same
   scope, aggregates the one signature, and publishes it signed by the key
   they named. Anyone can run the claim check below.

## Worked example

The contest, its scope, the submission, and the keys in this example are
stand-ins, which is why the example can go to a public relay. Three entrants
who made the submission together sign it, from a ring of eight, and one of
them later claims it under a key of their own. The claim is checked here, not
published.

<!-- use-case-example: claimable-anonymous-entries -->

## Deployment policy

A verifier names the entrants' circle, the organiser, the submission, how long
an entry stands, the one metric it accepts, and, where entries may be solo, a
threshold of one, and reads the scope beside the policy:

```ts
const policy = createDeploymentPolicy(CLAIMABLE_ANONYMOUS_ENTRIES_PROFILE, {
  acceptedCircleIds: [entrantsCircleId],
  acceptedPublishers: [organiserPubkey],
  expectedSubject: submissionEventId,
  maxAgeSeconds: 60 * 24 * 60 * 60,
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  minDistinctSigners: 1,
  rejectUnknownMetrics: true,
})
const decision = verifyDeploymentPolicy(signedEntry, policy, { now })
const accepted = decision.decision === 'accept'
  && signedEntry.tags.some(tag => tag[0] === 'veil-scope' && tag[1] === contestScope)
```

The worked example's three signatures meet this policy, and so would a solo
entry's one. Choose the threshold from the contest's rules for the submission
before looking at the signer count. One signature establishes one signing
key. Without `minDistinctSigners: 1`, the profile's threshold of three
refuses a solo entry with `proof.threshold_not_met`. A claim is not an entry:
this policy refuses the worked example's claim with `circle.unaccepted`, as its
ring is not the entrants' circle, and with `event.publisher_unaccepted`, as the
claimant is not the organiser. An entry stands for 60 days here, through
judging. `rejectUnknownMetrics: true` refuses every metric
that `metricPolicies` does not name, so `rank` must be named there: set alone,
it refuses the profile's own metric too. The profile verifier refuses an
assertion that holds a signed metric the profile does not list, unless
`metricPolicies` names it, whether or not the switch is set. The policy does
not read `veil-scope`, so the check beside it does.

## Claim check

`claimLinks` in the worked example is the check. Run it against the copy of
the entry the verifier accepted. It accepts a claim only where:

- the claim's Nostr signature is valid, and the claim and the entry both
  verify with proof v2, the `sum` aggregate, and the profile's bound;
- the claim names the entry's kind and subject, and both carry the contest's
  `veil-scope`;
- the claim's ring is exactly two keys: one from the entry's ring, and the key
  that published the claim, which is not in the entry's ring;
- the claim carries one signature, whose key image the entry holds.

It refuses a claim signed by an entrant who did not sign the entry, a claim
under another scope or about another submission, a claim published by a key
its ring does not name or by the ring key itself, a claim with a third ring
key, and a claim altered after it was signed. The check accepts each valid
claim on its own. Compare the named keys within each group of claims for the
same accepted entry and key image. Co-authors can claim their own signatures
under different images.

## What to verify

- The entry: strict syntax and a valid proof v2, kind 30383, with `d` and `e`
  equal to the submission's id, from the contest's circle with the contest's
  `veil-scope`, and from the organiser named in `acceptedPublishers`.
- `veil-agg` is `sum`, every signature is exactly 1, and `rank` matches the
  recomputed sum. The profile bounds each signature and requires it, so it
  turns away the whole proof when any signature lacks a `rank` or gives
  another value. A bare `verifyProof` checks that only when passed the same
  `contributionBounds` and `requireAggregate: 'sum'`.
- The count meets the deployment's threshold, and the entry is fresh under the
  policy's window.
- A claim: the claim check above.

## What this proves

- At least the threshold of distinct keys of the entrants' ring signed the
  submission event, each counted once, and the published count matches.
- Proof v2 binds each signature to kind 30383 and the submission's id.
- A claim that passes the check shows that the holder of a ring key that
  signed the entry named the claimant's key, and that the claimant published
  it.

## What not to claim

- Do not claim an entry's author cannot be found. A collector that sees the
  senders, the work's own wording, and anyone who can press the entrants can
  each find them.
- Do not claim a claimant made the work. A claim shows that a ring key which
  signed the entry named the claimant: an entrant can sign, and claim, work
  someone else made.
- Do not claim each entrant made one entry. Nothing in the proof holds an
  entrant to one.
- Resolve different named keys for the same entry and key image under the
  contest's rules. The publisher sets its claim's `created_at`.
- Do not claim an author can always claim later. A lost ring key can never
  claim.

## Failure handling

- Reject an entry about another submission, from another circle or an unknown
  one, without the contest's `veil-scope`, below the threshold, with an
  aggregate other than `sum`, with a signature other than exactly 1, from a
  publisher not in `acceptedPublishers`, or stale.
- Refuse a claim that fails the claim check. Treat different named keys for
  the same accepted entry and key image as disputed.
- If a ring key is seized or leaks, assume the entries it signed are known,
  and that it can claim them.
- An entry nobody claims has no named author. Nobody can open a signature, the
  curator included.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A claim can be checked only against an entry signed under the contest's scope, and the deployment policy does not check the scope. | Form the circle with a scope used for this contest only, aggregate with it, and check each entry's `veil-scope` before accepting it. |
| A claim ties an entry to its claimant only where its signature was made with a ring key that signed the entry, and the claimant published it. | Run the claim check: both verify, same kind, subject, and scope, a ring of two keys with the publisher outside the entry's ring, and one signature whose key image the entry holds. |
| A claim is a choice, and it can be compelled, and a lost ring key can never claim. | Never require a claim, do not rely on an entry's cover where entrants can be made to show their keys, and tell entrants that a lost key can never claim. |
| A ring key is a receipt, and an author must keep theirs to claim. | Use a fresh random key for the contest only. An entrant who will never claim destroys theirs once judging closes; an author who keeps one guards it as a signing key. |
| A key shared or stolen can name someone else for the same entry and key image. | Group valid claims by the accepted entry's id and key image. Settle different named keys in the same group under the contest's rules. |
| A claim can help identify authors of unclaimed work when combined with other information. | Keep the ring well wider than the expected claims, and publish who entered only where entrants accept that risk. |
| A solo entry carries one signature, below the profile's threshold. | Set `minDistinctSigners` to 1 for submissions eligible to be solo before checking the proof. Show the threshold beside each entry. |
| Nothing in the proof holds an entrant to one entry. | Check one entry each outside the proof where the rules require it. |
| A judge cannot declare a conflict with an entry whose author is hidden. | Take judges' conflicts with the entrants by name before judging, check each claimant against them, and let the contest's own rule decide where a judge declared one. |
| A collector that sees who sends a submission knows who entered it, and the work can name its author. | Collect over a channel that does not show the sender, keep no record of senders, and take names and metadata out of the work. |
| Every value is public, so a second metric could single out its author. | Refuse any metric but `rank` when collecting. The profile bounds `rank` to exactly 1 and requires it. |
| The event grows with the ring's size times the signatures. | Size the ring to the event limit of the relays in use. |
| An entry goes stale five minutes after its `created_at`, while judging and claims come later. | Raise `maxAgeSeconds` to cover judging, name the organiser in `acceptedPublishers`, and check a later claim against the copy of the entry accepted. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Are solo entries allowed, with the threshold lowered to one for them?
- Does a prize or credit need a claim, and how is a disputed claim settled?
- Is the list of entrants published, knowing that claims narrow down the rest?
- How long should entrants keep their ring keys, and who tells them what that
  costs?
