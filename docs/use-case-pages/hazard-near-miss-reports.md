# Hazard and near-miss reports

Use this when staff want to report a hazard or a near miss without being blamed
for it. Each report names an entry on the site's hazard register for the month,
with a coarse severity, and the median surfaces only once several members of
staff have reported the same entry. The proof hides who reported only while
the ring is well above the number of reports and the collector cannot see who
sent each one.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion.
- Subject: `hazard:<site host>:<register entry>:<YYYY-MM>`, for example
  `hazard:plant.example.com:loading-bay-2:2026-05`.
- Canonical helper: none. Build the subject from the register as below.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions`, which takes the median by default.
- Proof version: v2.
- Metric: `rank` as potential severity on the rank scale, where lower is worse:
  75 minor injury or damage, 50 an injury needing treatment, 25 a serious
  injury, 0 a death or a life-changing injury. A report is never above 75, as
  100 would mean no hazard. Refuse a contribution that carries any other metric
  when collecting. The profile verifier refuses an assertion that holds one, as
  it refuses any signed metric the profile does not list unless the deployment
  policy names it in `metricPolicies`.
- Threshold: three distinct reporters, read from `distinctSigners`.

This profile publishes a median, not a count, because the response depends on
how bad the hazard could be: one entry needs the line stopped today, another a
repair next week. Under the median, one extreme report does not decide the
result. The count is `distinctSigners`, and every signer counted reported a
hazard, because the bounds refuse a report above 75 or one without a severity.

The `k` value is `1984`, NIP-56's kind for a report. Here it is a nostr-veil
profile namespace, not a NIP-73 type: NIP-73 has no type for an entry on a
site's register, and a NIP-73 `geo` identifier names a geohash, with no room
for the month.

## Subject design

- Build the subject from three parts every member of staff can read off the
  same register: the site's host name in lower case, the register entry's id,
  and the month in UTC as `YYYY-MM`. Agree the format before anyone reports.
- Register entries can be places, machines, or procedures, such as
  `loading-bay-2`, `press-7`, or `lone-working-nights`. A geohash names a cell
  on a map, not a machine or a procedure, which is why the register is the
  subject.
- The month is in the subject so that each month's reports have key images of
  their own. A report from May cannot count in June, and the key images of a
  member who reports the same entry two months running do not link the two.
- The identifier format accepts any string, so the verifier pins the expected
  subject for the entry and month it asks about.

## What to publish

- Nothing until the threshold of staff have reported the entry for the month.
- Then a kind 30385 assertion from `aggregateIdentifierContributions`, with the
  subject in `d`, `1984` in `k`, `veil-agg` set to `median`, and `rank` equal to
  the median severity.
- Hand it to the safety committee, or keep it on the organisation's own relay.
  The subject names the site.
- The profile's freshness window is five minutes (`maxAgeSeconds: 300`), so an
  assertion goes stale five minutes after its `created_at`. The collector publishes
  it again while the entry is open, or the committee passes a longer
  `maxAgeSeconds`. Set each publication's NIP-40 `expiration` shortly after the
  next is due, so an assertion the collector stops publishing stops verifying
  whatever window a verifier uses. That bounds its life only while the
  collector is named in `acceptedPublishers`: the circle does not sign the tag,
  so anyone else could strip it and sign the proof again.

## Implementation recipe

1. Publish the register, a no-blame policy, and the severity steps, and admit
   the staff roster into a circle with per-circle keys, well above the
   threshold.
2. A member of staff who sees a hazard or has a near miss contributes
   `{ rank: <step> }` about the entry for the month, and sends it over a
   channel that does not show the collector who sent it.
3. When enough distinct members of staff have reported the entry, the collector
   aggregates the reports with contribution bounds of 0 to 75, required.
4. The safety committee verifies with `verifyUseCaseProfile`, pinning the
   expected subject, and sends someone to inspect, worst entries first.

## Worked example

<!-- use-case-example: hazard-near-miss-reports -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, `d` equal to the entry and month the committee asked about, and
  `k` equal to `1984`.
- `veil-agg` is `median`, every report is from 0 to 75, and `rank` matches the
  recomputed median.
- The ring is the accepted staff circle and the count meets the threshold.
- The assertion came from the collector's key and has not expired.

## What surfaced reports prove

- At least the threshold of distinct members of staff each reported a hazard at
  that entry for that month, each counted once.
- The published rank is the median of the severities they signed.
- Proof v2 binds each report to kind 30385, the `1984` namespace, and the entry
  and month.

It does not show the hazard exists, how serious it is, or who or what caused
it. The count is a floor, not a total: a publisher can leave reports out, which
can also move the median.

## What not to claim

- Do not claim an entry with no reports is safe. A member of staff who saw
  nothing does not sign, and reports below the threshold are never published.
- Do not claim each severity is hidden. Every value is public, so in a small
  roster a step nobody else chose can point to its reporter. The profile's
  bounds check only the range, so the collector refuses any value but 0, 25,
  50 or 75. With an even number of reports the median can fall between two
  steps: 75, 50, 25 and 0 publish 38.
- Do not claim the reports are independent. Staff can agree among themselves,
  and the collector sees each report before anything is published.
- Do not claim the proof hides who reported when every member of the ring has
  reported. Then every member is known to have done so.
- Do not claim the collector cannot know who reported. A collector that can see
  who sends each report knows who signed it.
- Do not claim a report can be withdrawn, or that anyone can find who made one
  from the proof. Only whoever holds a member's key can find that member's
  reports, and a member who made none can be pressed to show it.

## Brigading inside the circle

As few members of staff as the threshold can surface an entry, or push its
median towards worse, to make a point about a colleague or a manager, and the
proof cannot tell. Key images stop a member reporting the same entry twice in a
month, not a member reporting many entries. Set the threshold against the size
of the roster, inspect before relying on the severity, and keep the response
about the hazard.

## Appeal

A hazard report is about a place, a machine, or a procedure, not a person, so
the appeal is a fresh inspection: whoever is responsible for the entry asks the
committee to look again, and the committee records what it found. The reports
cannot be opened to find who made them. Once the entry is dealt with, the
collector stops republishing the assertion, and the next month's reports start
from nothing.

## Failure handling

- Reject an assertion for another entry, another month, another `k`, an
  unknown circle, an aggregate other than `median`, or a report above 75.
- Treat a severe median as a reason to inspect at once, and let the site's own
  safety rules decide whether work stops.
- If a member's key is seized or leaks, rotate the circle. Whoever holds that
  key can find the reports made with it.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| Reports are used to find and blame whoever made them. | Publish a no-blame policy, keep line managers out of the collector role, and use per-circle keys and a roster wider than one shift. |
| A severity step can point to its reporter. | Have the collector refuse any value but the four steps, as the bounds check only the range, and use a roster large enough that each step has company. |
| The identifier format accepts any string. | Build the subject from the register and the month, and pin the expected subject. |
| The subject names the site. | Keep the assertion on the organisation's own relay, or hand it to the safety committee. |
| The collector sees each report before the threshold, and a collector that sees who sends a report knows who signed it. | Choose a collector the staff trust, collect over a channel that does not show who sent each report, keep no record of senders, and publish nothing below the threshold. |
| Reports from every member of the ring show that every member reported. | Keep the ring well above the threshold. |
| An assertion goes stale five minutes after its `created_at`. | Publish it again while the entry is open, or pass a longer `maxAgeSeconds`. |

## Policy choices

- What goes on the register, and who keeps it current?
- How many reports surface an entry, and which step means work stops at once?
- Who collects reports, and who sees them first?
- How long does an assertion stay fresh?
- How are inspections and their outcomes recorded?
