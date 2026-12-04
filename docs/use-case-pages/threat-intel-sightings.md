# Threat-intelligence sightings

Use this when member organisations of a sharing group want to say that a file,
named by its SHA-256, turned up in their systems on a given day, and want the
sighting to surface only once several members have seen it, without the proof
showing which members were hit. A sighting admits that a member was targeted,
and is often made by a detection system rather than a person, so read who can
see what first.

## Fit

- Status: supported today, for files named by their SHA-256.
- NIP-85 kind: 30385 identifier assertion.
- Subject: `sighting:<UTC date>:sha256:<digest>`, for example
  `sighting:2026-05-05:sha256:<64 lower-case hex characters>`.
- Canonical helper: none. Build the subject as below.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `reaction_cnt` as a sighting. A member that found the file in its
  systems contributes exactly 1, so the published value is the number of
  sightings and equals `distinctSigners`. Every sighting has the same value, so
  no value of the metric can single out a member. Refuse a contribution that
  carries any other metric when collecting. The profile verifier refuses an
  assertion that holds one, as it refuses any signed metric the profile does not
  list unless the deployment policy names it in `metricPolicies`.
- Threshold: three distinct members, read from `distinctSigners`.

The `k` value is `1063`, NIP-94's kind for file metadata, which names a file by
the SHA-256 in its `x` tag. Here it is a nostr-veil profile namespace, not a
NIP-73 type: NIP-73 has no type for a file hash.

The profile names files only. A domain, an address, or a URL can belong to a
victim whose systems were taken over, and naming one in a sighting can harm
its owner. Share those through the group's own channels. A file can name a
victim too, so before sighting a file, check that it does not name or single
out one organisation, such as a lure built with a member's name or a document
taken from one, and share such a file through the group's own channels.

A member's key may be held by a detection system, so a sighting can be made
without a person deciding, and a faulty or compromised system can sight
harmless files. Keep each member's key in its sharing gateway rather than on
every sensor, and have an analyst or a written rule decide what it sights. A
member key costs nothing to mint, so the curator admits one key per member
organisation, and distinct keys are not independent sightings: members whose
systems use one vendor's detections can each sight a file because that vendor
flagged it.

## Who can see what

- The ring is public. Anyone who sees the assertion sees every member key in
  `veil-ring`, and a key that can be tied to an organisation shows that it is
  in the group.
- The attacker knows whom it sent the file to. A count tells it how many of
  those members have found the file, and where it sent the file to no more
  members than the count, which of them. A published sighting also tells it
  that its file has been found.
- A file can name the member it was made for: a lure built with the member's
  name, a document taken from the member, or a sample prepared for one target.
  Anyone who holds the file can read that, including anyone who later fetches
  it by its hash from a scanning service that keeps a copy. The threshold does
  not cover it: the collector sees every sighting below the threshold, and a
  lure that impersonates one member surfaces once enough of the members it
  reaches sight it, and names that member.
- A count equal to the size of the ring shows that every member sighted the
  file, and a collector that can see who sent a sighting knows who signed it.
- Whoever holds a member's key can find every sighting made with it from the
  key images.

## Subject design

- Build the subject from the UTC date as `YYYY-MM-DD`, then `sha256:` and the
  SHA-256 of the file exactly as found, as 64 lower-case hex characters. A
  repacked or changed file has another digest, so a count covers one exact
  file. Every member must write the same string, or the sightings do not add
  up.
- The date is in the subject, so it is signed with each sighting, and each
  day's sightings have key images of their own: a member counts once per file
  and day, and a sighting cannot be republished as another day's. A member can
  sight the same file every day, so never add counts across days.
- The identifier format accepts any string, so the verifier pins the expected
  subject for the file and day it asks about.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give each member a key that no other circle uses, such as a
  per-circle key derived with nsec-tree, held in its sharing gateway, and name
  the collector in the deployment policy's `acceptedPublishers`.

## What to publish

- Nothing until the threshold of members have sighted the file that day.
- Then a kind 30385 assertion from `aggregateIdentifierContributions`, with the
  subject in `d`, `1063` in `k`, `veil-agg` set to `sum`, and `reaction_cnt`
  equal to the number of sightings.
- Keep it on the group's own relay or channel, and publish it more widely only
  once the file is publicly known.
- Publish under a key used for this profile only, named in the deployment
  policy's `acceptedPublishers`.
- The profile's freshness window is five minutes (`maxAgeSeconds: 300`), so a
  count goes stale five minutes after its `created_at`. The collector publishes
  it again through the day, or a member that reads it later passes a longer
  `maxAgeSeconds`. Set each publication's NIP-40 `expiration` shortly after the
  next is due, so a count the collector stops publishing stops verifying
  whatever window a verifier uses. That bounds its life only while the
  collector is named in `acceptedPublishers`: the circle does not sign the tag,
  so anyone else could strip it and sign the proof again.

