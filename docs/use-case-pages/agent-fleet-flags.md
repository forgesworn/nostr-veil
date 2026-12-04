# Agent fleet flags

Use this when an operator runs a fleet of agent instances that each check
events against rules the operator publishes, such as a relay's or a
community's content rules, and the operator wants to publish a flag on an event
only once several instances have raised it, without the flag showing which
instances did. One instance that is wrong, or misled by what it reads, cannot
surface a flag alone. The quorum guards against one instance's fault, not an
event that misleads every instance alike: vary the model, the prompt, or what
each instance reads. To anyone outside the operator, the count is the
operator's own statement: the operator provisions every key in the ring.

## Fit

- Status: supported today.
- NIP-85 kind: 30383 event assertion.
- Subject: the id of the flagged event, in `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helpers: `contributeEventAssertion`, then `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `reaction_cnt` as a flag. An instance that finds the event breaks the
  rules contributes exactly 1, so the published value is the number of flags
  and equals `distinctSigners`. Every flag has the same value, so no value of
  the metric can single out an instance. Refuse a contribution that carries any
  other metric when collecting. The profile verifier refuses an assertion that
  holds one, as it refuses any signed metric the profile does not list unless
  the deployment policy names it in `metricPolicies`.
- Threshold: three distinct keys, read from `distinctSigners`.

A circle of agent keys proves nothing about Sybil resistance, and this one is
no exception. It is the operator's ring, admitted by the operator, and to
anyone outside the operator its count is the operator's own statement. The
profile serves the operator's own quorum, and the clients and relays that
already follow the operator's flags. Where each key's attestation names a distinct device,
attested keys show how many devices hold the ring's keys, not that the operator did not direct them, so the
count stays the operator's statement. Where outsiders rely on attestation,
publish it with the circle manifest so they can check it.

Where instances differ, in model, prompt, or the relays they read, the proof
does not tell an event's author which of them flagged it, and so which one to
work around. Where they are copies of one another, there is little to hide.

## Who can see what

- The ring is public. Anyone who sees the assertion sees every key in
  `veil-ring`, and so how many keys the fleet has.
- A count equal to the size of the ring shows that every key in the ring
  flagged the event.
- A collector that can see who sends each flag knows which instance raised it.
- Whoever holds an instance's key can find that instance's flags from the key
  images.

## Subject design

- Use kind 30383: the subject is one event, by its id. Canonicalise it with
  `canonicalEventSubject`, which lower-cases the id and checks it is 64 hex
  characters, and put it in both `d` and `e`.
- An event cannot change. An edit is a new event, and so a new subject, which
  stays unflagged until the fleet flags it.
- Flag events, not authors. A count about an author's key reads as a judgement
  of a person.
- Publish the rules the instances apply, and name them in the circle
  manifest's `purpose`, which a verifier reads from the signed deployment
  bundle. When the rules change, enrol new instance keys and accept only the
  ring enrolled for the rules in force.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the fleet keys that no other circle uses, and name its
  publisher in the deployment policy's `acceptedPublishers`.

## What to publish

- Nothing until the threshold of keys have flagged the event.
- Then a kind 30383 assertion from `aggregateEventContributions`, with the
  event id in `d` and `e`, `veil-agg` set to `sum`, and `reaction_cnt` equal to
  the number of flags.
- Publish under a key used for this profile only. A NIP-85 assertion is
  addressed by its kind, its publisher, and its `d` tag.
- The profile's freshness window is five minutes (`maxAgeSeconds: 300`), so a
  flag goes stale five minutes after its `created_at`. The collector publishes
  it again while it stands, or a client that follows the flags passes a longer
  `maxAgeSeconds`. Set each publication's NIP-40 `expiration` shortly after the
  next is due, so a flag the collector stops publishing stops verifying
  whatever window a verifier uses. That bounds its life only while the
  collector is named in `acceptedPublishers`: the circle does not sign the tag,
  so anyone else could strip it and sign the proof again.

## Implementation recipe

1. The operator publishes the rules and the threshold, gives each instance a
   key of its own that no other instance or the collector holds, and keeps the
   ring well above the threshold.
2. An instance that finds an event breaks the rules contributes
   `{ reaction_cnt: 1 }` about the event's id.
3. When enough distinct keys have flagged the event, the collector aggregates
   the flags with `{ aggregate: 'sum' }` and contribution bounds of exactly 1.
4. A client or a relay that follows the operator's flags verifies the
   assertion under its deployment policy, hides the event or queues it for
   review, and offers its author an appeal that a person decides.

