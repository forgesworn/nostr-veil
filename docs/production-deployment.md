# Production deployment checklist

nostr-veil is safe to act on only when the cryptographic proof is combined with
a deployment policy. The policy should be explicit, versioned, and tested.

## Policy checks

Use `createDeploymentPolicy()` for the local deployment controls, then wrap the
policy in `createSignedDeploymentBundle()` before distributing it. Verifiers
should call `verifyProductionDeployment()` with a pinned publisher key. A policy
should include:

- a profile definition that passes `validateUseCaseProfileDefinition()`, with
  any warnings explicitly resolved or accepted;
- the exact expected subject;
- the canonical subject helper used before signing and verification;
- the accepted circle manifests or explicit circle IDs for this deployment;
- the minimum distinct signer count, set to a turnout that matters for the
  circle size, because any publisher can republish a subset of the signatures;
- the keys that may publish the assertions (`acceptedPublishers`), wherever the
  circle has a designated publisher. The ring signatures are public and carry
  no time, so without the list anyone can republish a subset of them, or an old
  proof under a new timestamp, with their own key;
- the freshness window, which reads the `created_at` the publisher set, and how
  far ahead of the verifier's clock that may be (`maxFutureSeconds`). An event
  dated ahead would otherwise stay fresh until that date plus the window;
- the aggregate function, which the built-in profiles pin (`median`, or `sum`
  for a tally or a count of signers) and a policy can replace with `aggregate`;
- metric bounds and required metrics, which apply to the published aggregate;
- bounds on each contribution (`contributionBounds`) for any aggregate but
  `median`, where one member's value can move the result;
- companion evidence requirements for external facts the proof cannot prove;
- which metrics beyond the profile's own the deployment accepts, named in
  `metricPolicies`, as the profile verifier refuses an assertion holding any
  other signed metric, and whether `rejectUnknownMetrics` should also refuse a
  listed metric `metricPolicies` leaves out;
- whether fetched events must carry a valid Nostr event signature.

```ts
import {
  RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE,
  canonicalNpmPackageSubject,
  collectPackageReleaseCompanionEvidence,
  createCircleManifest,
  createDeploymentPolicy,
  createSignedDeploymentBundle,
  packageReleaseCompanionEvidenceRequirements,
  validateUseCaseProfileDefinition,
  verifyProductionDeploymentReport,
} from 'nostr-veil/profiles'

const trustedPolicyPublishers = [operatorPubkey]
const profileCheck = validateUseCaseProfileDefinition(RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE)
if (!profileCheck.valid) throw new Error(profileCheck.errors.join('; '))

const now = Math.floor(Date.now() / 1000)
const subject = canonicalNpmPackageSubject('nostr-veil', '0.15.0')
const reviewerPubkeys = [alicePubkey, bobPubkey, carolPubkey].sort()
const packageReviewCircle = createCircleManifest({
  issuedAt: now,
  expiresAt: now + 900,
  members: reviewerPubkeys,
  name: 'Package reviewers',
  profileIds: [RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE.id],
  purpose: 'Release safety review',
})
const policy = createDeploymentPolicy(RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE, {
  circleManifests: [packageReviewCircle],
  companionEvidence: packageReleaseCompanionEvidenceRequirements(subject, { maxAgeSeconds: 300 }),
  expectedSubject: subject,
  metricPolicies: {
    rank: { required: true, min: 0, max: 100, integer: true },
  },
  rejectUnknownMetrics: true,
  acceptedPublishers: [aggregatorPubkey],
  requireNostrSignature: true,
})
const bundle = createSignedDeploymentBundle(policy, {
  id: 'package-release-gate',
  issuedAt: now,
  expiresAt: now + 900,
  privateKey: operatorPrivateKey,
})
const companionEvidence = await collectPackageReleaseCompanionEvidence({
  checkedAt: now,
  fetch,
  osv: true,
  sbomUrl,
  subject,
  verifyProvenance,
})

const report = verifyProductionDeploymentReport(assertionFromRelay, bundle, {
  companionEvidence,
  now,
  trustedPublishers: trustedPolicyPublishers,
})

if (!report.valid) {
  audit(report)
  throw new Error(report.issues.map(issue => issue.code).join('; '))
}
```

