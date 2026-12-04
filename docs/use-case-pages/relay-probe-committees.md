# Relay reachability probe committees

Use this when independent probe nodes check whether a relay answers, and a
client or a relay list should read one median from several probes rather than
trust a single monitor. The proof shows how many distinct probe keys of the
committee gave a reading for the relay in that hour. It does not show which
probe gave which reading, except to a party that knows the facts behind a
reading, as the relay itself may.

## Fit

- Status: supported today, for Nostr relays.
- NIP-85 kind: 30385 identifier assertion.
- Subject: `probe:<UTC hour>:<relay subject>`, for example
  `probe:2026-05-05T15:relay:wss://relay.example.com`.
- Canonical helper: `canonicalRelaySubject`, for the relay part.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions`, which takes the median by default.
- Proof version: v2.
- Metric: `rank` as the share of a probe's checks in the hour that the relay
  answered, in coarse steps: 100 every check, 75 at least three in four, 50 at
  least half, 25 at least one, 0 none. The profile does not check the steps,
  so the collector refuses any other value, and with an even number of
  readings the median can fall between two steps: 100, 100, 75 and 75 publish
  88. Refuse a contribution that carries any other metric when collecting. The
  profile verifier refuses an assertion that holds one, as it refuses any signed
  metric the profile does not list unless the deployment policy names it in
  `metricPolicies`.
- Threshold: three distinct probe keys, read from `distinctSigners`. The profile
  requires `rank` of every contribution, so each key counted gave a reading, and
  a key that gives none fails the proof. That holds under a bundle whose stored
  profile requires `rank`, as a bundle keeps the profile it was issued with, so
  reissue one signed before the profile required it. A deployment that sets its
  own `contributionBounds` entry for `rank` must keep `required: true` in it, as
  the entry replaces the profile's bound. A deployment that wants more readings
  sets a higher `minDistinctSigners` in its policy.

NIP-66 has relay monitors publish what they find by probing a relay, and asks
clients not to trust a single source. A committee gives a client several
readings in one assertion: the number of distinct probes that gave one, and
their median, which one extreme reading does not decide.

The `k` value is `10166`, NIP-66's kind for a relay monitor announcement, in
which a monitor states the checks it runs and how often it publishes what it
finds. Here it is a nostr-veil profile namespace, not a NIP-73 type: NIP-73 has
no type for a relay and an hour.

Probe nodes are machines, so the committee is only as good as the rule that
admits their keys. A probe key costs nothing to mint, and distinct keys are not
distinct operators or networks: probes run by one operator, or in one data
centre, see the same faults. The curator admits one key per probe operator and
publishes which operators the committee covers.

For a relay that volunteers cannot reach from one network on a day, see
[censorship and outage sightings](./censorship-outage-sightings.md). For a
relay's general standing, see
[relay and service reputation](./relay-service-reputation.md).

## Who can see what

- The ring is public. Anyone who sees the assertion sees every probe key in
  `veil-ring`.
- Every reading is public. A relay that can tell the probes apart, by their
  addresses or the times they connect, knows which checks it failed, and can
  match a low reading to its probe. Coarse steps hide a reading only from those
  who do not know when the relay failed and for whom.
- Readings from every key in the ring show that each probe took part, and a
  collector that can see who sent each reading knows who gave it.
- The relay sees every probe's connections, so it can answer probes and fail
  other clients. The proof cannot show what ordinary clients saw.

## Subject design

- Build the subject from the UTC hour as `YYYY-MM-DDTHH`, then the relay from
  `canonicalRelaySubject`. Use the helper rather than writing the relay part by
  hand. It trims spaces, strips a leading `relay:`, lower-cases the scheme and
  the host, drops a host's trailing dot, a default port, and a fragment, writes
  a non-ASCII host in its `xn--` form, and drops the slashes a path ends in
  where no query follows. The rest goes through the URL parser, which resolves
  `..` and percent-encodes spaces but keeps the path's case, its other escapes,
  any user name and password, and an empty `?`, so copy the path and the query
  from the relay's URL as clients use it.
- The hour is in the subject, so it is signed with each reading, and each
  hour's readings have key images of their own: a probe counts once per relay
  and hour, and a reading cannot be republished as another hour's.
- The identifier format accepts any string, so the verifier pins the expected
  subject for the relay and hour it asks about.
- The proof does not say which check the probes ran. Publish the check, such
  as opening a WebSocket, sending a `REQ`, and receiving `EOSE` within a
  timeout, with how often each probe runs it, and name it in the circle
  manifest's `purpose`, which a verifier reads from the signed deployment
  bundle. When the check changes, enrol new probe keys and accept only the ring
  enrolled for the check in force.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the committee probe keys that no other circle uses, and
  name its publisher in the deployment policy's `acceptedPublishers`.

## What to publish

- After the hour, once the threshold of probes have given readings, a kind
  30385 assertion from `aggregateIdentifierContributions`, with the subject in
  `d`, `10166` in `k`, `veil-agg` set to `median`, and `rank` equal to the
  median reading.
- Publish under a key used for this profile only. A NIP-85 assertion is
  addressed by its kind, its publisher, and its `d` tag, not its `k`.
- The profile allows 300 seconds after `created_at`, so a reading goes stale
  five minutes after it is published. A client that reads past hours passes a
  longer `maxAgeSeconds`, such as a day. A NIP-40 `expiration` bounds an
  assertion's life only while its publisher is named in `acceptedPublishers`:
  the circle does not sign the tag, so anyone else could strip it and sign the
  proof again.

## Implementation recipe

1. The curator publishes the check, its timeout, how often each probe runs it,
   and the steps. It admits one key per probe operator, and no probe run by the
   operator of a relay the committee measures, and keeps the ring well above
   the threshold.
2. Each probe runs its checks through the hour as an ordinary client would,
   from addresses the committee does not publish and at varied times, then
   contributes `{ rank: <step> }` about the hour's subject, over a channel that
   does not show the collector who sent it.
3. Once the threshold of probes have reported, the collector aggregates the
   readings with proof v2 and publishes the median.
4. A client builds the subject for the relay and hour it cares about, verifies
   the assertion under its deployment policy, and reads the median beside its
   own connection checks.

## Worked example

<!-- use-case-example: relay-probe-committees -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, `d` equal to the relay and hour being checked, and `k` equal to
  `10166`.
- `veil-agg` is `median`, and `rank` matches the recomputed median.
- The ring is the accepted committee, enrolled for the check in force, and
  `distinctSigners` meets the threshold.
- The assertion came from the publisher named in `acceptedPublishers`, has not
  expired, and is fresh under the deployment policy's window.

## What this proves

- At least the threshold of distinct probe keys of the accepted committee each
  gave a reading for the relay in that hour, each counted once.
- The published `rank` is the median of the readings they signed.
- Proof v2 binds each reading to kind 30385, the `10166` namespace, and the
  relay and hour.

It does not show what ordinary clients saw, why a check failed, or that the
probes are independent. The count is a floor, not a total: a publisher can
leave readings out, which can also move the median.

## What not to claim

- Do not claim the relay answers everyone, or no one. Probes see the relay
  from where they sit, and a relay can treat probes better than other clients.
- Do not claim the probes are independent. Distinct keys are not distinct
  operators or networks.
- Do not claim the proof hides from the relay which probe gave a reading. A
  relay that can tell the probes apart knows which checks it failed.
- Do not claim nobody can learn which probes took part. Readings from every key
  in the ring show that each did, and a collector that knows who sent each
  reading knows who gave it.
- Do not claim a relay with no assertion for an hour was down. Fewer probes
  than the threshold may have reported.

## Failure handling

- Reject an assertion for another relay or hour, under another `k`, from an
  unknown ring or one enrolled for another check, below the threshold, with an
  aggregate other than `median`, or from a publisher not in
  `acceptedPublishers`.
- Treat a low median as a reason to try other relays, not as a finding about
  the relay's operator.
- If a probe's key leaks, rotate the committee: whoever holds the key can sign
  readings with it.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A relay can recognise probes and treat them better, or match a low reading to the probe it failed. | Check as an ordinary client would, from addresses the committee does not publish and at varied times, and compare the median with what clients report. |
| The proof does not say which check the probes ran. | Publish the check and name it in the circle manifest's `purpose`. Enrol new probe keys when it changes, and accept only the ring enrolled for the check in force. |
| A reading between the steps can point to its probe, and the profile does not check the steps. | Have the collector refuse any value but 0, 25, 50, 75 or 100. |
| A probe key costs nothing to mint, and distinct keys are not distinct operators. | Admit one key per probe operator under a published rule, and publish which operators the committee covers. |
| A relay's operator can run a probe that measures their own relay. | Admit no probe run by the operator of a relay the committee measures. |
| Readings from every key show who took part, and a collector who sees each sender learns who gave each reading. | Keep the ring well above the threshold, and collect readings over a channel that does not show the sender. |
| The identifier format accepts any string. | Build the subject from the hour and `canonicalRelaySubject`, and pin the expected subject. |
| A reading goes stale five minutes after its `created_at`. | Pass a longer `maxAgeSeconds` where readings should persist, and pin the publisher in `acceptedPublishers`. |
| A proof does not say which profile it was made for. | Give the committee probe keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- Which check, timeout, and frequency does the committee use?
- Who curates the committee, and which probe operators does it cover?
- How many readings make an hour's median worth showing?
- How long do past hours stay readable?