## Worked example

The note in this example is a stand-in, which is why the example can go to a
public relay. A real operator decides where its flags go.

<!-- use-case-example: agent-fleet-flags -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30383, with `d` and `e` equal to the id of the event being checked.
- `veil-agg` is `sum`, every flag is exactly 1, and `reaction_cnt` matches the
  recomputed sum.
- The ring is the operator's accepted fleet ring and the count meets the
  threshold.
- The assertion came from the collector's key, named in `acceptedPublishers`,
  and has not expired.

## What a surfaced flag proves

- At least the threshold of distinct keys of the operator's fleet ring each
  flagged the event, each counted once.
- The published count matches the flags they signed.
- Proof v2 binds each flag to kind 30383 and the event's id.

It does not show the event breaks the rules, that the keys are held by
distinct instances, or that the instances judged independently. The count is a
floor, not a total: a publisher can leave flags out.

## What not to claim

- Do not claim the event breaks the rules, or anything about its author.
- Do not claim the flags came from distinct instances, or that the instances
  judged independently. The operator provisions every key, and instances can
  share a model, a prompt, and an input.
- Do not present the count to outsiders as more than the operator's own
  statement. Where each key's attestation names a distinct device,
  attested keys show how many devices hold the ring's keys, not that the operator did not direct them, so the count stays the
  operator's statement. Where outsiders rely on attestation, publish it with
  the circle manifest so they can check it.
- Do not claim an event with no flag is sound. An instance that finds nothing
  does not sign, and flags below the threshold are never published.
- Do not claim the proof hides which instances flagged an event when the count
  equals the size of the ring, or from a collector that can see who sent each
  flag.
- Do not claim an instance can withdraw its flag, or that nobody can find which
  instance raised one. Whoever holds an instance's key can find its flags.

## Brigading inside the fleet

As few keys as the threshold can surface a flag, and the proof cannot tell
whether they belong to separate instances. An operator, or a collector, that
holds instance keys can surface any flag it likes, and so can an operator that
directs its instances to flag an event. Key images stop a key
flagging the same event twice, not a key flagging many events. Keep instance
keys out of the collector's reach, watch how often flags surface, and review
a sample of flagged events by hand.

## Appeal

An author who disputes a flag asks the operator for review, and a person
decides. The proof cannot be opened to find which instances flagged the event,
so the review is of the event against the rules. To withdraw a flag, stop
republishing it and send a NIP-09 deletion request from the collector's key.
The last publication then stops verifying at its expiration.

## Failure handling

- Reject an assertion about another event id, from an unknown ring, below the
  threshold, with an aggregate other than `sum`, with a flag other than 1, or
  from a publisher not in `acceptedPublishers`.
- Treat a flag as a reason to hide the event or queue it for review, not to
  act against its author.
- If an instance's key leaks, rotate the fleet's keys: whoever holds the key
  can flag with it, and can find its flags.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| One instance that is wrong, or misled by what it reads, could flag events alone. | Give each instance a key of its own that no other instance or the collector holds, so a flag surfaces only at the threshold. The quorum guards against one instance's fault, not an event that misleads every instance alike: vary the model, the prompt, or what each instance reads. |
| Outsiders cannot tell a quorum of instances from one holder of many keys. | Present the count as the operator's own statement. Where each key's attestation names a distinct device, attested keys show how many devices hold the ring's keys, not that the operator did not direct them, so the count stays the operator's statement. Where outsiders rely on attestation, publish it with the circle manifest so they can check it. |
| The proof does not say which rules the instances applied. | Publish the rules and name them in the circle manifest's `purpose`. When the rules change, enrol new instance keys and accept only the ring enrolled for the rules in force. |
| A flag on an event can read as a judgement of its author. | Flag events rather than authors, and give authors an appeal that a person decides. |
| A count equal to the size of the ring shows that every key flagged, and a collector that sees who sends a flag knows which instance raised it. | Keep the ring well above the threshold, and collect flags over a channel that does not show the sender. |
| A flag goes stale five minutes after its `created_at`. | Publish it again while it stands, or pass a longer `maxAgeSeconds`, and pin the collector in `acceptedPublishers`. |
| A proof does not say which profile it was made for. | Give the fleet keys that no other circle uses, and publish under a key used for this profile only, named in `acceptedPublishers`. |

## Policy choices

- What do the rules forbid, and who writes them?
- How many keys must flag an event before it is hidden or queued?
- Who reviews flags, and how fast?
- Are the fleet's keys attested, and where is the attestation published?
