# Censorship and outage sightings

Use this when vetted volunteers inside a network want to report that a relay
cannot be reached from there on a given day, and want the report to surface
only once several of them have seen it, so that clients on that network can
try other relays. The volunteers may be in danger, so read who can see what
before anything else: the ring shows who the members are, and the proof hides
which members sighted the relay only while the ring is well above the count and
the collector cannot see who sent each sighting.

## Fit

- Status: supported today, for Nostr relays.
- NIP-85 kind: 30385 identifier assertion.
- Subject: `unreachable:<UTC date>:<network>:<relay subject>`, for example
  `unreachable:2026-05-05:as64500:relay:wss://relay.example.com`.
- Canonical helper: `canonicalRelaySubject`, for the relay part.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `reaction_cnt` as a sighting. A volunteer who could not reach the
  relay contributes exactly 1, so the published value is the number of
  sightings and equals `distinctSigners`. Every sighting has the same value, so
  no value of the metric can single out a volunteer. Refuse a contribution that
  carries any other metric when collecting. The profile verifier refuses an
  assertion that holds one, as it refuses any signed metric the profile does not
  list unless the deployment policy names it in `metricPolicies`.

The `k` value is `30166`, NIP-66's kind for relay discovery, which relay
monitors publish to say whether a relay answers. Here it is a nostr-veil
profile namespace, not a NIP-73 type. Proof v2 binds it, and no other built-in
profile uses it.

For a relay's general standing, use
[relay and service reputation](./relay-service-reputation.md). This profile
records one thing: that a relay could not be reached from one network on one
day.

## Who can see what

- The ring is public. Anyone who sees the assertion sees every member key in
  `veil-ring`, and a key that can be tied to a person shows that the person is
  in the circle. The proof never hides who the members are.
- The proof hides which members sighted the relay only while the ring is well
  above the count. A count equal to the size of the ring shows that every
  member sighted it.
- The subject names the network. Together with the ring, it suggests that some
  members can see that network.
- Sending a sighting is the main exposure. The network, the collector, and
  anyone watching the connection can see where and when a sighting was sent,
  and a collector that can see who sent a sighting knows who signed it.
- A seized device or key gives away its holder's sightings, because the key
  image ties each one to the key. A member who sent none can be pressed to
  prove it, and a member who cannot is singled out.

## Subject design

- Build the subject from the UTC date as `YYYY-MM-DD`, the network, and the
  relay from `canonicalRelaySubject`, in that order. Agree the form of the
  network before anyone reports: a lower-case AS number such as `as64500`, or an
  ISO 3166 country code, in upper case as NIP-73 writes it.
- The date is in the subject, so it is signed with each sighting. The
  signatures carry no time of their own, and without the date an old sighting
  could be republished as today's.
- The network is in the subject so that sightings from different networks are
  counted apart.
- The identifier format accepts any string, so the verifier pins the expected
  subject for the relay, network, and day it asks about.

## What to publish

- Nothing until the threshold of volunteers have sighted the relay from the
  network that day.
- Then a kind 30385 assertion from `aggregateIdentifierContributions`, with the
  subject in `d`, `30166` in `k`, `veil-agg` set to `sum`, and `reaction_cnt`
  equal to the number of sightings.
- Keep it off public relays unless every member has accepted what a public ring
  exposes. A channel the volunteers' network cannot read is safer.
- The profile's freshness window is five minutes (`maxAgeSeconds: 300`), so a
  count goes stale five minutes after its `created_at`. The collector publishes it
  again through the day, or a client or monitor that reads it later passes a
  longer `maxAgeSeconds`. Set each publication's NIP-40 `expiration` shortly
  after the next is due, so a count the collector stops publishing stops
  verifying whatever window a verifier uses. That bounds its life only while
  the collector is named in `acceptedPublishers`: the circle does not sign the
  tag, so anyone else could strip it and sign the proof again.

## Implementation recipe

1. Enrol each volunteer with a per-circle key used for nothing else, keep the
   ring well above the threshold, and prefer a circle that spans many networks,
   so the ring does not say who is where.
