# Co-signed advisories and statements

Use this when a named body, such as a project's maintainers, a security team,
or a board, publishes an advisory or a statement and wants readers to see that
a quorum of its members stands behind it, without naming which members
co-signed.

## Fit

- Status: supported today.
- NIP-85 kind: 30383 event assertion.
- Subject: the statement's event id, in both `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helpers: `contributeEventAssertion`, then `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `rank` as a co-signature. A member who co-signs contributes exactly 1,
  so the published `rank` is the number of co-signers and equals
  `distinctSigners`. The quorum is the signer threshold. Refuse a contribution
  that carries any other metric when collecting. The profile verifier refuses an
  assertion that holds one, as it refuses any signed metric the profile does not
  list unless the deployment policy names it in `metricPolicies`.

This differs from a petition in who signs and what the count is for. A
[petition](./petitions-open-letters.md) counts supporters from a whole roster.
Here a small, curated body speaks, and the count matters because it meets the
body's quorum. To endorse a credential or an attestation, see
[anonymous credential co-signing](./anonymous-credential-attestation-cosigning.md).
For a vote with ayes and noes, see
[anonymous group decisions](./anonymous-group-decisions.md).

Each co-signature is exactly 1, as for a petition, so `rank` equals
`distinctSigners`, and no member can co-sign 0 to count towards the quorum
without standing behind the statement.

## Subject design

- Co-sign the statement's event id. An edit, a translation, or a quoted copy is
  another event, and the co-signatures do not cover it.
- Publish the statement under the body's own key. The event signature shows who
  issued the statement; the co-signatures show that members of the body stand
  behind it.
- For a security advisory, put the affected versions and the fix in the
  advisory event itself, so the co-signers sign what readers act on.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the body member keys that no other circle uses, such as
  per-circle keys, name the body's key in `acceptedPublishers`, and pin the
  statement's id as the expected subject.

## What to publish

- The advisory or statement, signed by the body's key.
- A kind 30383 assertion from `aggregateEventContributions`, with `veil-agg` set
  to `sum` and `rank` equal to the number of co-signers.
- `veil-ring` for the body, `veil-threshold` as co-signers out of the body size,
  the proof v2 tags, and one `veil-sig` per co-signature.
- Publish the assertion under the body's key as well, and name that key in the
  deployment policy (`acceptedPublishers`), so that no other key can republish
  the body's co-signatures.

## Implementation recipe

1. Admit the body's members into a circle for its statements, with keys that no
   other circle uses.
2. Publish the statement under the body's key and fix its id with
   `canonicalEventSubject`.
3. Each member who stands behind the statement contributes `{ rank: 1 }`, over a
   channel that does not show the collector who sent it. A member who disagrees
   or abstains does not sign.
4. Aggregate with `{ aggregate: 'sum' }` and contribution bounds of exactly 1.
5. Verify through a deployment policy that sets the body's quorum as
   `minDistinctSigners` and names the body's key in `acceptedPublishers`.

## Worked example

<!-- use-case-example: co-signed-advisories-statements -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30383, with `d` and `e` equal to the id of the statement event, and that
  event signed by the body's key.
- `veil-agg` is `sum`, each co-signature is exactly 1, and `rank` matches the
  recomputed sum. The publisher chooses `veil-agg`, so require it: the same
  co-signatures published as a `median` or a `max` read as 1.
- The ring is the body's accepted circle, and `distinctSigners` meets the body's
  quorum.
- The assertion was published by the body's key.
- The assertion is inside the freshness window, which reads the `created_at`
  the publisher set. The profile allows 300 seconds, so a count goes stale five
  minutes after that. Where a statement should stay current for longer, raise
  `maxAgeSeconds` in the deployment policy. A NIP-40 `expiration` tag bounds a
  count's life only while the publisher is pinned in `acceptedPublishers`:
  without that, anyone can leave the tag out and sign the event again.

## What this proves

- At least the threshold of distinct members of the body co-signed that exact
  statement, each counted once.
- The published count matches the co-signatures and equals `distinctSigners`.
- Proof v2 binds each co-signature to kind 30383 and the statement's id.

## What not to claim

- Do not claim the advisory is correct or complete, or that its fix works. The
  proof shows that members co-signed, not what they checked first.
- Do not claim any named member stands behind the statement. A reader cannot
  hold one member to it.
- Do not claim the members who did not co-sign disagree.
- Do not claim the co-signers are hidden when the count is close to the body
  size. In a body of five, three co-signers leave each member a likely
  co-signer, and five of five show that everyone co-signed.
- Do not claim the co-signers are hidden from the collector. A collector who
  sees who sends each co-signature knows who co-signed.
- Do not claim the co-signers are safe from pressure. A member who did not
  co-sign can prove it, so anyone who can make every member do that finds the
  co-signers.

## Failure handling

- Reject a statement event that the body's key did not sign, and an assertion
  that the body's key did not publish.
- Reject a count below the body's quorum, an aggregate other than `sum`, or a
  co-signature that is not exactly 1.
- Treat a corrected advisory as a new statement, and collect co-signatures
  again.
- Route a member's objection through the body's own process. It does not lower
  the count.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A copy of the statement, or a subset republished under another key, can carry the body's co-signatures. | Check the statement event's signature against the body's key, and name the body's key in `acceptedPublishers`. |
| A small body gives each co-signer little cover, and a collector who sees who sends each co-signature knows who co-signed. | Show the body size beside the count, keep the body well above the quorum where co-signing puts a member at risk, enrol per-circle keys, and collect over a channel that does not show the sender. |
| A member who did not co-sign can prove it. | Do not rely on the proof where members can be made to show their keys. |
| A proof does not say which profile it was made for. | Give the body member keys that no other circle uses, name the body's key in `acceptedPublishers`, and pin the statement's event id as the expected subject. |
| A count goes stale five minutes after its `created_at` under the profile's window, and anyone who republishes it can leave out an expiration tag. | Raise `maxAgeSeconds` where a statement should stay current, and pin the body's key in `acceptedPublishers` so that an expiration tag holds. |
| An objection has no place in the count. | Give members a separate route to object or to stop publication. |
| The count rides on `rank`, which strict validation caps at 100. | Keep the body small. A count above 100 fails NIP-85 validation. |

## Policy choices

- What quorum does the body need, and for which kinds of statement?
- Which key publishes the body's statements and their assertions?
- How long does a statement stay current?
- Where does a member go to object?
