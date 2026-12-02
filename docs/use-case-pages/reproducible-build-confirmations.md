# Reproducible-build confirmations

Use this when independent rebuilders rebuild a released artefact from its
declared source, and a verifier wants a checkable count of how many of them got
exactly the published digest before it installs or deploys that artefact.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion.
- Subject: the digest of the published artefact, such as
  `package-digest:npm:@example/widget@1.4.2:sha256:<hex>`.
- Canonical helper: `canonicalPackageDigestSubject`, which covers npm
  artefacts today.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `rank` as a confirmation. A rebuilder whose rebuild matched
  contributes exactly 1, so the published `rank` is the count of matching
  rebuilds and equals `distinctSigners`.

Rebuilders often publish their results under their own names, and hiding them
adds little. What this profile adds is a count a verifier can check: distinct
members of a known rebuilder circle, each counted once, bound to one exact
digest. It also lets a rebuilder confirm without being named, as long as not
every rebuilder in the circle confirms, for example when a vendor would rather
the rebuild had not been done.

## Subject design

- Use kind 30385, with the canonical digest subject in `d` and `40001`, a
  namespace of nostr-veil's own, in `k`. Score the digest of the artefact users
  install, not its version name: a version can be republished or mirrored, a
  digest cannot.
- Pin the digest algorithm. `sha256:<hex>` and `sha512:<hex>` are different
  subjects, so every rebuilder and verifier must use the one the policy names.
- The subject does not name the source. Publish the source revision and build
  instructions beside the release, and have each rebuilder build from exactly
  those.
- The canonical digest helper covers npm today, and the profile accepts only
  package digest subjects. For another ecosystem, agree an identifier scheme
  and define a profile of its own.
- A mismatch does not belong in this assertion. A rebuilder whose digest
  differs does not sign, and reports the mismatch through the project's
  security contact or another route the release policy names.
- [Release, package, and maintainer reputation](./release-package-maintainer-reputation.md)
  scores the same package digest subjects with a median `rank`, under `k`
  equal to `0`. The circle signs `k`, so this profile's proofs are bound to
  `40001`, and a member who both confirms and scores the same digest gives two
  different key images. Still give the rebuilder circle member keys that no
  other circle uses, and name its publisher in the deployment policy's
  `acceptedPublishers`.

## What to publish

- A kind 30385 assertion from `aggregateIdentifierContributions`, with
  `veil-agg` set to `sum` and `rank` equal to the count of matching rebuilds.
- `veil-ring` for the rebuilder circle, `veil-threshold`, the proof v2 tags,
  and one `veil-sig` per confirmation.
- Beside the assertion, not inside it: the source revision, the build
  instructions, and the circle's rule for what makes two rebuilders
  independent.
- Publish under a service key used for this profile only. NIP-85 asks
  providers to use a different key for each algorithm.

## Implementation recipe

1. Publish the release with its source revision and build instructions.
2. Canonicalise the artefact digest with `canonicalPackageDigestSubject`.
3. Each rebuilder builds from that revision, hashes the result, and contributes
   `{ rank: 1 }` only if the digest matches the subject exactly.
4. Aggregate with `{ aggregate: 'sum' }` and contribution bounds of exactly 1,
   so a confirmation worth more than 1 is refused before you publish.
5. Verify with `verifyUseCaseProfile`, which pins `sum` and the bounds, against
   the digest of the artefact you are about to install.

## Worked example

<!-- use-case-example: reproducible-build-confirmations -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the canonical digest of the exact artefact
  being installed and `k` equal to `40001`.
- `veil-agg` is `sum`, every confirmation is exactly 1, and the `rank` tag
  matches the recomputed sum. The publisher chooses `veil-agg`, so require it:
  the same confirmations published as a `median` or a `max` read as 1.
- The ring is an accepted rebuilder circle, and `distinctSigners` meets the
  threshold.
- The artefact's own checks still pass: its digest, the release signature, and
  provenance.

## What this proves

- Distinct members of the rebuilder circle each confirmed that exact digest,
  each counted once.
- The published count matches the signed confirmations.
- Proof v2 binds each confirmation to kind 30385, the `k` namespace, and the
  digest, so it cannot be replayed onto another artefact or route.

## What not to claim

- Do not claim the source is free of malicious code. A reproducible build of a
  backdoored source reproduces the backdoor.
- Do not claim no rebuild failed. A rebuilder whose digest differs does not
  sign this profile, and a publisher can leave a confirmation out.
- Do not claim the rebuilders are independent. The proof shows distinct keys,
  not distinct toolchains, machines, or operators.
- Do not claim a confirmation of one artefact covers another version, another
  registry, or another digest algorithm.

## Failure handling

- Reject assertions for another digest or algorithm, from an unknown rebuilder
  circle, below the threshold, or with an aggregate other than `sum`.
- Treat a reported mismatch as a release incident: hold the artefact until the
  project explains or rebuilds it, whatever the confirmation count says.
- Collect confirmations afresh for a rebuilt or re-released artefact. Its
  digest is a new subject.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A confirmation count is not a code review. | Keep audit, provenance, and vulnerability review as separate gates. Read the count only as the number of rebuilders who got this digest. |
| Rebuilders who share a toolchain, a build service, or an operator are not independent. | Admit rebuilders whose build environments are independent, and publish what the circle counts as independent. |
| A mismatch does not show in a count of matches. | Give rebuilders a route to report a mismatch that does not depend on this profile, and hold the release when one arrives. |
| The digest algorithm and the source revision sit outside the signed count. | Pin the algorithm in the deployment policy, and publish the source revision and build instructions with the release. |
| The count rides on `rank`, which strict validation caps at 100. | Keep the rebuilder circle small. A count above 100 fails NIP-85 validation. |

## Policy choices

- How many matching rebuilds does an install or a deployment need?
- What makes two rebuilders independent?
- Which digest algorithm does the policy pin?
- What happens to a release when one rebuilder reports a mismatch?
