# Road hazard reports from vehicles and sensors

Use this when enrolled vehicles or roadside sensors report a hazard on a
stretch of road, such as ice, flooding, or debris, and a navigation app should
warn about it only once several distinct reporters have detected it in the
same hour. A report shows where a vehicle was, so read who can see what first:
the ring lists every enrolled key, and the proof hides which of them reported
only while the ring is well above the count and the collector cannot see who
sent each report.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion.
- Subject: `road:<cell>:<category>:<UTC hour>`, for example
  `road:gcpvj0e:ice:2026-05-05T16`.
- Canonical helper: none. Build the subject as below.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `reaction_cnt` as a report. A vehicle or a sensor that detects the
  hazard contributes exactly 1, so the published value is the number of reports
  and equals `distinctSigners`. Every report has the same value, so no value of
  the metric can single out a reporter. Refuse a contribution that carries any
  other metric when collecting. The profile verifier refuses an assertion that
  holds one, as it refuses any signed metric the profile does not list unless
  the deployment policy names it in `metricPolicies`.
- Threshold: three distinct keys, read from `distinctSigners`.

The `k` value is `40003`, a nostr-veil profile namespace from its block of
40000 upwards, with no meaning outside this profile. No kind for road reports
is in the NIPs registry, and a NIP-73 `geo` identifier names a geohash, with no
room for the category or the hour.

Vehicles and sensors are machines, so the count is only as good as the rule
that admits their keys. A vehicle key costs nothing to mint, and distinct keys
are not distinct vehicles: one car with two keys counts twice. The curator
enrols one key per vehicle or sensor, kept in its own hardware where it can be,
and publishes the rule.

## Who can see what

- The ring is public. Anyone who sees the assertion sees every enrolled key in
  `veil-ring`, and a key that can be tied to a driver shows that the driver is
  enrolled.
- The subject names a place and an hour. Together with the ring, it shows that
  some members were in that cell in that hour, and a count equal to the size of
  the ring shows that every member was.
- Sending a report is the main exposure. The collector, and anyone watching
  the network, can see where and when a report was sent, and a collector that
  can see who sent a report knows who signed it.
- Whoever holds a vehicle's key can find every cell and hour it reported from
  the key images. A seized key gives away its holder's trail.

## Subject design

- Build the cell from the hazard's position, not the vehicle's: the geohash at
  precision 7, about 150 metres from north to south, in lower case. Agree the
  precision before anyone reports. Every reporter must write the same string,
  or the reports do not add up.
- The category comes from a fixed list the circle publishes, such as `ice`,
  `flood`, or `debris`, in lower case.
- The hour is the UTC hour of the detection, as `YYYY-MM-DDTHH`. Each hour's
  reports have key images of their own, so a vehicle counts once per cell,
  category, and hour, and a report from one hour cannot count in the next.
- A hazard near the edge of a cell or an hour splits its reports, and one
  vehicle can report it in each cell and each hour. Read each cell and hour on
  its own count, and never add counts across cells or hours.
- The identifier format accepts any string, so the verifier pins the expected
  subject for the cell, category, and hour it asks about.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give each vehicle or sensor a key that no other circle uses,
  and name the collector in the deployment policy's `acceptedPublishers`.

## What to publish

- Nothing until the threshold of keys have reported the hazard in the cell for
  the hour.
- Publish counts on a fixed schedule, not the moment the threshold is reached:
  a count published the moment it reaches the threshold shows when the last
  reporter passed the hazard.
- Then a kind 30385 assertion from `aggregateIdentifierContributions`, with the
  subject in `d`, `40003` in `k`, `veil-agg` set to `sum`, and `reaction_cnt`
  equal to the number of reports.
- Publish under a key used for this profile only, named in the deployment
  policy's `acceptedPublishers`.
- The profile's freshness window is five minutes (`maxAgeSeconds: 300`), so a
  count goes stale five minutes after its `created_at`. The collector publishes
  it again while the hazard stands, or an app passes a longer `maxAgeSeconds`.
  Set each publication's NIP-40 `expiration` shortly after the next is due, so
  a count the collector stops publishing stops verifying whatever window an app
  uses. That bounds its life only while the collector is named in
  `acceptedPublishers`: the circle does not sign the tag, so anyone else could
  strip it and sign the proof again.

## Implementation recipe

1. The curator publishes the enrolment rule, the categories, and the
   precision, enrols one key per vehicle or sensor, and keeps the ring well
   above the threshold.
