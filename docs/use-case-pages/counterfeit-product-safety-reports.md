# Counterfeit and product-safety reports

Use this when pharmacists, inspectors, or other professionals want to report a
product batch they suspect is counterfeit or unsafe, without the supplier
learning who reported it. The count surfaces only once several of them have
reported the same batch, and it goes to the manufacturer and the regulator.
The proof hides who reported only while the ring is well above that count and
the collector cannot see who sent each report.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion.
- Subject: the batch's GS1 Digital Link URI, for example
  `https://id.gs1.org/01/09506000134352/10/ABC123`.
- Canonical helper: none. Build the URI from the GTIN and the batch as below.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `reaction_cnt` as a report. A member who reports the batch
  contributes exactly 1, so the published value is the number of reports and
  equals `distinctSigners`. Every report has the same value, so no value of the
  metric can single out a reporter. Refuse a contribution that carries any other
  metric when collecting. The profile verifier refuses an assertion that holds
  one, as it refuses any signed metric the profile does not list unless the
  deployment policy names it in `metricPolicies`.

The `k` value is `web`, the NIP-73 type for a URL, and the subject is a plain
URL. No other built-in profile uses `web`, and proof v2 binds `k`.

A report says the batch should be checked. It does not say whether the member
suspects a counterfeit or a safety fault: that detail goes to the regulator.

## Subject design

- Build the subject as `https://id.gs1.org/01/<GTIN>/10/<batch>`: the GTIN as
  14 digits, padded with leading zeros, and the batch exactly as printed on the
  pack. Every member who reads the same pack gets the same string.
- Agree before anyone reports how to write a batch that mixes upper and lower
  case or holds a character a URL path cannot carry. Two spellings of one batch
  are two subjects, and reports on one never count towards the other.
- Report the batch, not a single pack. A serial number names one pack, which
  only one member ever holds, so it never reaches a threshold.
- The identifier format accepts any string, so the verifier pins the expected
  subject for the batch it is checking.
- Keep what the member saw out of the assertion. Photographs, test results,
  and supplier details go to the regulator, and they can show who reported.

## What to publish

- Nothing until the threshold of professionals have reported the batch.
- Then a kind 30385 assertion from `aggregateIdentifierContributions`, with the
  URI in `d`, `web` in `k`, `veil-agg` set to `sum`, and `reaction_cnt` equal to
  the number of reports.
- Send it to the manufacturer and the regulator over a private channel. A
  public warning should come from what testing finds, not from the count.
- The profile's freshness window is five minutes (`maxAgeSeconds: 300`), so a
  count goes stale five minutes after its `created_at`. A regulator that keeps a
  count while the batch is tested passes a longer `maxAgeSeconds`. Set each
  publication's NIP-40 `expiration` shortly after the next is due, so a count
  the collector stops publishing stops verifying whatever window a verifier
  uses. That bounds its life only while the collector is named in
  `acceptedPublishers`: the circle does not sign the tag, so anyone else could
  strip it and sign the proof again.

## Implementation recipe

1. Admit professionals who buy through different channels into a circle with
   per-circle keys, well above the threshold, and name the collector, the
   regulator contact, and the manufacturer contact.
2. A member who suspects a batch contributes `{ reaction_cnt: 1 }` about its
   URI and sends it over a channel that does not show the collector who sent
   it.
3. When enough distinct members have reported the batch, the collector
   aggregates the reports with `{ aggregate: 'sum' }` and contribution bounds
   of exactly 1.
4. The regulator or the manufacturer verifies with `verifyUseCaseProfile`,
   pinning the URI, quarantines the batch, and tests it.

## Worked example

<!-- use-case-example: counterfeit-product-safety-reports -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, `d` equal to the batch URI being checked, and `k` equal to `web`.
- `veil-agg` is `sum`, every report is exactly 1, and `reaction_cnt` matches the
  recomputed sum.
- The ring is the accepted circle of professionals and the count meets the
  threshold.
- The assertion came from the collector's key and has not expired.

## What a surfaced count proves

- At least the threshold of distinct members each reported that batch, each
  counted once.
- The published count matches the signed reports.
- Proof v2 binds each report to kind 30385, the `web` type, and the batch URI.

It does not show the batch is counterfeit or unsafe, or which of the two the
members suspect. That takes testing. The count is a floor, not a total: a
publisher can leave reports out.

## What not to claim

- Do not claim the batch is counterfeit or unsafe. The proof counts reports.
- Do not claim a batch with no reports is genuine. A member who saw nothing
  does not sign, and reports below the threshold are never published.
- Do not claim the reports are independent. Members who buy from one
  wholesaler may all have seen the same stock, members can coordinate, and the
  collector sees each report before the count is published.
- Do not claim the proof hides who reported when the count equals the size of
  the ring. Then every member reported the batch.
- Do not claim the collector cannot know who reported. A collector that can see
  who sends each report knows who signed it.
- Do not claim a report can be withdrawn, or that anyone can find who made one
  from the proof. Only whoever holds a member's key can find that member's
  reports, and a member who made none can be pressed to show it.

## Brigading inside the circle

As few members as the threshold can report a rival brand's batch, and the proof
cannot tell. Key images stop a member reporting the same batch twice, not a
member reporting many batches. Keep anyone with a commercial interest in the
brand or its rivals out of the circle, and let testing, not the count, decide
what the public hears.

## Appeal

The brand owner needs a route to answer a count, through the regulator or the
manufacturer. The proof cannot be opened, so the answer is testing: if the
batch is genuine and sound, the regulator records that, and the collector stops
republishing the count and sends a NIP-09 deletion request. A deployment that
names the collector in `acceptedPublishers` refuses the old count from anyone
else, but a copy the collector published still verifies until the freshness
window the verifier uses has passed. To bound that, the collector sets each
publication's `expiration` shortly after its next publication is due: the
profile verifier checks the expiration whatever its window.

## Failure handling

- Reject an assertion about another batch, under another `k`, from an unknown
  circle, below the threshold, or with an aggregate other than `sum`.
- Quarantine stock of the batch while it is tested, rather than destroy it on a
  count alone.
- If a member's key is seized or leaks, rotate the circle. Whoever holds that
  key can find the reports made with it.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A wrong count can harm a supplier. | Send counts privately to the regulator and the manufacturer, give the brand owner a route to answer, and warn the public only on what testing finds. |
| Two members write the same batch differently. | Build the URI from the GTIN as 14 digits and the batch as printed, and pin the expected subject. |
| Members share a supply channel, or have a commercial interest. | Admit members who buy through different channels, and keep commercial interests out of the circle. |
| Evidence sent with a report can show who reported. | Send evidence to the regulator separately, and only what testing needs. |
| The collector sees each report before the threshold, and a collector that sees who sends a report knows who signed it. | Choose a collector the members trust, collect over a channel that does not show who sent each report, keep no record of senders, and publish nothing below the threshold. |
| A count equal to the size of the ring shows that every member reported the batch. | Keep the ring well above the threshold. |
| A count goes stale five minutes after its `created_at`. | Publish it again while the batch is tested, or pass a longer `maxAgeSeconds`. |

## Policy choices

- Which professionals can join, and how is a member's buying channel checked?
- How many reports send a batch for testing?
- Who receives the count: the regulator, the manufacturer, or both?
- How long does a count stay fresh, and when does it expire if testing never
  happens?
