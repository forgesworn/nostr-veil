# Coalition head-counts

Count confirmed participation in one coalition roll call across organisations
with overlapping membership. In the worked example, each organisation has
four confirmations and one participant signed in both. The coalition total
is seven distinct keys.

## Fit

- Use kind 30383 with the roll-call event id in `d` and `e`. [NIP-85 event assertions](https://nips.nostr.com/85#kind-30383-events-as-subject)
- Have each participant contribute `rank: 1` with proof v2. Use `sum` to
  publish each roster's count within the 0–100 range of `rank`.
- The profile requires two circles, three signers per circle and five
  distinct signers across the federation. Use `requiredCircleIds` to name
  the organisations that must submit.

## Subject design

The coalition organiser signs an opening event naming the roll call, its
scope and closing time. Verify the event and its organiser key before using
`canonicalEventSubject(rollCall.id)`. Each organisation uses that subject
and forms its circle with the approved shared scope. Give each roll call
a new opening event and scope.

Each organisation enrols one key per eligible participant under rules agreed
by the coalition. Have a participant enrolled in several organisations use
the same key for that roll call. Its scoped key image then repeats across
those organisations and contributes once to the coalition total. Use fresh
enrolled keys for later roll calls when roster links would expose participants.

## What to publish

- The signed roll-call event and the authorised roster and publisher
  assignments for that call.
- One signed count assertion from each organisation's appointed publisher.
  Use distinct publisher keys so each assertion has its own address.
- The verified distinct signer count and the event ids used to compute it.
  Retain the final assertions by id for later review, since a newer assertion
  can replace one at the same address.

## Worked example

<!-- use-case-example: coalition-head-counts -->

## Deployment recipe

Take `rollCall`, the expected scope and the circle-to-publisher map from
authenticated coalition configuration. Verify the organiser's signed
announcement before deriving the deployment policy. Use the same authenticated
publisher assignments when checking the final assertions.

```ts
if (rollCall.pubkey !== organiserPubkey || !verifySignedEvent(rollCall)) {
  throw new Error('Invalid coalition roll call')
}

const circleIds = [...publishersByCircle.keys()]
const policy = createDeploymentPolicy(COALITION_HEAD_COUNTS_PROFILE, {
  expectedSubject: canonicalEventSubject(rollCall.id),
  acceptedCircleIds: circleIds,
  requiredCircleIds: circleIds,
  acceptedPublishers: [...publishersByCircle.values()],
  metricPolicies: { rank: { required: true, min: 1, max: 100, integer: true } },
  now,
})

const verification = verifyDeploymentPolicy(assertions, policy, { now })
const { events: checked, federation } = verification.profileVerification
const hasAppointedPublishers = checked.every(({ circleId }, index) =>
  circleId !== null && publishersByCircle.get(circleId) === assertions[index].pubkey,
)
const headCount =
  verification.valid &&
  assertions.length === circleIds.length &&
  federation?.scope === expectedScope &&
  hasAppointedPublishers
    ? federation.distinctSigners
    : undefined
```

The deployment's publisher allowlist authenticates the signed assertions.
The application checks the publisher assignment for each circle. Requiring all
named circles and accepting exactly that many assertions also gives the
verifier one assertion per organisation. If you distribute the deployment as
a signed bundle, the required-circle and per-circle rules use bundle version 2.
Distribute the publisher assignments with the trusted roll-call configuration.

## What to verify

- Every assertion names the authenticated roll call and uses its expected
  scope. Check the appointed publisher and accepted circle for each assertion.
- Proof v2 verifies, the aggregate is `sum`, and each contribution carries
  exactly one unit of `rank`. Check the per-circle threshold and the overall
  distinct signer threshold.
- Read `profileVerification.federation.distinctSigners` on policy acceptance.
  Each published `rank` describes one roster. The federation result accounts
  for repeated key images across those rosters.
- Check publication freshness against the application's verification window.
  The roster publishers and collection procedure enforce the closing time.

## What not to claim

The result measures participating enrolled keys. Eligibility, one key per
person, and inclusion of submitted confirmations depend on enrolment and the
collection procedure. Treat the count as evidence for this roll call.

The assertion exposes the ring and its count. A repeated key image exposes
signing overlap, and a small intersection can identify a signer to someone
who knows the rosters. Collection and network metadata can reveal who sent a
contribution.

## Failure handling

Withhold the coalition total when an assertion is stale, a circle is absent
or below its threshold, scopes disagree, or a publisher assignment fails.
Use the policy's issue codes to identify the affected assertion and request
the final assertion from the appointed organisation.

If the planned publication reveals overlap the organisations have agreed to
keep private, publish separate roster totals under separate scopes. Treat
those totals as separate reports.