## Implementation recipe

1. The curator admits one key per member organisation, a key that no other
   circle uses, such as a per-circle key derived with nsec-tree, held in the
   member's sharing gateway, and keeps the ring well above the threshold.
2. A member that finds the file checks that it does not name or single out one
   organisation, then contributes `{ reaction_cnt: 1 }` about the day's
   subject, and sends it over a channel that does not show the collector who
   sent it.
3. When enough distinct members have sighted the file, the collector
   aggregates the sightings with `{ aggregate: 'sum' }` and contribution bounds
   of exactly 1, and posts the count to the group's own relay.
4. A member builds the subject for the file and day it cares about, verifies
   the count under its deployment policy, and raises the file's priority in its
   own detection and response.

## Worked example

The file and the keys in this example are stand-ins, which is why the example
can go to a public relay. A real group keeps its counts on its own relay.

<!-- use-case-example: threat-intel-sightings -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, `d` equal to the file and day being checked, and `k` equal to
  `1063`.
- `veil-agg` is `sum`, every sighting is exactly 1, and `reaction_cnt` matches
  the recomputed sum.
- The ring is the accepted group and the count meets the threshold.
- The assertion came from the collector's key and has not expired.

## What a surfaced count proves

- At least the threshold of distinct member keys each sighted the file on that
  day, each counted once.
- The published count matches the sightings they signed.
- Proof v2 binds each sighting to kind 30385, the `1063` namespace, and the
  file and day.

It does not show the file is malicious, who sent it, or that the members who
sighted it were harmed. The count is a floor, not a total: a publisher can
leave sightings out.

## What not to claim

- Do not claim the file is malicious. A sighting says a member found it.
- Do not claim the members found it independently. Members whose systems use
  one vendor's detections can each sight a file because that vendor flagged
  it.
- Do not claim a file with no count was not seen. A member that did not find it
  does not sign, and sightings below the threshold are never published.
- Do not claim the proof hides who sighted the file from the attacker. It
  knows whom it sent the file to.
- Do not claim a hash keeps a victim's name out of a sighting. A file can carry
  the name of the member it was made for.
- Do not claim the ring hides who is in the group, or that the proof hides who
  sighted the file when the count equals the size of the ring, or from a
  collector that can see who sent each sighting.
- Do not claim a sighting can be withdrawn, or that nobody can find who made
  one. Whoever holds a member's key can find its sightings.

## Brigading inside the group

As few members as the threshold can surface a harmless file, such as a rival's
software, and the proof cannot tell. Key images stop a member sighting the same
file twice on the same day, not a member sighting many files. Set the
threshold against the size of the group, check a surfaced file before acting
on it, and watch how often surfaced files prove harmless.

## Appeal

A software vendor whose file surfaces can ask the group to look again, with its
own evidence. The sightings cannot be opened to find who made them, so the
answer is an analysis of the file, not the names of members. Each day has its
own subject, so a disputed count does not carry over.

## Failure handling

- Reject an assertion for another file or day, under another `k`, from an
  unknown group, below the threshold, with an aggregate other than `sum`, with
  a sighting other than 1, or from a publisher not in `acceptedPublishers`.
- Treat a count as a reason to look for the file, not as a verdict on it.
- If a member's key is seized or leaks, rotate the group, and assume the
  sightings made with that key are known.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A published sighting tells the attacker that its file has been found, and the ring shows who is in the group. | Keep counts on the group's own relay or channel until the file is publicly known. |
| Naming a domain, an address, or a URL can harm a victim who owns it, and a file can name or single out one organisation. | Sight files by hash only. Before sighting a file, check that it does not name or single out one organisation, such as a lure built with a member's name or a document taken from one, and share such a file, and other indicators, through the group's own channels. |
| A detection system can sight harmless files without a person deciding. | Hold each member's key in its sharing gateway, and have an analyst or a written rule decide what it sights. |
| Sightings add up only where every member writes the same subject. | Build the subject from the date and the digest of the file as found, and pin the expected subject. |
| A member key costs nothing to mint, and members that share a vendor's detections are not independent. | Admit one key per member organisation under a published rule, and do not read the threshold as independent sightings. |
| A count equal to the size of the ring shows that every member sighted the file, and a collector that sees who sends a sighting knows who signed it. | Keep the ring well above the threshold, and collect sightings over a channel that does not show the sender. |
| A count goes stale five minutes after its `created_at`. | Publish it again through the day, or pass a longer `maxAgeSeconds`, and pin the collector in `acceptedPublishers`. |
| A proof does not say which profile it was made for. | Give each member a key that no other circle uses, such as a per-circle key derived with nsec-tree, held in its sharing gateway, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Which organisations may join, and who holds each member's key?
- How many sightings surface a file for a day?
- Where are counts kept, and when may they be published more widely?
- Who analyses a surfaced file, and how is a mistaken count handled?
