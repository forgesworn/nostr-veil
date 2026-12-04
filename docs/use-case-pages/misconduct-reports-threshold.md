# Misconduct reports that surface at a threshold

Use this when members of a community, a conference, or a project want to report
a person's conduct, and want the reports to surface only once several members
have made one. Nobody wants to be the first to come forward. The proof shows
how many members reported, and it hides which ones only while the ring is well
above that count and the collector cannot see who sent each report.

## Fit

- Status: supported today, for people with a Nostr key.
- NIP-85 kind: 30382 user assertion.
- Subject: the pubkey of the person reported, in `d` and `p`.
- Canonical helper: `canonicalPubkeySubject`.
- Helpers: `contributeAssertion`, then `aggregateContributions` with
  `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `reports_cnt_recd` as a report. A member who makes one contributes
  exactly 1, so the published value is the number of reports and equals
  `distinctSigners`. Every report has the same value, so no value of the
  metric can single out a reporter. Refuse a contribution that carries any other
  metric when collecting. The profile verifier refuses an assertion that holds
  one, as it refuses any signed metric the profile does not list unless the
  deployment policy names it in `metricPolicies`.
- Threshold: three distinct reporters, or four when the person reported is in
  the ring.

This profile counts reports from people who saw or suffered the conduct. For a
moderation circle that scores an account, use
[user reputation and abuse reporting](./user-reputation-abuse-reporting.md),
which publishes a median score.

## Subject design

- The subject is the person's pubkey as 64 lowercase hex characters. Convert an
  `npub` before anyone signs.
- One assertion covers one key. Someone with two keys is two subjects.
- The person is often on the roster. The builders refuse a report about the
  signer's own key, but a modified client can still make one, so the profile
  verifier sets one signature aside when the subject is in the ring.
- Keep what happened out of the assertion. The account of the conduct belongs
  in the conduct process, where the person can answer it.
- Give the circle member keys that no other circle uses, such as per-circle
  keys from nsec-tree, and name the collector in `acceptedPublishers`.
- Keep the ring well above the threshold. A count equal to the size of the
  ring, less the person reported where they are a member, shows that every
  other member reported.

## What to publish

- Nothing until the count reaches the threshold. The collector holds the
  reports it receives, and no assertion exists before then.
- Then a kind 30382 assertion from `aggregateContributions`, with `veil-agg`
  set to `sum` and `reports_cnt_recd` equal to the number of reports.
- Hand it to the conduct committee over a private channel. It names a person,
  so publish it on public relays only if the committee's process decides to.
- A NIP-40 `expiration` on each publication, set shortly after the next one is
  due and never after the case should close, so that a count the collector
  stops publishing stops verifying whatever freshness window a verifier uses.
  That holds only while the collector is named in `acceptedPublishers`: the
  circle does not sign the tag, so anyone else could strip it and sign the
  proof again under their own key.
- The profile's freshness window is five minutes (`maxAgeSeconds: 300`), so a
  count goes stale five minutes after its `created_at` unless the collector
  publishes it again. A committee that keeps a count while a case runs passes a
  longer `maxAgeSeconds`.

## Implementation recipe

1. Admit the roster into a circle with per-circle keys, publish the conduct
   policy, and name the committee that receives the count.
2. A member who wants to report contributes `{ reports_cnt_recd: 1 }` about the
   person's pubkey and sends it over a channel that does not show the collector
   who sent it.
3. When enough distinct members have reported, the collector aggregates the
   reports with `{ aggregate: 'sum' }` and contribution bounds of exactly 1.
4. The committee verifies the assertion with `verifyUseCaseProfile`, opens a
   case, and hears the person reported.

## Worked example

The person in this example is a stand-in key, which is why the example can go
to a public relay. A real count stays with the conduct committee.

<!-- use-case-example: misconduct-reports-threshold -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30382, with `d` and `p` equal to the pubkey under review.
- `veil-agg` is `sum`, every report is exactly 1, and `reports_cnt_recd`
  matches the recomputed sum. The publisher chooses `veil-agg`, so require it:
  the same reports published as a `median` or a `max` read as 1.
- The ring is the accepted roster, and the count meets the threshold with one
  signature set aside when the person is in the ring. `verifyUseCaseProfile`
  does both.
- The assertion came from the collector's key and has not expired.

## What a surfaced count proves

- At least the threshold of distinct members each made a report about that
  pubkey, each counted once.
- The published count matches the signed reports.
- Proof v2 binds each report to kind 30382 and the pubkey, so it cannot be
  replayed onto another person.

It does not show that the person did anything, what the reports say, or that
they describe the same conduct. The count is a floor, not a total: a publisher
can leave reports out, so it never means that only that many members reported.

## What not to claim

- Do not claim the person did what was reported. The proof counts reports.
- Do not claim that a person with no count has a clean record. A member with
  nothing to report does not sign, and reports below the threshold are never
  published.
- Do not claim the reports are independent. Members can coordinate, and the
  collector sees each report before the count is published. Holding them until
  the threshold is the collector's promise, not something the proof enforces.
- Do not claim the proof hides who reported when the count equals the size of
  the ring, less the person reported where they are a member. Then every other
  member reported.
- Do not claim the collector cannot know who reported. A collector that can see
  who sends each report knows who signed it, so collect over a channel that
  does not show the sender.
- Do not claim a report can be withdrawn, or that anyone can find who made one
  from the proof. There is no retraction and no opening, the circle's curator
  included. Only whoever holds a member's key can find that member's reports,
  and a member who made none can be pressed to show it.

## Brigading inside the circle

As few members as the threshold can surface a count about anyone, and the proof
cannot tell a shared experience from a campaign. Key images stop a member
reporting the same person twice, not a member reporting many people, and
reports about different people cannot be linked. Set the threshold against the
size of the roster, keep people in a dispute with the person out of the circle
where the policy allows, and treat a count as the start of a case, never as its
outcome.

## Appeal

The proof cannot be opened, so an appeal is about the case, not about who
reported. The committee hears the person, weighs the evidence it gathers, and
records the outcome. When a case closes, the collector stops republishing the
count and sends a NIP-09 deletion request for it. A deployment that names the
collector in `acceptedPublishers` refuses the old count from anyone else, but a
copy the collector published still verifies until the freshness window the
verifier uses has passed, which can be far longer than five minutes. To bound
that, the collector sets each publication's `expiration` shortly after its next
publication is due: the profile verifier checks the expiration whatever its
window.

## Failure handling

- Reject an assertion about another pubkey, from an unknown circle, below the
  threshold once a set-aside signature is taken out, or with an aggregate other
  than `sum`.
- Treat a count as a reason to open a case, and act only on what the case finds.
- If a member's key is seized or leaks, rotate the circle. Whoever holds that
  key can find the reports made with it.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| The count names a person and can read as a public accusation. | Keep it inside a governed conduct process with evidence, a response from the person, and appeal. Publish on public relays only if that process decides to. |
| The collector sees each report before the count surfaces, and a collector that sees who sends a report knows who signed it. | Choose a collector the roster trusts, collect over a channel that does not show who sent each report, keep no record of senders, and publish nothing below the threshold. |
| A count equal to the size of the ring, less the person reported where they are a member, shows that every other member reported. | Keep the ring well above the threshold, and at least three more members than the threshold where the person reported may be a member. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and name the collector in `acceptedPublishers`. |
| The person reported may be in the ring. | Verify through the profile, which sets one signature aside for a subject in the ring. |
| The public ring shows who is on the roster. | Use a roster that is already public, or per-circle keys, so the ring does not expose people who would not otherwise be known as members. |
| An old count outlives its case. | Set a NIP-40 `expiration` with the collector named in `acceptedPublishers`, and withdraw the count as the appeal section describes. |
| A count goes stale five minutes after its `created_at`. | Publish it again while the case runs, or pass a longer `maxAgeSeconds`. |

## Policy choices

- How many reports open a case, and does the number grow with the roster?
- Who collects reports, and who sees the count first?
- How does the person reported respond, and who decides the outcome?
- How long does a count stay fresh, when does it expire, and how is a closed
  case recorded?
