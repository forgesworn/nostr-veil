# Rolling rosters

Keep one participation count as an approved roster expands during a round.
In the example, a member joins the circle and one retained member confirms in
both snapshots. Six signatures represent five distinct participating keys.

## Fit

- Use kind 30383 with the round announcement's event id in `d` and `e`.
- Have each participant give `rank: 1` with proof v2. Publish one `sum`
  assertion from each approved snapshot.
- The profile requires two distinct circles, two signers per assertion and
  five distinct signers across the round. Name the required snapshots in the
  policy and assign each its own publisher key.

## Subject design

Authenticate the organiser's opening event before calling
`canonicalEventSubject(round.id)`. Use that same subject and scope for all
snapshots approved for the round. Keep a retained participant's enrolled key
stable for that round so their key image repeats if they sign again. Form a
new circle for each approved roster and record when its collection begins.

This pattern counts earlier participation along with participation under the
expanded roster. If an earlier roster loses authorisation, close the round
and begin a new one with a fresh subject, scope and approved configuration.

## What to publish

- The signed announcement and authenticated record of approved snapshots and
  their publisher assignments.
- One signed final count from each snapshot. Distinct publisher keys keep
  the assertions at separate kind 30383 addresses even with a shared `d` tag.
- A verified distinct-key total and the event ids and roster approvals that
  define it. Retain the final events by id for later verification.

## Worked example

<!-- use-case-example: rolling-rosters -->

## Deployment recipe

Use `ROLLING_ROSTERS_PROFILE` in a policy that accepts and requires the
circle IDs of the approved snapshots. Pin the subject and the publisher keys.
Distribute the policy and the publisher-to-circle assignments through trusted
configuration. If the policy is carried in a signed bundle, `requiredCircleIds`
and `minSignersPerCircle` use bundle version 2.

The runnable example's `verifyScopedCount` helper checks the final publisher
set and the circle associated with each publisher, along with the expected
scope. The example uses explicit circle IDs so both approved snapshots can
contribute to this round. If you use manifests, treat revocation and supersession
as authorisation decisions and retain the round's approved history separately.

## What to verify

- Check both named snapshots, authentic assigned publishers, exact round
  subject and scope, freshness, proof v2 and the unit `sum` policy.
- Apply the collection schedule for each approved snapshot. `created_at`
  describes the publisher's assertion. The application records which roster
  was eligible during collection.
- Use `profileVerification.federation.distinctSigners` after all checks pass.
  The shared election makes key images comparable across the roster versions.

## What not to claim

The count covers participation under the approved snapshots for this round.
Current eligibility follows the operator's roster and revocation policy. The
public proofs expose roster changes and repeated key images. Knowledge of
small roster intersections can identify participants.

## Failure handling

Withhold the total if a required snapshot is missing, an assertion comes from
an unapproved roster or publisher, or the subject, scope, freshness or proof
check fails. Preserve the history for audit. If a key is removed and earlier
participation must be disallowed, close the round and collect fresh contributions
for a new subject and scope under the updated eligibility policy.