2. A volunteer who cannot reach the relay contributes `{ reaction_cnt: 1 }`
   about the day's subject, and sends it over Tor or another channel that shows
   neither the network nor the collector who sent it, at no fixed time.
3. When enough distinct volunteers have sighted the relay, the collector
   aggregates the sightings with `{ aggregate: 'sum' }` and contribution bounds
   of exactly 1.
4. A client or a relay monitor builds the subject for the relay, network, and
   day it cares about, verifies with `verifyUseCaseProfile`, and compares the
   count with sightings from other networks before calling it censorship.

## Worked example

The relay and the network in this example are stand-ins, which is why the
example can go to a public relay. A real circle decides where its counts go.

<!-- use-case-example: censorship-outage-sightings -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, `d` equal to the relay, network, and day being checked, and `k`
  equal to `30166`.
- `veil-agg` is `sum`, every sighting is exactly 1, and `reaction_cnt` matches
  the recomputed sum.
- The ring is the accepted circle and the count meets the threshold.
- The assertion came from the collector's key and has not expired.

## What a surfaced count proves

- At least the threshold of distinct members each reported the relay
  unreachable from that network on that day, each counted once.
- The published count matches the signed sightings.
- Proof v2 binds each sighting to kind 30385, the `30166` namespace, and the
  relay, network, and day.

It does not show the relay was blocked rather than down, who blocked it, or
that everyone on the network was affected. The count is a floor, not a total: a
publisher can leave sightings out.

## What not to claim

- Do not claim the ring hides who is in the circle. It lists every member key.
- Do not claim the proof hides who sighted the relay when the count equals the
  size of the ring, or from a collector that can see who sent each sighting.
- Do not claim the network blocked the relay. A relay that is down for everyone
  cannot be reached from any network.
- Do not claim the relay is reachable where there is no count. A volunteer who
  reached it does not sign, and sightings below the threshold are never
  published.
- Do not claim the sightings are independent. Volunteers can coordinate, and
  the collector sees each sighting before the count is published.
- Do not claim a sighting can be withdrawn, or that anyone can find who made
  one without that member's key.

## Brigading inside the circle

As few volunteers as the threshold can report a relay they dislike, and the
proof cannot tell. Key images stop a volunteer sighting the same relay from the same
network twice on the same day, not a volunteer reporting many relays. Compare counts across networks
and with relay monitors, and vet volunteers before admitting them.

## Appeal

A relay operator who disputes a count can point to their own logs and to relay
monitors on that network. The proof cannot be opened, so the answer is more
evidence, not the names of volunteers. Each day has its own subject, so a
disputed count does not carry over: if the relay answers the next day, no count
surfaces for that day.

## Failure handling

- Reject an assertion for another relay, network, or day, under another `k`,
  from an unknown circle, below the threshold, or with an aggregate other than
  `sum`.
- Treat a count as a reason to try other relays, not as proof of censorship.
- If a member's device or key is seized, rotate the circle at once, and assume
  the sightings made with that key are known.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| The ring is public and lists every member key. | Enrol per-circle keys used for nothing else, admit only volunteers who accept that exposure, prefer a circle that spans many networks, and keep the assertion off public relays unless the circle has accepted the risk. |
| Sending a sighting exposes the volunteer, and a collector that sees who sends a sighting knows who signed it. | Take sightings over Tor or another channel that shows neither the network nor the collector who sent them, batch them, keep no record of where they came from, and never ask for them at a fixed time. |
| A count equal to the size of the ring shows that every member sighted the relay. | Keep the ring well above the threshold. |
| A count goes stale five minutes after its `created_at`. | Publish it again through the day, or pass a longer `maxAgeSeconds`. |
| A seized key gives away its holder's sightings. | Rotate per-circle keys often and destroy the old ones. |
| A relay that is down looks like a block. | Compare with sightings from other networks and with relay monitors. |
| The identifier format accepts any string. | Build the subject from the day, the network, and `canonicalRelaySubject`, and pin the expected subject. |

## Policy choices

- Who vets volunteers, and what must each accept before joining?
- Which form of network does the circle use: AS numbers or country codes?
- How many sightings surface a count for one network and day?
- Where is the count published, who can read it, and how long does it stay
  fresh?