For supported off-chain controls, prefer collector helpers such as
`collectPackageReleaseCompanionEvidence()` when the library can fetch or
normalise the observation, and resolver helpers such as
`resolvePackageReleaseCompanionEvidence()` when your application already has
the observations. The evidence still flows through the same signed deployment
policy, so missing, failed, stale, or wrong-subject observations produce stable
`companion.*` issue codes.

Run `npm run test:companion-evidence` to exercise the collector path with
deterministic fixtures. Run `npm run test:companion-evidence:live` when you
want the same harness to use live npm, OSV, NIP-05, HTTPS, and relay I/O.
Live package checks should be expected to fail closed unless npm exposes
trusted-publishing provenance and a real SBOM URL is supplied.

### GitHub release artefact evidence

For a digest-bound npm review, a deployment can require `github-release-asset`
evidence as well. The reference adapter hashes the bytes the verifier will
use and checks the name, size and digest of the published GitHub release
asset. It resolves the exact Git tag to a commit and compares it to the
pinned SHA. The operator supplies the relationship between the package
version and the GitHub release as trusted configuration.
[Reference adapter](../examples/github-release-asset-evidence.ts) · [GitHub commits API](https://docs.github.com/en/rest/commits/commits#get-a-commit) · [GitHub release assets API](https://docs.github.com/en/rest/releases/assets)

For example, use these pins to check a downloaded `nostr-veil@0.66.0` tarball
from the repository root.

```ts
import { readFile } from 'node:fs/promises'
import { canonicalPackageDigestSubject } from 'nostr-veil/profiles'
import {
  collectGitHubReleaseAssetEvidence,
  GITHUB_RELEASE_ASSET_EVIDENCE_ID,
} from './examples/github-release-asset-evidence.js'

const release = {
  repository: 'forgesworn/nostr-veil',
  tag: 'v0.66.0',
  commit: 'c3874b0b5a42f1e0b72e48ca696e2aa5f4bf549d',
  assetName: 'nostr-veil-0.66.0.tgz',
  packageName: 'nostr-veil',
  packageVersion: '0.66.0',
  sha256: 'a7b4be65e63e3dfd968f3351c3fdfb205b00dc34d6bb031fd466dc938a85439e',
}
const subject = canonicalPackageDigestSubject('npm', release.packageName, release.packageVersion, 'sha256', release.sha256)
const githubRequirement = {
  id: GITHUB_RELEASE_ASSET_EVIDENCE_ID,
  expectedSubject: subject,
  maxAgeSeconds: 300,
}
const githubEvidence = await collectGitHubReleaseAssetEvidence({
  ...release,
  artefact: await readFile(release.assetName),
})
```

Build the review assertion and deployment policy for `subject`, include
`githubRequirement` in the signed policy's `companionEvidence`, and supply
`githubEvidence` when verifying the deployment. The adapter verifies agreement
with the publication record and pinned bytes. Use `verifyProvenance` for
signature and build-attestation checks required by `npm-provenance`.

The production verifier is intentionally stricter than
`verifyDeploymentBundle()`: by default it requires a trusted bundle publisher,
an expiring signed bundle, and a bundled policy that requires valid Nostr event
signatures for relay-fetched assertions. It does not require the policy to
name its publishers: when the policy names none, the decision report shows the
`event-publisher` control as `not-checked`, as it shows `companion-evidence`
for a policy that requires none. So do not gate on every control reading
`pass`; gate on the decision. The policy inside a bundle is applied only when
the bundle is authentic: for a bundle with a bad signature or a signer you do
not trust, no assertion is verified against its policy, and the report shows the
policy controls as `not-checked` and leaves the profile, the policy id and the
subject blank. The result is a gate, not a business
decision. After it passes, the application still decides what action is
proportionate for that subject and score.

The raw `verifyProductionDeployment()` result keeps human-readable
`result.errors`. Both the raw result and the decision report include stable
machine-readable codes such as `bundle.trusted_publishers_missing`,
`bundle.signer_untrusted`, `bundle.expired`, `event.signature_invalid`,
`event.publisher_unaccepted`, `circle.unaccepted`, `metric.below_min`, `companion.missing`,
`companion.failed`, and `policy.nostr_signature_not_required`.
Use those codes for audit logs, alerts, retry decisions, and fail-closed policy.
Use `explainVerificationIssue(issue)` or `remediationForIssue(issue)` when the
operator or application needs the next action as well as the code. For example,
`bundle.trusted_publishers_missing` tells the deployer to pin trusted publisher
keys, while `event.signature_invalid` tells the verifier to reject the fetched
event and optionally retry from another relay.

For application UI and audit logs, prefer `verifyProductionDeploymentReport()`
or pass an existing `verifyProductionDeployment()` result to
`createProductionDecisionReport()`. The report keeps the accept/reject decision,
adds `recommendedAction`, expands every issue with summary and remediation text,
names each control as passed, failed or not checked (relaxed by the caller, or
never asked for by the policy), and carries
the profile's `proofClaims`, `proofLimitations`, `requiredControls`, and
`recommendedActions` so the UI can explain the proof boundary without inventing
its own copy.

The report gives the bundle's own `id`, `signer`, `issuedAt` and `expiresAt`
only where each has its type. The raw result holds its input as given,
including the events, the bundle, its policy and profile and, for an admission
request, the presentation's fields. A value from anyone can be nested too deep
for `JSON.stringify` to write. So before you store or log a raw result, write it
out with a serialiser that copes with deep values, or store the decision report
instead. Build a report from the result as the verifier returned it, since one
built from a pruned result can misread its controls.

`validateUseCaseProfileDefinition()` is intentionally advisory for custom
profiles, so adding it does not reject legacy events or change production bundle
verification. Use it as a CI gate for new application profiles and treat
warnings as review items before a score drives automation.

## Recipe patterns

The runnable examples in
[`examples/production-recipes.ts`](../examples/production-recipes.ts) model
six production-shaped flows:

- package release reputation: show a reviewed-release signal only after the
  signed event, accepted circle, exact package subject, rank bounds, npm
  provenance, SBOM, and vulnerability-feed checks pass;
- relay service preference: prefer a relay only when the relay subject, `k`
  namespace, rank, and count-like metric are all policy-valid;
- verifier legitimacy gate: accept a proof-of-person verifier only when the
  method-scoped verifier subject, accepted reviewer circle, rank, and
  corroboration metric pass policy;
- NIP-05/domain warning: display a provider trust signal without replacing DNS,
  HTTPS, or NIP-05 verification; the recipe models those checks as required
  companion evidence;
- list/labeler selection: prefer a curation source only when the exact
  addressable list, accepted review circle, rank, and count-like corroboration
  metric pass policy, and the list revision/sample/correction checks pass;
- federated moderation review: use cross-circle evidence to queue human review,
  not to auto-ban; name the circles that must each take part in the policy's
  `requiredCircleIds`, with their publishers in `acceptedPublishers`, or set
  the profile's `minCircles` to the number of circles accepted, and set
  `minSignersPerCircle` where each circle must meet its own number of signers;
- relay/community admission for a named account: feed the vouch score into
  the pubkey-bound admission and rate limit system.

Run them with:

```bash
npm run test:production-recipes
```

The atlas recipes for [sharded counts](./use-case-pages/sharded-counts.md) and
[rolling rosters](./use-case-pages/rolling-rosters.md) show how to verify the
full set of publisher assignments and obtain one distinct count for a round.
A sharded policy can set `minCircles` to `1` for several events from the same
roster. A rolling policy can require both roster snapshots, with one publisher
appointed to each.

The [advisory voting example](./use-case-pages/anonymous-group-decisions.md)
pins a signed motion and an unscoped electorate. Collect ballots with
`acceptBallot()` and an atomic store keyed by motion id and key image. Enforce
the closing time on the collector's clock, then take a consistent snapshot
for `buildTally()` and verify the organiser-signed result with `verifyTally()`.

The [credential co-signing example](./use-case-pages/anonymous-credential-attestation-cosigning.md)
verifies a direct NIP-VA credential alongside an anonymous NIP-85 endorsement.
Use `verifyCredentialPresentation()` with the configured class, issuer, circle
and publisher keys, an authoritative observation of the issuer's current
record and the decoded NIP-98 request. Keep the status observation and issued
challenge under verifier control. Make `consumeChallenge` a transaction that
matches the issued record, checks the supplied deadline and consumes the nonce
exactly once before acting on the result.

[`examples/admission-gate.ts`](../examples/admission-gate.ts) shows the
reference relay/community admission handshake. It does not change the NIP-85
kind 30382 vouch. The relay or community creates an admission challenge, the
applicant signs a presentation, and `verifyAdmissionRequest()` verifies that
presentation together with the existing signed vouch and deployment bundle.

[`examples/admission-gate-relay.ts`](../examples/admission-gate-relay.ts) is
the opt-in live relay smoke test for that handshake. It publishes the signed
kind 30382 admission vouch to `wss://relay.primal.net`, publishes the signed
deployment bundle as a separate NIP-78 kind 30078 application data event, fetches
both objects back by id, and verifies the fetched material. Kind 30078 is only a
transport wrapper for the signed bundle; it is not a NIP-85 assertion and does
not change the vouch.

For private community admission, configure `createAnonymousAdmissionGate()`
with the exact audience, period and fixed approved roster. Store each issued
challenge before answering the client. Consume it and grant the session
atomically, checking the deadline and revocation using the store's clock.
Keep a revoked key image spent until the period expires.

The SQLite reference checks the session's signed NIP-98 post request and
applies revocation, expiry, write delays, replay protection and quotas inside
the write transaction. Run its loopback integration before adapting the
service. Configure private transport and the community's own enrolment,
moderation and retention policies. [Private community admission recipe](./use-case-pages/relay-community-admission.md)

## Fail closed

A production verifier should reject, or move to manual review, when:

- no accepted circle list or manifest is configured;
- no trusted bundle publisher is configured;
- the deployment bundle is unsigned, expired, tampered, or signed by the wrong
  publisher;
- a manifest is expired, revoked, superseded, or does not allow the profile;
- the assertion is about a different subject;
- the assertion is stale;
- the proof is not v2 for a profile that requires v2;
- the subject is a pubkey inside the `veil-ring` and the policy needs a score
  free of the subject's own vote. The profile verifiers already set one
  signature aside for the subject's own when they count signers, but the vote
  can still sit in the score. No profile or policy option carries
  `rejectSubjectInRing`, so call `verifyProof` with it yourself, which rejects
  such a proof;
- the metric is missing, non-numeric, outside range, or unexpected;
- required companion evidence is missing, failed, stale, malformed, or for a
  different canonical subject;
- the relay returned an unsigned or tampered signed event;
- the policy names its publishers and the event was signed by another key, or
  the list of publishers is empty or malformed;
- a federation has too few circles, mixed scopes, or overlapping contributors
  counted incorrectly, holds no assertion from a circle the policy requires, or
  holds a circle's assertion with fewer signers than the profile's per-circle
  number;
- a bundle whose policy uses `requiredCircleIds` or `minSignersPerCircle` is
  version 1, or a verifier that does not read those fields was given a version
  2 bundle;
- an admission challenge is expired, replayed, for the wrong audience, or signed
  by a pubkey that does not match the vouched applicant.

## Operational controls

These checks do not replace governance. Keep a separate policy for circle
admission, rotation, revocation, evidence handling, appeals, and incident
response. See [circle governance](./circle-governance.md).

## Rotation and revocation

Use manifests to rotate circles without trusting old rings forever:

- publish a new manifest with a new member list and `supersedes` containing the
  old circle ID;
- put compromised or retired circle IDs in `revokedCircleIds`;
- keep `expiresAt` short for high-risk workflows;
- leave `allowSupersededCircleIds` disabled unless the deployment is explicitly
  verifying historical evidence.

Raw `acceptedCircleIds` still work for backwards compatibility, but manifests
are safer because the verifier can reject expired, revoked, wrong-profile, and
superseded circles automatically.

A manifest is deployment configuration. Load it from a trusted release, signed
configuration bundle, or operator-controlled policy source; do not treat an
untrusted manifest fetched from a relay as authority to accept a circle.