2. A vehicle or a sensor that detects a hazard contributes
   `{ reaction_cnt: 1 }` about the cell, category, and hour, and sends it over
   a channel that shows neither the network nor the collector who sent it.
3. When enough distinct keys have reported, the collector aggregates the
   reports with `{ aggregate: 'sum' }` and contribution bounds of exactly 1,
   and publishes the count at its next scheduled time.
4. An app builds the subject for the cell and hour ahead of a driver, verifies
   the assertion under its deployment policy, and warns the driver.

## Worked example

The cell, the category, and the keys in this example are stand-ins, which is
why the example can go to a public relay. A real circle decides where its
counts go.

<!-- use-case-example: vehicle-sensor-hazard-reports -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, `d` equal to the cell, category, and hour being checked, and `k`
  equal to `40003`.
- `veil-agg` is `sum`, every report is exactly 1, and `reaction_cnt` matches
  the recomputed sum.
- The ring is the accepted circle and the count meets the threshold.
- The assertion came from the collector's key and has not expired.

## What surfaced reports prove

- At least the threshold of distinct enrolled keys each reported the category
  of hazard in that cell for that hour, each counted once.
- The published count matches the reports they signed.
- Proof v2 binds each report to kind 30385, the `40003` namespace, and the
  cell, category, and hour.

It does not show the hazard is there, where in the cell it is, or that it is
still there. The count is a floor, not a total: a publisher can leave reports
out.

## What not to claim

- Do not claim the hazard is there, or still there. A count is what enrolled
  keys reported.
- Do not claim a road with no count is clear. A vehicle that saw nothing does
  not sign, reports below the threshold are never published, and a split
  hazard can fall short in each cell.
- Do not claim the reports come from distinct vehicles, or are independent.
  Distinct keys are not distinct vehicles, and vehicles in one convoy see the
  same thing.
- Do not claim the ring hides who is enrolled. It lists every enrolled key.
- Do not claim the proof hides who reported when the count equals the size of
  the ring, or from a collector that can see who sent each report.
- Do not claim a report can be withdrawn, or that nobody can find who made
  one. Whoever holds a vehicle's key can find its reports.

## Brigading inside the circle

As few keys as the threshold can surface a false hazard, for example to send
traffic another way, and the proof cannot tell. Key images stop a key reporting
the same cell, category, and hour twice, not a key reporting many cells. Set
the threshold against the size of the circle, compare counts with roadside
sensors and the road authority, and watch how often each cell surfaces.

## Appeal

A road hazard report is about a place, not a person, so the answer to a
disputed count is a fresh look: the road authority checks the cell and records
what it found. Each hour has its own subject, so a count does not carry over:
if no one reports the hazard the next hour, no count surfaces for it.

## Failure handling

- Reject an assertion for another cell, category, or hour, under another `k`,
  from an unknown circle, below the threshold, with an aggregate other than
  `sum`, with a report other than 1, or from a publisher not in
  `acceptedPublishers`.
- Treat a count as a reason to warn drivers and to ask the road authority to
  check, not to close a road.
- If a vehicle's key is seized or leaks, rotate the circle, and assume the
  reports made with that key are known.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| Reports add up only where every reporter writes the same subject. | Build the cell from the hazard's position at a precision the circle publishes, use the published categories, and pin the expected subject. |
| A hazard near the edge of a cell or an hour splits its reports, and one vehicle can report in each. | Read each cell and hour on its own count, and never add counts across them. |
| Sending a report shows where the vehicle was, and a seized key gives away its trail. | Send reports over a channel that shows neither the network nor the collector who sent them, and keep per-circle keys in the vehicle's or sensor's own hardware, rotated often. |
| A count published the moment it reaches the threshold shows when the last reporter passed the hazard. | Publish counts on a fixed schedule, not the moment the threshold is reached. |
| A vehicle key costs nothing to mint, and distinct keys are not distinct vehicles. | Enrol one key per vehicle or sensor under a published rule, and do not read the threshold as independent sightings. |
| A count equal to the size of the ring shows that every member was in the cell. | Keep the ring well above the threshold. |
| A count goes stale five minutes after its `created_at`. | Publish it again while the hazard stands, or pass a longer `maxAgeSeconds`, and pin the collector in `acceptedPublishers`. |

## Policy choices

- Who enrols vehicles and sensors, and what must each accept before joining?
- Which categories, and which geohash precision, does the circle use?
- How many reports surface a hazard in a cell for an hour?
- Where are counts published, and how long do they stay fresh?
