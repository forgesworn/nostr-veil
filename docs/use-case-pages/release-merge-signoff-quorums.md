# Release and merge sign-off quorums

Use this when a project wants a quorum of its maintainers to sign off on a
merge or a release, and wants the sign-off to be checkable without a record of
which maintainers approved. The proof shows how many signed off, and shows who
only when every maintainer in the circle did, so a circle larger than the
quorum takes the pressure of "who approved it" off each maintainer.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion.
- Subject: the exact commit, as
  `git:https://github.com/<owner>/<repo>@<full-commit-id>`.
- Canonical helpers: `canonicalGithubRepositorySubject`, or
  `canonicalGitRepositorySubject` for another host.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `rank` as a sign-off. A maintainer who approves contributes exactly
  1, so the published `rank` is the number of sign-offs and equals
  `distinctSigners`. The quorum is the signer threshold.

This counts sign-offs. It is not a vote: a maintainer who does not approve does
not sign, so the proof cannot show an objection. For a motion with ayes and
noes, see [anonymous group decisions](./anonymous-group-decisions.md).

## Subject design

- Use kind 30385, with the commit subject in `d` and `40002`, a namespace of
  nostr-veil's own, in `k`.
- Sign off on a full commit id, in lower case as git prints it: an upper-case
  id is another subject. A branch or tag name can be moved to another commit
  after the sign-off.
- The git helpers and the profile's format check accept any ref, a branch name
  included, and no ref at all. Build the deployment policy's `expectedSubject`
  from the full commit id, so a sign-off on anything else fails.
- For a merge, the subject is the head commit the maintainers reviewed. Check
  before merging that the change request still points at it.
- For a release, the subject is the commit the release tag points to. Check
  that the tag still points at it when the release is built.
- [Release, package, and maintainer reputation](./release-package-maintainer-reputation.md)
  scores the same git subjects with a median `rank`, under `k` equal to `0`.
  The circle signs `k`, so this profile's proofs are bound to `40002`, and a
  member who both signs off on a commit and scores it gives two different key
  images. Still give the maintainer circle member keys that no other circle
  uses, and publish under the key named in `acceptedPublishers`.

## What to publish

- A kind 30385 assertion from `aggregateIdentifierContributions`, with
  `veil-agg` set to `sum` and `rank` equal to the number of sign-offs.
- `veil-ring` for the maintainer circle, `veil-threshold`, the proof v2 tags,
  and one `veil-sig` per sign-off.
- Beside the assertion: the review checklist a maintainer completes before
  signing, and the quorum the project requires for a merge and for a release.
- Publish under a service key used for this profile only, and name it in the
  deployment policy (`acceptedPublishers`) so that CI accepts no other
  publisher.

## Implementation recipe

1. Admit more maintainers than the quorum into a circle used for sign-offs
   only, with member keys that no other circle uses.
2. Canonicalise the commit with
   `canonicalGithubRepositorySubject(owner, repo, commitId)`.
3. Each maintainer who approves, after completing the review checklist,
   contributes `{ rank: 1 }`.
4. Aggregate with `{ aggregate: 'sum' }` and contribution bounds of exactly 1,
   so a sign-off worth more than 1 is refused before you publish.
5. In CI or the release script, verify the assertion against the commit about
   to be merged or released, then run the usual gates.

## Worked example

<!-- use-case-example: release-merge-signoff-quorums -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the canonical subject of the exact commit being
  merged or released, with its full commit id, and `k` equal to `40002`.
- `veil-agg` is `sum`, every sign-off is exactly 1, and the `rank` tag matches
  the recomputed sum. The publisher chooses `veil-agg`, so require it: the same
  sign-offs published as a `median` or a `max` read as 1.
- The ring is the project's accepted maintainer circle, and `distinctSigners`
  meets the quorum.
- The assertion is inside the freshness window, which reads the `created_at`
  the publisher set. The profile allows 300 seconds; set `maxAgeSeconds` in the
  deployment policy to how long a sign-off may wait for its merge or release.
- Branch protection, required CI, release signatures, and provenance still
  pass.

## What this proves

- A quorum of distinct maintainers signed off on that exact commit, each counted
  once.
- The published count matches the signed sign-offs.
- Proof v2 binds each sign-off to kind 30385, the `k` namespace, and the commit
  subject, so it cannot be replayed onto another commit or route.

## What not to claim

- Do not claim the maintainers reviewed the change or ran the tests. The proof
  shows that they signed, not what they did first.
- Do not claim the sign-off names who approved. Where governance or a regulator
  needs a named approver, this profile does not give one.
- Do not claim nobody can tell who approved. When every maintainer in the
  circle signs off, the count shows that each of them did, and whoever collects
  the sign-offs can learn who sent each one.
- Do not claim nobody objected. Objections are not counted here.
- Do not claim a sign-off on one commit covers a later commit, a rebased
  commit, or a moved tag.

## Failure handling

- Reject a sign-off whose subject names a branch, a tag, a short commit id, or
  no revision.
- Block the merge or release when the count is below the quorum, the aggregate
  is not `sum`, or the commit has changed since the sign-off.
- Collect sign-offs again after a force-push or a rebase. The new commit is a
  new subject.
- Route an objection through the project's own process for blocking a release.
  It does not lower the count.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A sign-off on a movable ref can be redirected. | Sign off on a full commit id, pin it as the expected subject, and check it at merge or release time. |
| An anonymous sign-off can stand in for review. | Publish the review checklist, and keep CI, branch protection, release signatures, provenance, and SBOM checks as separate gates. |
| Some projects and regulators need a named approver. | Keep a named approval record where governance requires one, or do not use this profile there. |
| A count that reaches the circle's size shows that every maintainer signed off. | Admit more maintainers than the quorum, and collect sign-offs over a channel that does not show the sender, or accept that the collector knows who approved. |
| An objection has no place in the count. | Give maintainers a separate route to block a merge or release. |
| The count rides on `rank`, which strict validation caps at 100. | Keep the maintainer circle small. A count above 100 fails NIP-85 validation. |

## Policy choices

- How many sign-offs make a quorum for a merge, and for a release?
- What must a maintainer check before signing off?
- Which publisher key does CI accept?
- Where does an objection go, and can it block a release on its own?
