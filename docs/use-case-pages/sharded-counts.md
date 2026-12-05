# Sharded counts

Split a participation count across several signed events when the combined
proof would exceed a relay's event size limit. Each assertion carries the
same full ring. In the example, two assertions fit an 8 KiB event budget and
eight signatures yield seven distinct signers.

## Fit

- Use kind 30383 with the signed round announcement's event id in `d` and `e`.
- Every participating key contributes `rank: 1` with proof v2. Aggregate each
  shard with `sum` and keep its `rank` within 0–100.
- The built-in profile allows one circle and requires two signers per event
  and five distinct signers in total. The app requires the entire appointed
  publisher set before accepting a count.

## Subject design

Authenticate the organiser's signed announcement before deriving the subject
with `canonicalEventSubject(round.id)`. Configure the accepted circle, one
shared scope for the round, the expected shard publishers, and the event byte
budget through trusted deployment configuration. Have every shard carry the
same subject, scope and complete roster. Use a fresh subject and scope for
each new round.

## What to publish

- The signed round announcement and the authorised circle and publishers.
- One final assertion from each shard publisher. Use distinct publisher keys
  to give each kind 30383 assertion a separate address while keeping `d` the
  same. Measure the signed event's UTF-8 JSON size before sending it and choose
  a budget appropriate to the relay and its framing limits.
- The verified total with the final event ids. Persist those ids and the
  assertions so replacements at the same addresses cannot change a saved count.

## Worked example

<!-- use-case-example: sharded-counts -->

## Deployment recipe

Create a deployment policy with `SHARDED_COUNTS_PROFILE`, the pinned subject,
the one accepted circle and the authenticated list of shard publishers. Set
the published `rank` bounds to match the profile. The runnable example's
`verifyScopedCount` helper takes the same publisher-to-circle map and checks
that the input includes exactly one valid assertion from each publisher. It
checks the expected scope against the verified federation result. The
`verifyShardedCount` wrapper also checks the signed events against the budget.

Set the event budget before choosing the number of shards. Each shard repeats
the full ring, so leave room for it and the event envelope when placing
contributions in a shard. If the ring itself exceeds the budget, choose a
transport that can carry it or use a smaller authorised roster.

## What to verify

- Verify event signatures, the exact subject, accepted circle, common scope,
  freshness and the publisher assigned to each final assertion.
- Require proof v2, `sum`, and a unit contribution from each signer. Check the
  profile's per-event and overall turnout thresholds.
- Read `profileVerification.federation.distinctSigners` after policy and
  publisher checks pass. A member's key image can repeat across shards. The
  sum of the shards' `rank` values includes those repeats.

## What not to claim

The total counts signing keys included by the appointed publishers. Enrolment
determines whether those keys correspond to separate participants. The full
ring and repeat key images are public, and contribution collection can expose
network metadata. Sharding controls the size of individual events. The
verifier still reads every signature, and each event repeats the ring.

## Failure handling

Withhold the count when an appointed publisher is missing, a publisher submits
twice, an event is stale or oversized for the chosen transport, or any proof,
scope or roster check fails. Retrieve the agreed final events by id. If the
transport budget needs more shards, agree a new publisher set before accepting
the revised count.
