# nostr-veil use cases

nostr-veil is a proof layer for anonymous, threshold-backed NIP-85 assertions.
It can say:

- these metrics were contributed by distinct members of this public trust circle;
- the published aggregate matches the signed contributions;
- optional proof v2 binds the proof to the assertion kind and subject hint tag;
- scoped federations can count overlapping contributors once across circles.

It does not decide whether a circle is socially legitimate, whether a claim is
true, whether an off-chain package or domain is safe, or whether a verifier
should act on the score. Those are application policy decisions.

Each worked page is written as an implementation profile: choose the subject,
pick the helper, define the metric meaning, require the right proof version,
then add the operational controls that sit outside the cryptographic proof.
The built-in `USE_CASE_PROFILES` expose the same safety boundary as
machine-readable metadata: `proofClaims`, `proofLimitations`,
`requiredControls`, and `recommendedActions`.

When defining a new profile, run `validateUseCaseProfileDefinition(profile)`
before using it in a deployment policy. Validation errors mean the verifier will
not be able to check the claimed NIP-85 route correctly. Warnings flag softer
risks such as overclaiming proof semantics or omitting the real-world controls
that make a score safe to act on.

For production deployments, use the machine-readable profiles and safe verifier
from `nostr-veil/profiles` through an explicit deployment policy:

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
const subject = canonicalNpmPackageSubject('nostr-veil', '0.14.0')
const reviewerPubkeys = [alicePubkey, bobPubkey, carolPubkey].sort()
const circle = createCircleManifest({
  issuedAt: now,
  expiresAt: now + 900,
  members: reviewerPubkeys,
  name: 'Package reviewers',
  profileIds: [RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE.id],
  purpose: 'Release safety review',
})
const policy = createDeploymentPolicy(RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE, {
  circleManifests: [circle],
  companionEvidence: packageReleaseCompanionEvidenceRequirements(subject, { maxAgeSeconds: 300 }),
  expectedSubject: subject,
  metricPolicies: {
    rank: { required: true, min: 0, max: 100, integer: true },
  },
  rejectUnknownMetrics: true,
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
const report = verifyProductionDeploymentReport(assertion, bundle, {
  companionEvidence,
  now,
  trustedPublishers: trustedPolicyPublishers,
})

if (!report.valid) throw new Error(report.issues.map(issue => issue.code).join(', '))

for (const control of report.profile.requiredControls) {
  auditControl(control.risk, control.control)
}
```

Use the companion-evidence collector helpers for supported package, provider,
and list profiles when the library can fetch or normalise the observation:
`collectPackageReleaseCompanionEvidence()`,
`collectNip05DomainCompanionEvidence()`, and
`collectListLabelerCompanionEvidence()`. Use the resolver helpers when your
application already collected the registry, service, DNS, relay, or sampling
observations itself. Hand-written evidence records are useful for fixtures and
custom integrations, but production code should derive them from real
observations and fail closed when they are missing or stale.

See [circle governance](./circle-governance.md) for the operational controls
that make a circle safe to trust, and
[production deployment](./production-deployment.md) and
[flagship deployments](./flagship-deployments.md) for concrete production
profiles and verifier recipes.

## NIP-85 kind reference

NIP-85 defines trusted assertion event kinds by subject route:

| Subject route | NIP-85 kind | Meaning | Subject hint |
| --- | --- | --- | --- |
| User pubkey | 30382 | User assertion | `p` |
| Event id | 30383 | Event assertion | `e` |
| Addressable event | 30384 | Addressable event assertion | `a` |
| NIP-73 or external identifier | 30385 | Identifier assertion | `k` |
| Provider declaration | 10040 | Trusted service provider declaration | provider tags |

See the [NIP-85 trusted assertions spec](https://nips.nostr.com/85).

## Implementation pattern

For any supported use case:

1. Define the trust circle and how members are admitted.
2. Pick the NIP-85 assertion kind that matches the subject.
3. Collect anonymous contributions from circle members.
4. Aggregate the contributions into a NIP-85 event.
5. Sign and publish the aggregate like any other Nostr event.
6. Verify with `verifyProof`, and require proof v2 for workflows that rely on
   kind/subject binding. For a pubkey subject (kind 30382), compare
   `independentSigners` rather than `distinctSigners` against your threshold, or
   pass `rejectSubjectInRing: true`: a subject inside its own ring may have
   signed for itself, and the proof cannot say. The profile verifiers hold
   `minDistinctSigners` to `independentSigners` for you.
7. Name the aggregate function you expect with `requireAggregate`. The publisher
   chooses the `veil-agg` tag and the circle does not sign it, so the same
   signatures can be republished as a `max` or a `min` and still verify. The
   built-in profiles pin it for you: `median` for a score, and `sum` for a
   tally and for the profiles that count signers.

Use proof v2 for new non-user workflows:

```ts
const assertion = aggregateIdentifierContributions(
  circle,
  'npm:nostr-veil@0.14.0',
  '0',
  contributions,
  { proofVersion: 'v2' },
)

const proof = verifyProof(assertion, { requireProofVersion: 'v2', requireAggregate: 'median' })
```

`rank` is the safest cross-kind metric today. In strict validation it must be a
number from 0 to 100. If an application gives `rank` a specialised meaning, such
as "release safety" or "source confidence", document that meaning in the client
or provider profile.

## Subject choices

| Subject | NIP-85 kind | Helper | Subject tag |
| --- | --- | --- | --- |
| User pubkey | 30382 user assertion | `aggregateContributions` | `p` |
| Event id | 30383 event assertion | `aggregateEventContributions` | `e` |
| Addressable event, such as a long-form note or list | 30384 addressable event assertion | `aggregateAddressableContributions` | `a` |
| External identifier, such as a package, domain, relay, or vendor id | 30385 NIP-73/external identifier assertion | `aggregateIdentifierContributions` | `k` |

For kind 30385, NIP-85 asks for a NIP-73 `k` tag: the identifier type, such as
`web`, `isbn`, `geo`, `doi`, `podcast:guid` or `<blockchain>:tx`. The
strict validation and `aggregateIdentifierContributions` accept any `k` of 1 to
64 printable ASCII characters without spaces (`buildIdentifierAssertion` does not validate it), and proof
v2 binds it. The built-in profiles in `nostr-veil/profiles` mostly use decimal
values instead (`k = 0` for application-private identifiers, `k = 10002` for
relays and services, `k = 38172` for Cashu mints, `k = 13194` for Lightning
service providers and wallet back ends, `k = 9734` for scam payee flags,
`k = 1984` for hazard and near-miss reports, `k = 30166` for censorship and
outage sightings, `k = 10166` for relay reachability probe committees,
`k = 1063` for threat-intelligence sightings, `k = 40000` for MCP servers,
agent tools, and skills, `k = 40001` for reproducible-build confirmations,
`k = 40002` for release and merge sign-offs, `k = 40003` for road hazard
reports from vehicles and sensors, `k = 40004` for employers, `k = 40005`
for letting agents, landlord businesses, and contractors, `k = 40006` for
exchanges, custodians, and trading platforms, `k = 40007` for hardware,
hosting, and VPN providers, `k = 40008` for investors, funders, and grant
programmes, `k = 40009` for forecasting and Delphi panels, `k = 40010` for
member surveys, `k = 1068` for team pulses, `k = 1621` for estimation rounds,
`k = 40011` for threshold warrant canaries, `k = 40012` for dead-man quorums,
`k = 40013` for circle liveness, `k = 40014` for confidence renewals, and
`k = 40015` for emergency pause calls).
That is a nostr-veil profile convention
for subjects NIP-73 has no type for, not a NIP-73 type and not a Nostr-wide
registry. Proof
v2 binds `k`, so new built-in identifier profiles get a namespace of their own
wherever their subjects overlap another profile's: a Nostr kind for that class
of subject where there is one, a NIP-73 type where one fits, and otherwise a
number from 40000 upwards, outside every NIP-01 kind range. `k` is not part of
an event's relay address, which is its kind, author, and `d` tag, so one
publisher's assertions about the same subject under two namespaces replace one
another on relays: publish each profile under a key of its own. A profile for a
subject NIP-73 does have a type for names that type: the counterfeit and
product-safety profile uses `web`, because its subject is a plain URL, the
venue profile uses `geo`, because its subject is a geohash, and the research
paper profile uses `doi`, because its subject is a DOI.

Use the canonical subject helpers from `nostr-veil/profiles` where one exists.
They keep package, repository, maintainer, service, NIP-05, LNURLp, NIP-96,
relay, domain, vendor, source, credential-verifier, DOI, and geohash
identifiers in one verifier-compatible form before reviewers sign.
`canonicalDoiSubject` and `canonicalGeoSubject` write a subject as NIP-73 does,
`doi:<DOI name>` and `geo:<geohash>`, and throw, rather than guess, on input
they cannot take as one, such as a URL or a percent-encoded DOI.

## Detailed pages

Each page works through the subject shape, helper calls, metrics, verification,
security boundary, and policy choices for one use case:

| Use case | Status | Page |
| --- | --- | --- |
| User reputation and abuse reporting | Supported today | [user reputation and abuse reporting](./use-case-pages/user-reputation-abuse-reporting.md) |
| Source corroboration | Supported today | [source corroboration](./use-case-pages/source-corroboration.md) |
| Event and claim verification | Supported today | [event and claim verification](./use-case-pages/event-claim-verification.md) |
| Article, research, and long-form review | Supported today | [article and research review](./use-case-pages/article-research-review.md) |
| Relay and service reputation | Supported today | [relay and service reputation](./use-case-pages/relay-service-reputation.md) |
| Vendor and marketplace signals | Supported today | [vendor and marketplace signals](./use-case-pages/vendor-marketplace-signals.md) |
| Release, package, and maintainer reputation | Supported today | [release, package, and maintainer reputation](./use-case-pages/release-package-maintainer-reputation.md) |
| Reproducible-build confirmations | Supported today | [reproducible-build confirmations](./use-case-pages/reproducible-build-confirmations.md) |
| Vulnerability confirmation before disclosure | Supported today | [vulnerability confirmation before disclosure](./use-case-pages/vulnerability-confirmation-before-disclosure.md) |
| Release and merge sign-off quorums | Supported today | [release and merge sign-off quorums](./use-case-pages/release-merge-signoff-quorums.md) |
| Model weights, data sets, and firmware images | Supported today | [model, data set, and firmware review](./use-case-pages/model-dataset-firmware-review.md) |
| Concerns about a maintainer or a key | Supported today | [concerns about a maintainer or a key](./use-case-pages/maintainer-key-concerns.md) |
| NIP-05, domain, and service-provider trust | Supported today | [NIP-05 and domain trust](./use-case-pages/nip05-domain-service-provider-trust.md) |
| Verifier and issuer legitimacy | Supported today | [verifier and issuer legitimacy](./use-case-pages/verifier-issuer-legitimacy.md) |
| Community list, labeler, and moderation-list reputation | Supported today | [list, labeler, and moderation-list reputation](./use-case-pages/list-labeler-moderation-list-reputation.md) |
| Federated moderation | Supported today | [federated moderation](./use-case-pages/federated-moderation.md) |
| Coalition head-counts | Supported today | [coalition head-counts](./use-case-pages/coalition-head-counts.md) |
| Sharded counts | Supported today | [sharded counts](./use-case-pages/sharded-counts.md) |
| Rolling rosters | Supported today | [rolling rosters](./use-case-pages/rolling-rosters.md) |
| Privacy-preserving onboarding | Supported today | [privacy-preserving onboarding](./use-case-pages/privacy-preserving-onboarding.md) |
| AI agent trust and vouching | Supported today | [AI agent trust and vouching](./use-case-pages/ai-agent-trust.md) |
| Grant, funding, and proposal review | Supported today | [grant, funding, and proposal review](./use-case-pages/grant-funding-proposal-review.md) |
| Ecash mint reliability | Supported today | [ecash mint reliability](./use-case-pages/ecash-mint-reliability.md) |
| Lightning service providers and wallet back ends | Supported today | [Lightning service providers and wallet back ends](./use-case-pages/lightning-service-providers-wallet-backends.md) |
| DVMs and paid APIs | Supported today | [DVMs and paid APIs](./use-case-pages/dvm-paid-api-reputation.md) |
| Client apps and NIP-89 handlers | Supported today | [client apps and NIP-89 handlers](./use-case-pages/client-app-nip89-handler-review.md) |
| MCP servers, agent tools, and skills | Supported today | [MCP servers, agent tools, and skills](./use-case-pages/mcp-agent-tool-skill-review.md) |
| Misconduct reports that surface at a threshold | Supported today | [misconduct reports](./use-case-pages/misconduct-reports-threshold.md) |
| Scam payee flags | Supported today | [scam payee flags](./use-case-pages/scam-payee-flags.md) |
| Hazard and near-miss reports | Supported today | [hazard and near-miss reports](./use-case-pages/hazard-near-miss-reports.md) |
| Counterfeit and product-safety reports | Supported today | [counterfeit and product-safety reports](./use-case-pages/counterfeit-product-safety-reports.md) |
| Censorship and outage sightings | Supported today | [censorship and outage sightings](./use-case-pages/censorship-outage-sightings.md) |
| Petitions and open letters | Supported today | [petitions and open letters](./use-case-pages/petitions-open-letters.md) |
| Co-signed advisories and statements | Supported today | [co-signed advisories and statements](./use-case-pages/co-signed-advisories-statements.md) |
| Leak authentication | Supported today | [leak authentication](./use-case-pages/leak-authentication.md) |
| Multi-source confirmation | Supported today | [multi-source confirmation](./use-case-pages/multi-source-confirmation.md) |
| Field confirmations of an incident | Supported today | [field confirmations of an incident](./use-case-pages/field-incident-confirmations.md) |
| Classifieds and single listings | Supported today | [classifieds and single listings](./use-case-pages/classified-listing-review.md) |
| Clients who post jobs and bounties | Supported today | [clients who post jobs and bounties](./use-case-pages/job-bounty-client-reputation.md) |
| Moderated communities | Supported today | [moderated communities](./use-case-pages/moderated-community-review.md) |
| Wiki entries and competing forks | Supported today | [wiki entries and competing forks](./use-case-pages/wiki-entry-fork-review.md) |
| Protocol proposals | Supported today | [protocol proposals](./use-case-pages/protocol-proposal-review.md) |
| Relay reachability probe committees | Supported today | [relay reachability probe committees](./use-case-pages/relay-probe-committees.md) |
| Evaluator panels for model outputs | Supported today | [evaluator panels](./use-case-pages/evaluator-panels.md) |
| Agent fleet flags | Supported today | [agent fleet flags](./use-case-pages/agent-fleet-flags.md) |
| Road hazard reports from vehicles and sensors | Supported today | [road hazard reports](./use-case-pages/vehicle-sensor-hazard-reports.md) |
| Threat-intelligence sightings | Supported today | [threat-intelligence sightings](./use-case-pages/threat-intel-sightings.md) |
| Community moderators and admins | Supported today | [community moderators and admins](./use-case-pages/community-moderator-review.md) |
| Employers | Supported today | [employers](./use-case-pages/employer-staff-review.md) |
| Letting agents, landlord businesses, and contractors | Supported today | [letting agents, landlord businesses, and contractors](./use-case-pages/letting-agent-contractor-review.md) |
| Courses and teachers | Supported today | [courses and teachers](./use-case-pages/course-run-review.md) |
| Events and talks | Supported today | [events and talks](./use-case-pages/event-talk-review.md) |
| Exchanges, custodians, and trading platforms | Supported today | [exchanges, custodians, and trading platforms](./use-case-pages/exchange-custodian-review.md) |
| Hardware, hosting, and VPN providers | Supported today | [hardware, hosting, and VPN providers](./use-case-pages/hardware-hosting-vpn-provider-review.md) |
| Investors, funders, and grant programmes | Supported today | [investors, funders, and grant programmes](./use-case-pages/funder-grant-programme-review.md) |
| Venues and places | Supported today | [venues and places](./use-case-pages/venue-safety-access-review.md) |
| Research papers | Supported today | [research papers](./use-case-pages/research-paper-review.md) |
| Morale, safety-culture, and satisfaction pulses | Supported today | [morale, safety-culture, and satisfaction pulses](./use-case-pages/team-pulses.md) |
| Forecasting and Delphi panels | Supported today | [forecasting and Delphi panels](./use-case-pages/forecasting-delphi-panels.md) |
| Estimation rounds | Supported today | [estimation rounds](./use-case-pages/estimation-rounds.md) |
| Peer bonus scores | Supported today | [peer bonus scores](./use-case-pages/peer-bonus-scores.md) |
| Member surveys | Supported today | [member surveys](./use-case-pages/member-surveys.md) |
| Threshold warrant canaries | Supported today | [threshold warrant canaries](./use-case-pages/threshold-warrant-canaries.md) |
| Dead-man quorums | Supported today | [dead-man quorums](./use-case-pages/dead-man-quorums.md) |
| Circle liveness | Supported today | [circle liveness](./use-case-pages/circle-liveness.md) |
| Confidence renewals | Supported today | [confidence renewals](./use-case-pages/confidence-renewals.md) |
| Emergency pause calls | Supported today | [emergency pause calls](./use-case-pages/emergency-pause-calls.md) |
| Competition and hackathon entries | Supported today | [competition and hackathon entries](./use-case-pages/competition-hackathon-entries.md) |
| Blind marking and peer assessment | Supported today | [blind marking and peer assessment](./use-case-pages/blind-marking-peer-assessment.md) |
| Referee reports with a proven reviewer pool | Supported today | [referee reports with a proven reviewer pool](./use-case-pages/referee-reports-reviewer-pool.md) |
| Reference checks | Supported today | [reference checks](./use-case-pages/reference-checks.md) |
| Anonymous entries, claimable later | Supported today | [anonymous entries, claimable later](./use-case-pages/claimable-anonymous-entries.md) |
| Anonymous credential or attestation co-signing | Future profile | [anonymous credential co-signing](./use-case-pages/anonymous-credential-attestation-cosigning.md) |
| Relay or community admission | Supported admission gate; full anonymous profile future | [relay or community admission](./use-case-pages/relay-community-admission.md) |
| Anonymous group decisions and voting | Future profile; supported tally building block today | [anonymous group decisions](./use-case-pages/anonymous-group-decisions.md) |

The runnable cross-check for these shapes is
[`examples/use-cases.ts`](../examples/use-cases.ts).
The collector cross-check for package, NIP-05/domain, and list/labeler
companion evidence is
[`examples/companion-evidence-live.ts`](../examples/companion-evidence-live.ts).

## Supported today

### User reputation and abuse reporting

- Use: kind 30382 user assertion.
- Subject: the account pubkey in `d`, optionally mirrored in `p`.
- Metrics: `rank`, which every assertion must carry from at least the signer
  threshold of reviewers, and optionally `reports_cnt_recd` and
  `reports_cnt_sent` alongside it. For a count of reports on its own, use a
  count profile such as
  [misconduct reports](./use-case-pages/misconduct-reports-threshold.md) or
  [concerns about a maintainer or a key](./use-case-pages/maintainer-key-concerns.md).
- Proof: proof v2 is supported, but v1 remains compatible.
- Example subject: `npub...` decoded to a 64-char hex pubkey.

This is the straightforward case: a moderation or trust circle rates a user
without naming which moderators or peers contributed. It supports abuse reports,
trust scores, trader reputation, and community standing.

Boundary: the proof does not establish that abuse happened. Cover that with the
community's evidence process, appeal path, report retention policy, and circle
admission rules. nostr-veil supplies the anonymous threshold signal those
processes can act on.

### Source corroboration

- Use: kind 30382 when the source has a Nostr pubkey, or kind 30385 for an
  external source identifier.
- Subject: the source pubkey or an agreed identifier such as
  `source:newsroom-a:case-2026-05`.
- Metrics: `rank` as confidence or reliability.
- Proof: proof v2 recommended for identifier subjects.

An editorial circle can say that enough trusted people have dealt with a source
or document trail before. This gives an editor a verifiable threshold signal
without storing the names of everyone who vouched.

Boundary: the proof is not a fact-check of the source's claim. Cover truth,
safety, and operational security with separate editorial review, evidence
handling, secure contact channels, and timing hygiene. nostr-veil supplies the
anonymous corroboration signal.

### Event and claim verification

- Use: kind 30383 event assertion.
- Subject: the event id in `d` and `e`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions`.
- Metrics: `rank`, and optionally `comment_cnt`, `quote_cnt`, `repost_cnt`,
  `reaction_cnt`, `zap_cnt`, or `zap_amount` alongside it.
- Proof: proof v2 recommended.

Fact-checkers, moderators, or review circles can score a specific note, claim,
or announcement event. Clients can show the aggregate beside the event and
verify that a threshold of the circle contributed.

Boundary: the proof does not make the event objectively true. Cover methodology,
evidence, corrections, and dispute handling in the fact-checking profile.
nostr-veil binds the circle's assessment to a specific event id.

### Article, research, and long-form review

- Use: kind 30384 addressable assertion.
- Subject: a NIP-33 address in `d` and `a`, for example
  `30023:<author-pubkey>:paper-1`.
- Helper: `contributeAddressableAssertion` and
  `aggregateAddressableContributions`.
- Metrics: `rank`, and optionally `comment_cnt`, `quote_cnt`, `repost_cnt`,
  `reaction_cnt`, `zap_cnt`, or `zap_amount` alongside it.
- Proof: proof v2 recommended.

This covers long-form notes, research artefacts, grant applications, and any
other addressable Nostr object. A reviewer can be counted without being exposed
to the author, sponsor, or audience.

### Relay, service, vendor, and marketplace reputation

- Use: kind 30385 identifier assertion for non-Nostr subjects; kind 30382 if
  the vendor is just a Nostr pubkey.
- Subject: an agreed identifier such as `relay:wss://relay.example.com`,
  `vendor:market.example:alice`, or `service:blossom:example.com`.
- Canonical helpers: `canonicalRelaySubject`, `canonicalServiceSubject`, and
  `canonicalVendorSubject`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metrics: `rank`, and optionally `comment_cnt` or `reaction_cnt` alongside it.
- Proof: proof v2 recommended.

This lets clients compare relays, bots, moderation services, vendors, or
marketplace counterparties without forcing reviewers to reveal themselves.

Boundary: a single circle's score is not a universal registry. Cover registry
authority with application profiles, circle discovery, freshness rules, and
client policy. The assertion is portable because it is a Nostr event; its social
authority comes from the chosen circle.

### Release, package, and maintainer reputation

- Use: kind 30385 identifier assertion for packages, releases, repositories, or
  maintainers.
- Subject examples: `npm:nostr-veil@0.14.0`,
  `package-digest:npm:nostr-veil@0.14.0:sha256:<hex>`,
  `git:https://github.com/forgesworn/nostr-veil@36f74b0`, or
  `maintainer:github:forgesworn`.
- Canonical helpers: `canonicalNpmPackageSubject`,
  `canonicalPackageDigestSubject`, `canonicalGitRepositorySubject`,
  `canonicalGithubRepositorySubject`, and `canonicalMaintainerSubject`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metrics: `rank` as safety, review confidence, or maintenance confidence.
- Proof: proof v2 recommended.

Security reviewers can flag risky releases, compromised packages, suspicious
maintainer changes, or strong audit outcomes without exposing every reviewer to
the project, sponsor, or attacker.

Boundary: nostr-veil does not scan code or prove supply-chain safety. Cover
that with provenance, signatures, SBOMs, reproducible builds, CI, static
analysis, and human audit policy. In production, require those checks as
`companionEvidence` such as `npm-provenance`, `sbom`, and
`vulnerability-feed` before surfacing a reviewed-release signal. nostr-veil
carries the threshold-backed reviewer signal.

### Reproducible-build confirmations

- Use: kind 30385 identifier assertion, with `k = 40001`.
- Subject: the digest of the published artefact, such as
  `package-digest:npm:@example/widget@1.4.2:sha256:<hex>`.
- Canonical helper: `canonicalPackageDigestSubject`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Metric: `rank` as a confirmation, exactly 1 from each rebuilder whose digest
  matched, so the published `rank` is the count of matching rebuilds.
- Proof: proof v2.

Independent rebuilders confirm that they got the published digest, and a
verifier checks how many did before it installs the artefact.

Boundary: a reproducible build of a backdoored source reproduces the backdoor,
and a rebuilder whose digest differs does not sign. Cover the code with audit
and provenance, and give rebuilders a separate route to report a mismatch. See
[reproducible-build confirmations](./use-case-pages/reproducible-build-confirmations.md).

### Vulnerability confirmation before disclosure

- Use: kind 30383 event assertion.
- Subject: the id of the advisory event, which the reporter signs and keeps
  private until disclosure.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions`.
- Metric: `rank` as a reproduction score in coarse steps (100, 50, or 0),
  aggregated by median.
- Proof: proof v2.

A vetted panel scores its reproduction of a report, and the vendor learns how
many researchers confirmed it.

Boundary: before disclosure, publish nothing that names the product: no
package, repository, version, digest, or advisory identifier, and no ring
formed for one product. Hand the assertion to the vendor privately and publish
it with the advisory at disclosure. The proof carries reproduction scores, not
proof that the vulnerability is real. See
[vulnerability confirmation before disclosure](./use-case-pages/vulnerability-confirmation-before-disclosure.md).

### Release and merge sign-off quorums

- Use: kind 30385 identifier assertion, with `k = 40002`.
- Subject: the exact commit, such as
  `git:https://github.com/<owner>/<repo>@<full-commit-id>`.
- Canonical helpers: `canonicalGithubRepositorySubject` and
  `canonicalGitRepositorySubject`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Metric: `rank` as a sign-off, exactly 1 from each maintainer who approves,
  so the published `rank` is the number of sign-offs.
- Proof: proof v2.

A quorum of maintainers signs off on a merge or a release, and a verifier
checks how many approved.

Boundary: the proof shows that maintainers signed, not that they reviewed, and
it cannot show an objection. Pin the full commit id as the expected subject,
and keep CI, branch protection, release signatures, and provenance as separate
gates. See
[release and merge sign-off quorums](./use-case-pages/release-merge-signoff-quorums.md).

### Model weights, data sets, and firmware images

- Use: kind 30383 event assertion.
- Subject: the id of a NIP-94 file metadata event (kind 1063) whose `x` tag is
  the file's SHA-256.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions`.
- Metric: `rank` as a review score under the circle's checklist for that class
  of file.
- Proof: proof v2.

A review circle scores the exact file that people will load, train on, or
flash.

Boundary: the verifier must hash the file and compare it with the event's `x`
tag, and the score does not show the file is safe or lawful to use. Keep vendor
signature checks, sandboxed loading, and staged rollout. See
[model, data set, and firmware review](./use-case-pages/model-dataset-firmware-review.md).

### Concerns about a maintainer or a key

- Use: kind 30382 user assertion.
- Subject: the pubkey of a maintainer, or of a key that signs releases.
- Canonical helper: `canonicalPubkeySubject`.
- Helper: `contributeAssertion` and `aggregateContributions` with
  `{ aggregate: 'sum' }`.
- Metric: `reports_cnt_recd` as a concern, exactly 1 from each member who
  raised one, so the published value is the number of concerns.
- Proof: proof v2.

Maintainers raise concerns about a key, and the collector publishes the count
only once enough of them share it.

Boundary: the count names a person's key and says nothing about what the
concern is or whether it is right. Keep it inside a governed incident process
with evidence, a response from the key holder, and appeal, and publish it on
public relays only if that process decides to. See
[concerns about a maintainer or a key](./use-case-pages/maintainer-key-concerns.md).

### NIP-05, domain, and service-provider trust

- Use: kind 30385 identifier assertion.
- Subject examples: `nip05:alice@example.com`, `domain:example.com`,
  `lnurlp:alice@example.com`, or `nip96:https://upload.example.com`.
- Canonical helpers: `canonicalNip05Subject`, `canonicalDomainSubject`,
  `canonicalLnurlpSubject`, `canonicalNip96Subject`, and
  `canonicalServiceSubject`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metrics: `rank`.
- Proof: proof v2 recommended.

Circles can rate identity domains, NIP-05 providers, upload services, payment
endpoints, or other external identifiers. This is useful when the thing being
scored is not a single Nostr pubkey.

Boundary: nostr-veil does not prove domain control. Cover that with DNS, HTTPS,
NIP-05, LNURL, or service-specific verification. In production, require those
checks as `companionEvidence` such as `nip05-resolution`, `https-probe`, and
`dns-owner-check`. nostr-veil carries the circle's assessment of the identifier
after those checks.

### Verifier and issuer legitimacy

- Use: kind 30385 identifier assertion.
- Subject examples: `verifier:proof-of-person:in-person:<pubkey>`,
  `verifier:proof-of-residency:document-check:<pubkey>`, or a verifier-service
  subject when the credential class and method are fixed in policy.
- Canonical helper: `canonicalVerifierSubject`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metrics: `rank` as verifier confidence, issuer confidence, witness quality,
  or method reliability.
- Proof: proof v2 recommended.

Communities can answer "who verifies the verifier?" without turning verifier
reviewers into public targets. A verifier can be accepted for one credential
class and method, such as in-person proof-of-person, without being accepted for
another class, such as document-checked residency.

Boundary: nostr-veil does not prove that a verifier performed a concrete
credential ceremony correctly or that an issued credential is true. Cover that
with verifier onboarding, audit, holder binding, challenge/presentation,
expiry, revocation, appeals, and incident response. nostr-veil carries the
anonymous threshold legitimacy signal for the verifier subject.

### Community list, labeler, and moderation-list reputation

- Use: kind 30384 if the list or labeler profile is an addressable Nostr event;
  kind 30382 if scoring the operator pubkey; kind 30385 if scoring an external
  feed or service.
- Subject examples: `30000:<pubkey>:trusted-relays`,
  `30000:<pubkey>:mute-list`, or `labeler:https://labels.example.com/main`.
- Helpers: `aggregateAddressableContributions`, `aggregateContributions`, or
  `aggregateIdentifierContributions` depending on the subject.
- Metrics: `rank`, and optionally the addressable count metrics `reaction_cnt`,
  `comment_cnt`, `quote_cnt`, `repost_cnt`, or `zap_cnt` alongside it.
- Proof: proof v2 recommended for typed helpers.

Users can compare curation sources without creating a public graph of everyone
who reviews labelers, moderation lists, filter feeds, or community lists.

Boundary: nostr-veil does not prove the list contents are correct or current.
In production, require `companionEvidence` such as `list-revision-fetch`,
`sample-review`, and `correction-channel` before preferring a curation source.

### Federated moderation

- Use: any supported assertion kind, but every circle must use the same subject
  and the same `scope`.
- Subject: usually a user pubkey or event id.
- Helper: create scoped circles with `createTrustCircle(members, { scope })`,
  aggregate each circle's event, then call `verifyFederation`.
- Scope format: lowercase slug using letters, digits, dot, hyphen, or
  underscore, for example `moderation.federation.example`.
- Metrics: whatever the underlying assertion kind supports, for
  `verifyFederation` alone. The built-in profile takes `rank`, given by at
  least its threshold of distinct members across the circles, and optionally
  `reports_cnt_recd` alongside it, and its verifier refuses an assertion that
  holds any other signed metric unless the deployment policy names it in
  `metricPolicies`.
- Circles: a federation is checked over the assertions it is given. Where every
  circle the policy accepts must take part, set the profile's
  `federation.minCircles` to the number of circles it accepts. To require
  named circles, list them in the policy's `requiredCircleIds`, with their
  publishers in `acceptedPublishers`, so that only the named publishers'
  assertions count. To hold each circle to its own number of signers, set
  `federation.minSignersPerCircle` in the profile.

Federation counts distinct keys across several circles. A key that signs the
same subject under a shared scope carries the same key image across the
circles, so it contributes once to the distinct signer count.

Shared scope exposes signing overlap. Knowledge of the published rosters can
narrow a signer's identity, especially where their intersection is small. Use
separate scopes when that overlap should stay private.

### Coalition head-counts

Each enrolled organisation publishes a kind 30383 sum assertion about the
coalition's roll-call event. Every confirming key contributes exactly one.
The policy requires named circles and a minimum number of signers in each.
The worked verifier also checks the expected scope and the publisher assigned
to each circle. Read the coalition total from the federation's distinct signer
count. In the example, eight signatures represent seven participating keys.
See [coalition head-counts](./use-case-pages/coalition-head-counts.md).

### Sharded counts

Use separate publisher keys to carry several kind 30383 assertions about the
same count under one scope and one full roster. The policy requires one
circle, and the example checks the complete shard publisher set. Read the
distinct signer count once across all the shards. See
[sharded counts](./use-case-pages/sharded-counts.md).

### Rolling rosters

When an approved roster expands during a round, publish one assertion for
each snapshot under the same subject and scope. Require both circle IDs and
their assigned publishers. A retained key that signs in both counts once.
See [rolling rosters](./use-case-pages/rolling-rosters.md).

### Privacy-preserving onboarding

- Use: kind 30382 user assertion for the candidate account.
- Subject: the new account pubkey.
- Metrics: `rank` as admission confidence or community standing.
- Proof: proof v2 supported.

An existing circle can vouch that a new account passed its admission policy
without publishing which members vouched. The new account can point clients or
communities at that assertion.

This is not anonymous gated access by itself. Use it as a portable admission
signal today; add a separate challenge/response access handshake, expiry, and
revocation before calling it anonymous gated access.

### AI agent trust and vouching

- Use: kind 30382 user assertion for the agent's pubkey.
- Subject: the agent pubkey, in both `d` and `p`.
- Metrics: `rank` as confidence that the key is a legitimately operated agent
  of the named operator, or acceptable for the circle's purpose.
- Proof: proof v2 supported.

A human-curated circle, such as an operator's maintainers, a community's
reviewers, or a marketplace's verified users, can vouch for an agent key without
naming which humans vouched. An agent host, MCP server, bot, or relay policy
checks the proof before reading a DM, accepting a task, paying an invoice, or
admitting a key.

Agent keys are free, so a circle made only of agent keys is a Sybil farm and
nostr-veil adds nothing there. A verifier should accept a proof only when the
circle ID is on its accepted list, the publisher is trusted, or every ring
member is already trusted. The vouch does not show the agent is safe, unique, or
still controlled by its operator. One signature per agent per scope and
anonymous review of agents are building blocks, not profiles; see
[AI agent trust and vouching](./use-case-pages/ai-agent-trust.md).

### Grant, funding, and proposal review

- Use: kind 30383 for a proposal event, or kind 30384 for an addressable
  proposal record.
- Subject: the proposal event id or NIP-33 address.
- Metrics: `rank` as review score or confidence.
- Proof: proof v2 recommended.

Reviewers can score proposals, maintainers, milestones, or deliverables while
protecting themselves from pressure by applicants, sponsors, or communities.

### Ecash mint reliability

- Use: kind 30385 identifier assertion, with `k = 38172`.
- Subject: the mint URL as a service subject, such as
  `service:cashu-mint:https://mint.example.com`.
- Canonical helper: `canonicalServiceSubject`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metrics: `rank`.
- Proof: proof v2.

A circle of mint users or auditors scores a Cashu mint without any member
publishing which mint they use, as a signed NIP-87 recommendation would. Curate
one circle that scores many mints: the ring is public, so a circle of one
mint's users would publish who they are.

Boundary: the proof does not show the mint is solvent or will honour the next
redemption. Cover that with a live check before each deposit, small balances,
short expiry, and downgrade assertions. See
[ecash mint reliability](./use-case-pages/ecash-mint-reliability.md).

### Lightning service providers and wallet back ends

- Use: kind 30385 identifier assertion, with `k = 13194`.
- Subject examples: `service:nwc:wallet.example.com` or
  `service:lsp:lsp.example.com`.
- Canonical helper: `canonicalServiceSubject`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metrics: `rank`.
- Proof: proof v2.

Customers or node operators score a Lightning service provider (LSP) or a
hosted wallet back end, such as a Nostr Wallet Connect service, by host or URL.
A NIP-47 connection names a wallet service key that should be unique per
connection, so that key does not identify the provider. A Lightning address is
an identifier for NIP-05, domain, and service-provider trust; this profile
scores how the provider behind it runs its service.

Boundary: the proof does not show the next payment will succeed or that funds
the provider holds are safe. Cover that with payment probes, balance caps, fee
checks, and expiry. See
[Lightning service providers and wallet back ends](./use-case-pages/lightning-service-providers-wallet-backends.md).

### DVMs and paid APIs

- Use: kind 30382 user assertion.
- Subject: the service's pubkey in `d` and `p`. For a NIP-90 DVM, that is the
  key that signs its job results.
- Canonical helper: `canonicalPubkeySubject`.
- Helper: `contributeAssertion` and `aggregateContributions`.
- Metrics: `rank`.
- Proof: proof v2.

Paying customers of a service class score a DVM, or a paid API that acts under
a Nostr key, on whether it delivered. An API known only by its URL is a service
subject for relay and service reputation. The event has the same shape as an
agent vouch or a user reputation score about the same key, so the accepted
circle says which question was asked, and customer scores need a publisher key
of their own.

Boundary: the proof does not show the service will deliver the next job, and it
does not hide that a customer used the service: NIP-90 job requests are signed
by the customer. See [DVMs and paid APIs](./use-case-pages/dvm-paid-api-reputation.md).

### Client apps and NIP-89 handlers

- Use: kind 30384 addressable assertion.
- Subject: the app's NIP-89 handler record, `31990:<app-pubkey>:<d-tag>`.
- Canonical helper: `canonicalAddressSubject`.
- Helper: `contributeAddressableAssertion` and
  `aggregateAddressableContributions`.
- Metrics: `rank`.
- Proof: proof v2.

Security reviewers score an app by its handler record without the app's
authors learning who gave which score. The record is replaceable, so note the
revision the circle reviewed and treat a newer one as unreviewed.

Boundary: the proof does not inspect the app. Cover key handling, privacy, and
malware by reviewing builds and traffic before anyone scores. See
[client apps and NIP-89 handlers](./use-case-pages/client-app-nip89-handler-review.md).

### MCP servers, agent tools, and skills

- Use: kind 30385 identifier assertion, with `k = 40000`.
- Subject examples: `npm:@example/mcp-server-files@1.4.2`,
  `git:https://github.com/example/agent-skills@<commit>`, or
  `service:mcp:https://mcp.example.com/mcp`.
- Canonical helpers: `canonicalNpmPackageSubject`,
  `canonicalPackageDigestSubject`, `canonicalGitRepositorySubject`,
  `canonicalGithubRepositorySubject`, and `canonicalServiceSubject`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metrics: `rank`.
- Proof: proof v2.

Security reviewers score what a tool does once an agent can call it: what its
descriptions tell the model, what it reads, writes, and sends, and which
credentials it needs. The `40000` namespace keeps these reviews apart from
release reviews of the same package, which use `0`.

Boundary: the proof is not a scan or a sandbox. Score exact versions, digests,
or commits, compare a remote server's tool list with the reviewed one, and keep
sandboxing and approval for high-risk calls. For npm subjects the package
companion evidence (`npm-provenance`, `sbom`, `vulnerability-feed`) applies.
See [MCP servers, agent tools, and skills](./use-case-pages/mcp-agent-tool-skill-review.md).

### Flags and warnings

The next five profiles publish a flag only once enough distinct members have
raised it. The collector holds flags until the count reaches the threshold,
which is its promise, not the proof's, and it sees each flag as it arrives.
Every flag but a hazard report is exactly 1 under `sum`, bounded with
`{ min: 1, max: 1, integer: true, required: true }`, so the count equals
`distinctSigners` and no value of the metric can single out a member; refuse
a contribution that carries any other metric when collecting. The profile
verifier refuses an assertion that holds one, as it refuses any signed metric
the profile does not list unless the deployment policy names it in
`metricPolicies`. A bound of 0 to 1 would let a member who raised nothing count
towards the threshold.

What a surfaced flag shows is that the threshold of distinct members raised it.
It does not show the flag is right, that the members did not coordinate, or
that a subject with no flag is sound. It hides who raised a flag only while the
ring is well above the count, as a count equal to the size of the ring shows
that every member raised it, and only from those who cannot see who sent each
flag, so collect flags without the sender's identity. Nobody can withdraw a
flag or open a signature to find who raised one, so appeal is a process
outside the proof. The profiles keep the five-minute freshness window of every
built-in profile, so a flag goes stale five minutes after its `created_at` unless
the collector publishes it again: raise `maxAgeSeconds` where a flag should
persist. A verifier with a longer window keeps accepting a withdrawn flag until
that window has passed, so the collector sets each publication's NIP-40
`expiration` shortly after the next is due, which the profile verifier checks
whatever its window. The expiration bounds a flag's life only while the
collector is named in `acceptedPublishers`, as the circle does not sign the
tag.

### Misconduct reports that surface at a threshold

- Use: kind 30382 user assertion.
- Subject: the pubkey of the person reported, in `d` and `p`.
- Canonical helper: `canonicalPubkeySubject`.
- Helper: `contributeAssertion` and `aggregateContributions` with
  `{ aggregate: 'sum' }`.
- Metric: `reports_cnt_recd`, exactly 1 per report.
- Proof: proof v2.

Members of a community, a conference, or a project report a person, and the
count goes to the conduct committee only once several have. The person is often
on the roster, so the profile verifier sets one signature aside and the count
needs one more report. A proof does not say which profile it was made for, so the
circle gives it its meaning: give the circle member keys that no other circle
uses and name the collector in `acceptedPublishers`.

Boundary: the count names a person, and it does not show they did anything.
Keep it inside a governed conduct process with a response from the person and
appeal, and publish it on public relays only if that process decides to. See
[misconduct reports](./use-case-pages/misconduct-reports-threshold.md).

### Scam payee flags

- Use: kind 30385 identifier assertion, with `k = 9734`.
- Subject: a Lightning address with its name in lower case, such as
  `lnurlp:refunds@payouts.example`. The helper writes the domain in lower case
  without a trailing dot, in its `xn--` form where it is in another script, and
  keeps the name as given.
- Canonical helper: `canonicalLnurlpSubject`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Metric: `reaction_cnt`, exactly 1 per flag.
- Proof: proof v2.

Member firms or traders flag a Lightning address they saw used to take money
in a scam, and a wallet warns before paying. The `9734` namespace keeps a flag
apart from a provider trust score of the same address, which uses `0`.

Boundary: the flag is not a score for coins or on-chain addresses, and it does
not show whoever holds the address is a fraudster. Publish an appeal route,
and resolve the address over HTTPS at the time of payment. See
[scam payee flags](./use-case-pages/scam-payee-flags.md).

### Hazard and near-miss reports

- Use: kind 30385 identifier assertion, with `k = 1984`.
- Subject: `hazard:<site host>:<register entry>:<YYYY-MM>`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`, which takes the median.
- Metric: `rank` as potential severity in coarse steps, where lower is worse,
  never above 75.
- Proof: proof v2.

Staff report a hazard at a place, a machine, or a procedure on the site's
register for the month, and the median severity surfaces once several have
reported it. The month gives each month its own key images, so a report from
one month cannot count in the next.

Boundary: every severity is public, so in a small roster an unusual step can
point to its reporter. Pin the expected subject, publish a no-blame policy, and
inspect before acting. See
[hazard and near-miss reports](./use-case-pages/hazard-near-miss-reports.md).

### Counterfeit and product-safety reports

- Use: kind 30385 identifier assertion, with `k = web`.
- Subject: the batch's GS1 Digital Link URI, such as
  `https://id.gs1.org/01/09506000134352/10/ABC123`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Metric: `reaction_cnt`, exactly 1 per report.
- Proof: proof v2.

Pharmacists, inspectors, or other professionals report a batch they suspect is
counterfeit or unsafe, and the count goes to the manufacturer and the
regulator. The supplier does not learn who reported while the ring is well
above the count and the collector cannot see who sent each report.

Boundary: the count is not a test result. Quarantine the batch while it is
tested, give the brand owner a route to answer, and warn the public only on
what testing finds. See
[counterfeit and product-safety reports](./use-case-pages/counterfeit-product-safety-reports.md).

### Censorship and outage sightings

- Use: kind 30385 identifier assertion, with `k = 30166`.
- Subject: `unreachable:<UTC date>:<network>:<relay subject>`, with the relay
  from `canonicalRelaySubject`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Metric: `reaction_cnt`, exactly 1 per sighting.
- Proof: proof v2.

Vetted volunteers report a relay they cannot reach from a network on a day, so
clients there can try other relays. The date is signed with each sighting, so
an old sighting cannot pass for today's.

Boundary: the ring is public, so the proof never hides who is in the circle,
and it hides which volunteers sighted the relay only while the ring is well
above the count and the collector cannot see who sent each sighting. Use
per-circle keys, send sightings over a channel that shows neither the network
nor the collector who sent them, and keep the count off public relays unless
the circle accepts that exposure. See
[censorship and outage sightings](./use-case-pages/censorship-outage-sightings.md).

### Petitions and open letters

- Use: kind 30383 event assertion.
- Subject: the letter's event id in `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Metrics: `rank` as a signature, exactly 1 per signer, so the published `rank`
  equals `distinctSigners`.
- Proof: proof v2.

Members of a known roster sign an open letter, and the number who signed is
the message. A petition counts supporters only: a member who did not sign is
not counted against it.

A proof does not say which profile it was made for, so the circle gives it its
meaning. Give each circle member keys that no other circle uses, name the
collector's key in `acceptedPublishers`, and pin the event id as the expected
subject.

Boundary: the ring is public, so it names everyone who could have signed. A
count equal to the roster size shows that everyone signed, a collector who sees
who sends each signature knows who signed, and a member who did not sign can
prove it. One event within a 64 KiB relay limit holds every signature from a
roster of 24, 14 from a roster of 50, or 7 from a roster of 100. See
[petitions and open letters](./use-case-pages/petitions-open-letters.md).

### Co-signed advisories and statements

- Use: kind 30383 event assertion.
- Subject: the statement's event id in `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Metrics: `rank` as a co-signature, exactly 1 per co-signer. The body's quorum
  is the signer threshold.
- Proof: proof v2.

A named body, such as a project's maintainers or a board, publishes an advisory
or a statement under its own key, and a quorum of its members co-signs it
without being named.

Boundary: the proof does not show the advisory is correct, or what each
co-signer checked, and a small body gives each co-signer little cover. Check
the statement event's own signature against the body's key, and name that key
in `acceptedPublishers`. See
[co-signed advisories and statements](./use-case-pages/co-signed-advisories-statements.md).

### Leak authentication

- Use: kind 30383 event assertion.
- Subject: the statement's event id in `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Metrics: `rank` as a signature, exactly 1 per signing key.
- Threshold: three signatures. A lone source's signature verifies under a
  deployment policy that sets `minDistinctSigners: 1`.
- Proof: proof v2.

Insiders publish a statement, and readers can check that keys tied to the
organisation signed it, without seeing which.

Boundary: the signers choose the ring. Three signatures are three insiders only
if every ring key belongs to a different insider, which the reader must check.
A count close to the ring size, or a collector who sees who sends each
signature, gives the signers away. A member who did not sign can prove it, so
anyone who can make every member show their key finds the signers, and the
proof does not hide the statement's wording, timing, or network. See
[leak authentication](./use-case-pages/leak-authentication.md).

### Multi-source confirmation

- Use: kind 30383 event assertion.
- Subject: the claim's event id in `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Metrics: `rank` as a confirmation, exactly 1 per confirming key.
- Threshold: three confirmations. A newsroom that keeps to the two-source rule
  sets `minDistinctSigners: 2` in its deployment policy.
- Proof: proof v2.

A reporter writes a claim, insiders confirm it, and the editor checks how many
distinct ring keys confirmed without learning whose.

Boundary: the proof does not show the sources are independent of each other,
or that the claim is true, and it does not hide the sources from a reporter
who sees who sends each confirmation. Keep the proof with the editor unless
every source accepts publishing the ring. See
[multi-source confirmation](./use-case-pages/multi-source-confirmation.md).

### Field confirmations of an incident

- Use: kind 30383 event assertion.
- Subject: the incident report's event id in `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Metrics: `rank` as a confirmation, exactly 1 per monitor.
- Proof: proof v2.

Accredited monitors confirm a report of one incident, and readers see how many
confirmed without learning which monitors were there.

Boundary: the proof does not show the monitors were present or right, and the
ring shows the roster. Enrol per-circle keys, keep the roster well above the
threshold, and collect confirmations over a channel that hides location and
sender. See
[field confirmations of an incident](./use-case-pages/field-incident-confirmations.md).

### Classifieds and single listings

- Use: kind 30384 addressable assertion.
- Subject: the listing's address, `30402:<seller-pubkey>:<d-tag>` for a NIP-99
  classified listing, or `30018:<merchant-pubkey>:<d-tag>` for a NIP-15
  product.
- Canonical helper: `canonicalAddressSubject`.
- Helper: `contributeAddressableAssertion` and
  `aggregateAddressableContributions`.
- Metrics: `rank`.
- Proof: proof v2.

Market moderators or reviewers score one listing before buyers act on it. The
listing is replaceable, so record the event id of the revision the circle
reviewed, and treat any other revision as unreviewed.

Boundary: the proof does not inspect what is offered or show it will be
delivered. Curate reviewers who check many listings rather than one listing's
buyers, keep a listing's seller out of the circle that reviews it, and keep
escrow and dispute handling for the trade. See
[classifieds and single listings](./use-case-pages/classified-listing-review.md).

### Clients who post jobs and bounties

- Use: kind 30382 user assertion.
- Subject: the client's pubkey in `d` and `p`, the key that publishes its job
  posts and bounties, such as NIP-99 listings for work.
- Canonical helper: `canonicalPubkeySubject`.
- Helper: `contributeAssertion` and `aggregateContributions`.
- Metric: `rank` in coarse steps: 100 paid in full on the agreed terms, 50
  paid late or only after a dispute, 0 did not pay or misdescribed the work.
- Proof: proof v2.

Freelancers who worked for a client score how it dealt with them, so others
can decide whether to take its next job or bounty.

Boundary: the client knows whom it hired and how it treated each of them, so
publish only once well more members have worked for it than the threshold, and
expect it to match a low score to whoever it paid late or did not pay. The
proof cannot show that the members who scored worked for it. Give the client a route to answer a
score. See
[clients who post jobs and bounties](./use-case-pages/job-bounty-client-reputation.md).

### Moderated communities

- Use: kind 30384 addressable assertion.
- Subject: a NIP-72 community definition's address,
  `34550:<owner-pubkey>:<d-tag>`.
- Canonical helper: `canonicalAddressSubject`.
- Helper: `contributeAddressableAssertion` and
  `aggregateAddressableContributions`.
- Metrics: `rank`.
- Proof: proof v2.

Members score how a community is moderated. The definition lists the
moderators, and its owner can change them under the same address, so record
the event id of the revision the circle reviewed.

Boundary: the ring lists every member key, so a circle of one community's
members publishes who belongs to it. Have members enrol per-circle keys, keep
the owner and the moderators out of the circle, and keep the ring well above
the threshold. See
[moderated communities](./use-case-pages/moderated-community-review.md).

### Wiki entries and competing forks

- Use: kind 30384 addressable assertion.
- Subject: one NIP-54 entry's address, `30818:<author-pubkey>:<d-tag>`, with
  the `d` tag copied from the entry's event.
- Canonical helper: `canonicalAddressSubject`.
- Helper: `contributeAddressableAssertion` and
  `aggregateAddressableContributions`.
- Metrics: `rank`.
- Proof: proof v2.

Subject experts score each entry on a topic, competing forks included, and
clients order the entries by score.

Boundary: each fork is a subject of its own, and an entry can be rewritten
under the same address. Record the event id of the revision reviewed, compare
entries only where the same circle scored each, and keep the authors of entries
on a topic out of the ring that scores them. See
[wiki entries and competing forks](./use-case-pages/wiki-entry-fork-review.md).

### Protocol proposals

- Use: kind 30383 event assertion.
- Subject: the id of the NIP-34 patch (kind 1617), pull request (kind 1618),
  or pull request update (kind 1619) that carries the revision the circle
  read.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions`.
- Metric: `rank` as a stance in coarse steps: 100 would implement as written,
  50 would implement with changes, 0 would not implement.
- Proof: proof v2.

Client and relay developers state whether they would implement a proposal.
Each revision is a new event, so a score stays with the change the circle
read.

Boundary: a stance is stated intent, and distinct keys are not distinct
projects. Admit one key per implementation, and leave a proposal's authors out
of the ring that scores it. See
[protocol proposals](./use-case-pages/protocol-proposal-review.md).

### Machines as members

The next five profiles take machines as members: probe nodes, judge models,
agent instances, vehicles and sensors, and the detection systems of member
organisations. A machine key costs nothing to mint, so a circle of machines is
only as Sybil-resistant as the rule that admits its keys, such as one key per
operator or member organisation, per enrolled vehicle or sensor, or per
instance whose hardware attests that it holds its key. Distinct keys are not
distinct machines, models, operators, or sensors, so do not read a threshold
as agreement between independent sources. Each profile still hides who gave
which value only while the ring is well above the count and the collector
cannot see who sent each contribution, and every value is public. Refuse a
contribution that carries any metric but the profile's own when collecting.
The profile verifier refuses an assertion that holds one, as it refuses any
signed metric the profile does not list unless the deployment policy names it in
`metricPolicies`. The two score profiles do not check their coarse steps, so
their collectors also refuse a value between the steps. Both profiles require a
score of every key that signs, as each reads turnout from `distinctSigners`.

### Relay reachability probe committees

- Use: kind 30385 identifier assertion, with `k = 10166`.
- Subject: `probe:<UTC hour>:<relay subject>`, with the hour as
  `YYYY-MM-DDTHH` and the relay from `canonicalRelaySubject`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`, which takes the median.
- Metric: `rank` as the share of a probe's checks in the hour that the relay
  answered, in coarse steps: 100 every check, 75 at least three in four, 50 at
  least half, 25 at least one, 0 none.
- Proof: proof v2.

NIP-66 asks clients not to trust a single relay monitor. A committee of probe
nodes publishes the median of their readings for one relay and one hour, with
the number of distinct probes that gave one.

Boundary: a relay that can tell probes apart can answer them and fail everyone
else, and can match a low reading to the probe it failed. Publish the check and
name it in the circle manifest's `purpose`, admit one key per probe operator
and no operator of a relay the committee measures, and probe as an ordinary
client would. See
[relay reachability probe committees](./use-case-pages/relay-probe-committees.md).

### Evaluator panels for model outputs

- Use: kind 30383 event assertion.
- Subject: the id of the event that carries the output, such as a NIP-90 job
  result, in `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions`.
- Metric: `rank` as a judge's score under the panel's rubric, in coarse steps:
  100 meets the rubric, 75 minor faults, 50 major faults, 25 mostly wrong, 0
  wrong or unusable.
- Proof: proof v2.

Judge models run by different operators score one output, and the median is
published without showing which judge gave which score.

Boundary: the proof does not say which rubric the judges used, so name it in
the circle manifest's `purpose` and enrol new judge keys when it changes.
Distinct keys are not distinct models, and a producer that can run the
panel's models can estimate each judge's score. Admit no judge run by an
operator whose outputs the panel scores. See
[evaluator panels](./use-case-pages/evaluator-panels.md).

### Agent fleet flags

- Use: kind 30383 event assertion.
- Subject: the flagged event's id in `d` and `e`.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Metric: `reaction_cnt`, exactly 1 per flag.
- Proof: proof v2.

An operator's agent instances check events against rules the operator
publishes, and a flag surfaces only once several keys of the fleet have raised
it, so one instance that is wrong or misled cannot surface a flag alone.

Boundary: the operator provisions every key, so to anyone outside it the count
is the operator's own statement. Where each key's attestation names a distinct device,
attested keys show how many devices hold the ring's keys, not that the operator did not direct them, so the count
stays the operator's statement. Where outsiders rely on attestation, publish it
with the circle manifest so they can check it. The quorum guards against one
instance's fault, not an event that misleads every instance alike, and a
change of rules needs a newly enrolled ring. Flag events rather than authors,
and give authors an appeal that a person decides. See
[agent fleet flags](./use-case-pages/agent-fleet-flags.md).

### Road hazard reports from vehicles and sensors

- Use: kind 30385 identifier assertion, with `k = 40003`.
- Subject: `road:<cell>:<category>:<UTC hour>`, with the cell the geohash of
  the hazard's position at precision 7 in lower case, a category from the
  circle's published list, and the hour as `YYYY-MM-DDTHH`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Metric: `reaction_cnt`, exactly 1 per report.
- Proof: proof v2.

Enrolled vehicles or roadside sensors report a hazard, and an app warns about
it only once several distinct keys have reported it in the same cell and hour.

Boundary: the subject names a place and an hour, so the ring shows who could
have been there, and a seized key gives away every cell it reported. Send
reports over a channel that shows neither the network nor the collector who
sent them, keep the ring well above the threshold, and never add counts across
cells or hours. See
[road hazard reports](./use-case-pages/vehicle-sensor-hazard-reports.md).

### Threat-intelligence sightings

- Use: kind 30385 identifier assertion, with `k = 1063`.
- Subject: `sighting:<UTC date>:sha256:<digest>`, with the SHA-256 of the file
  exactly as found, in lower-case hex.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Metric: `reaction_cnt`, exactly 1 per sighting.
- Proof: proof v2.

Member organisations of a sharing group report a file that turned up in their
systems on a day, without showing which members were hit. The profile names
files only: a domain, an address, or a URL can belong to a victim.

Boundary: the attacker knows whom it sent the file to, and a published
sighting tells it the file has been found, so keep counts on the group's own
relay until the file is publicly known. A file can name the member it was made
for, so check that it names or singles out no organisation before sighting it.
Members that share one vendor's detections are not independent. See
[threat-intelligence sightings](./use-case-pages/threat-intel-sightings.md).

### People in roles

The next five profiles let members score a person or an organisation that dealt
with them in a role: a moderator, an employer, a letting business, a course, or
an event. Each publishes the median of coarse steps in `rank`. Each bounds
every contribution to a `rank` from 0 to 100 and requires it, so the verifier
turns away the whole proof when any signature lacks a rank: aggregate with the
same bound, which refuses such a contribution, naming its index, before
anything is published. The bound checks only the range, not the steps, so the
collector refuses any rank but 0, 50, or 100: every value is public, and a
value between the steps can single out its author, or show a subject that told
a member which value to give whether they gave it.

The party scored usually knows who dealt with it and how it treated each of
them, so the proof hides less from it than from anyone else. A ring of the few
who dealt with it exposes them, and coarse steps hide a value only from those
who do not know the facts behind it: a party that knows how it treated each
member can match a low value to its author. Publish a score only once well more
members have dealt with the subject than the threshold. The ring is public, so
a score from every member shows that each took part, every contributed value is
public, and a collector that sees who sends each score knows who gave it. A
ring key is a receipt: it shows whether its holder scored and what they gave,
so a subject with power over the members can press each of them to show theirs.
Have each member score with a fresh random key for each round, not one derived
from a key they keep, and destroy it once the scores are collected. Nobody can
check that a key was destroyed, so this protects those who scored only while
those who did not score destroy theirs too.

A score is the circle's opinion, not a finding. A score about an identifiable
person is personal data and can read as an accusation, so keep the evidence
behind it and any appeal in a governed process, publish on public relays only
where that process decides to, and give the subject a route to respond. Name a
person only by their Nostr pubkey or by a record they publish themselves, and
an organisation by its domain: never by a real name, a home address, or a
property address. Four of the five form a ring for one subject, such as one
employer's staff, so accept only the circle formed for the subject in hand,
with member keys used in that ring only.

The profile verifier sets one signature aside only where the subject is a
pubkey in the ring, as on the moderator profile. Where the subject is a domain,
it cannot tell when a ring key belongs to the subject. Where it is an address,
it does not look for the address's publisher among the ring keys, though the
builders let that publisher score their own record. Either way, keep the
subject out of the ring, and raise `minDistinctSigners` by one for each ring
key that may be the subject's. Refuse a contribution that carries any metric
but `rank` when collecting. The profile verifier refuses an assertion that holds
one, as it refuses any signed metric the profile does not list unless the
deployment policy names it in `metricPolicies`. The profiles keep the
five-minute freshness window, so raise `maxAgeSeconds` where a score should
stand, and name the publisher in `acceptedPublishers`, without which a NIP-40
`expiration` does not hold.

### Community moderators and admins

- Use: kind 30382 user assertion.
- Subject: the moderator's pubkey in `d` and `p`, as a NIP-72 community
  definition or a NIP-29 group's admin list carries it.
- Canonical helper: `canonicalPubkeySubject`.
- Helper: `contributeAssertion` and `aggregateContributions`.
- Metric: `rank` in coarse steps: 100 applied the community's rules fairly and
  consistently, 50 inconsistently or only after an appeal, 0 outside the rules.
- Proof: proof v2.

Members of a community score how one moderator applied its rules. Keep the
moderators out of the circle: with the fresh random keys the page asks for, the
verifier cannot see the moderator's, and only the curator can keep it out.
A ring of members' own keys cannot follow the key control, as an own key cannot
be destroyed; where a curator admits own keys anyway and the moderator's is
among them, the profile sets one signature aside, so a score needs four signers and the
ring at least six members.

Boundary: the moderator knows whose cases it handled and how it ruled on each.
Accept only the circle formed for the community the moderator serves. See
[community moderators and admins](./use-case-pages/community-moderator-review.md).

### Employers

- Use: kind 30385 identifier assertion, with `k = 40004`.
- Subject: the employer's domain, such as `domain:employer.example`.
- Canonical helper: `canonicalDomainSubject`, given the bare host: it keeps a
  `www.` prefix, and writes a host in another script in its `xn--` form.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metric: `rank` in coarse steps: 100 would recommend working there, 50 would
  with reservations, 0 would not.
- Proof: proof v2.

Staff say whether they would recommend working for an employer, from a ring
formed for that employer's staff by a curator they trust. The page scores the
organisation only, not a manager or any other person.

Boundary: the employer knows its staff and how it treated each of them, and
the verifier sets no signature aside for an owner or a manager in the ring.
See [employers](./use-case-pages/employer-staff-review.md).

### Letting agents, landlord businesses, and contractors

- Use: kind 30385 identifier assertion, with `k = 40005`.
- Subject: the domain the business trades under, such as
  `domain:lettings.example`.
- Canonical helper: `canonicalDomainSubject`, given the bare host.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metric: `rank` in coarse steps: 100 kept to what the tenancy or the job
  required, 50 kept to it late or only after a complaint, 0 did not keep to it.
- Proof: proof v2.

Tenants score a business that lets or repairs their homes, from a ring formed
for its tenants by a tenants' union. A private landlord is a person and is
never a subject, and no name or property address goes in a subject or an
assertion.

Boundary: the business knows its tenants and how it treated each of them. See
[letting agents, landlord businesses, and contractors](./use-case-pages/letting-agent-contractor-review.md).

### Courses and teachers

- Use: kind 30384 addressable assertion.
- Subject: the address of the NIP-52 calendar (kind 31924) published for one
  run of a course, `31924:<publisher-pubkey>:<d-tag>`. No NIP defines a course
  record.
- Canonical helper: `canonicalAddressSubject`.
- Helper: `contributeAddressableAssertion` and
  `aggregateAddressableContributions`.
- Metric: `rank` in coarse steps: 100 taught as described and marked
  consistently, 50 fell short in its teaching or its marking, 0 not taught as
  described or not marked consistently.
- Proof: proof v2.

The cohort of one run scores how it was taught and marked, once its marks are
final. The calendar is replaceable, so record the event id of the revision
scored: it pins the calendar's list of sessions, not the session events it
lists. Supervisors of one or a few students are not covered.

Boundary: the teacher knows the cohort, holds its marks, and writes its
references. See [courses and teachers](./use-case-pages/course-run-review.md).

### Events and talks

- Use: kind 30384 addressable assertion.
- Subject: the address of a NIP-52 calendar event (kind 31922 or 31923): the
  organiser's, for an event, or the speaker's own, for a talk.
- Canonical helper: `canonicalAddressSubject`.
- Helper: `contributeAddressableAssertion` and
  `aggregateAddressableContributions`.
- Metric: `rank` in coarse steps: 100 run as described, 50 fell short in
  places, 0 not as described.
- Proof: proof v2.

Ticket holders score how an event was run, or how a talk was given, from a
ring formed for that event or talk by a curator other than the organiser. A
talk is scored only by a calendar event its speaker publishes, never by the
organiser's record of the session.

Boundary: the organiser knows who bought tickets, and a speaker can know a
small audience. See [events and talks](./use-case-pages/event-talk-review.md).

### Providers, places, and papers

The next five profiles let a circle score an organisation by the domain it
trades under, a venue by the NIP-73 geohash of the cell that holds its
entrance, or one version of a paper by its DOI. Each publishes the median of
coarse steps in `rank`, bounds every contribution to a `rank` from 0 to 100 and
requires it, so aggregate with the same bound, and the collector refuses any
rank but 0, 50, or 100 and any other metric: every value is public, and a value
between the steps can single out its author. The profile verifier refuses an
assertion that holds a signed metric the profile does not list, unless the
deployment policy names it in `metricPolicies`.

The party scored can often tell who dealt with it: a platform or a provider
knows its customers, a funder knows who applied, a venue's staff know its
regulars, and the authors of a paper can know who in their field read it. So a
ring of the few who dealt with a subject exposes them, coarse steps hide a value
only from those who do not know the facts behind it, and a score is published
only once well more members have dealt with the subject than the threshold. A
ring formed from one subject's customers, applicants, or visitors would show
that each of its members dealt with it, so each profile takes one ring from a
wider group that scores many subjects, such as a whole guild, panel,
association, local group, or society, and each member scores only the subjects
they dealt with. Membership of that group still shows something, such as that
a member trades, or lives near the venues a local group scores, and a venue
score shows that the group's members know the place.

The ring is public, so a score from every member shows that each took part,
and a collector that sees who sends each score knows who gave it. A ring key
is a receipt: have each member score with a fresh random key for each round,
not one derived from a key they keep, and destroy it once the scores are
collected, which protects those who scored only while those who did not score
destroy theirs too. A score is the circle's opinion, not a finding: keep the
evidence behind it and any appeal in a governed process, publish on public
relays only where that process decides to, and give whoever runs or wrote the
subject a route to respond. The verifier sets no signature aside for a domain,
a cell, or a DOI, so keep whoever runs or wrote the subject out of the ring,
and raise `minDistinctSigners` by one for each ring key that may be theirs. The
profiles keep the five-minute freshness window, so raise `maxAgeSeconds` where
a score should stand, and name the publisher in `acceptedPublishers`, without
which a NIP-40 `expiration` does not hold.

### Exchanges, custodians, and trading platforms

- Use: kind 30385 identifier assertion, with `k = 40006`.
- Subject: the domain the platform trades under, such as
  `domain:exchange.example`.
- Canonical helper: `canonicalDomainSubject`, given the bare host, in its
  `xn--` form where it is in another script.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metric: `rank` in coarse steps: 100 the platform kept to what it told the
  member about their funds and trades, 50 kept to it late or only after a
  complaint, 0 did not keep to it.
- Proof: proof v2.

A traders' guild scores the business that holds members' funds or runs their
trades, from one ring for the whole guild. A platform that trades under several
domains is several subjects. Ecash mints and Lightning providers are scored by
their endpoints on their own pages.

Boundary: the platform knows its customers and how it dealt with each of them,
and a low score of a platform that holds funds can lead its customers to
withdraw at once. See
[exchanges, custodians, and trading platforms](./use-case-pages/exchange-custodian-review.md).

### Hardware, hosting, and VPN providers

- Use: kind 30385 identifier assertion, with `k = 40007`.
- Subject: the domain the provider sells under, such as
  `domain:provider.example`.
- Canonical helper: `canonicalDomainSubject`, given the bare host, in its
  `xn--` form where it is in another script.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metric: `rank` in coarse steps, against the checklist the panel publishes for
  the provider's class of product: 100 meets it, 50 falls short in places, 0
  does not meet it.
- Proof: proof v2.

A panel of security reviewers scores a provider as an organisation, not one
endpoint or one file. The proof does not say which checklist was used, so name
it in the circle manifest, and score each class of product from a ring of its
own, under a publisher key of its own: one ring that scores a domain twice
gives each member the same key image in both, which ties their two scores
together, and one publisher's score of a domain replaces its last one on
relays.

Boundary: the provider knows its customers, and a reviewer who tested it as a
customer is one of them. See
[hardware, hosting, and VPN providers](./use-case-pages/hardware-hosting-vpn-provider-review.md).

### Investors, funders, and grant programmes

- Use: kind 30385 identifier assertion, with `k = 40008`.
- Subject: the domain the funder runs its programmes from, such as
  `domain:funder.example`.
- Canonical helper: `canonicalDomainSubject`, given the bare host, in its
  `xn--` form where it is in another script.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metric: `rank` in coarse steps: 100 the funder handled the member's
  application as it publishes its criteria, timing, and terms, 50 late or in
  part, 0 not as published.
- Proof: proof v2.

Applicants score the funder, the reverse of grant and proposal review, once it
has decided their applications, from one ring for a whole association of
applicants. A score of a domain covers every programme run from it, so score a
programme on its own only where it runs on a host of its own.

Boundary: the funder knows who applied and whom it turned down, and can turn a
member's next application down. See
[investors, funders, and grant programmes](./use-case-pages/funder-grant-programme-review.md).

### Venues and places

- Use: kind 30385 identifier assertion, with `k = geo`.
- Subject: the NIP-73 geohash of the cell, at precision 8, that holds the
  venue's main public entrance, such as `geo:1r23bn78`, taken from the list of
  venues the circle publishes. A precision 8 cell is about 38 m by 19 m at the
  equator, narrower east to west away from it.
- Canonical helper: `canonicalGeoSubject`.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metric: `rank` in coarse steps, against one checklist the circle publishes,
  such as for safety at night or for step-free access: 100 meets it, 50 meets
  it in part, 0 does not meet it.
- Proof: proof v2.

A local group scores venues open to the public. A geohash names a cell, not a
venue: two venues in one cell each get the precision 9 cell that holds their
own entrance, and two that precision 9 does not separate are not scored by
cell. Kind 30385 carries one score, so a group that scores both safety and
access scores each checklist from a ring of its own, under a publisher key of
its own.

Boundary: a score shows that the group's members know the place, and a venue's
staff can know its regulars. Never score a private home, a place whose
location is kept from the public, or anywhere a score would locate a private
person. See [venues and places](./use-case-pages/venue-safety-access-review.md).

### Research papers

- Use: kind 30385 identifier assertion, with `k = doi`.
- Subject: a DOI that names one version of the paper, such as
  `doi:10.88888/veil-example-4k7q2`.
- Canonical helper: `canonicalDoiSubject`, which writes the letters A to Z in
  lower case and keeps every other character as written, as the DOI Handbook
  makes DOI names case-insensitive for those letters only.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metric: `rank` in coarse steps, under the review criteria the circle
  publishes: 100 the version supports its conclusions with its methods and
  evidence, 50 supports them in part, 0 does not support them.
- Proof: proof v2.

Members of a learned society, or an editorial board, score one version of a
paper published outside Nostr. A DOI that names every version of a work
carries a score to versions the members never read, so score only a DOI that
names one version. A new version is a new subject, and a retraction or a
correction does not change a score, so check the version's status before
showing one. Data sets are scored by their files on the model, data set, and
firmware page.

Boundary: the authors can know who in their field read the paper and who
objects to it. See [research papers](./use-case-pages/research-paper-review.md).

### Measurement and pulses

The next five profiles let a team, a panel, or a roster report a value, and
publish the median: a team's answers to its monthly pulse, a panel's
probabilities for a question by round, a team's estimates of an item of work by
round, teammates' scores of one another for a bonus round, and a roster's
responses to a survey. Each publishes the median of coarse steps in `rank`, and
bounds every contribution to a `rank` from 0 to 100 and requires it, so
aggregate with the same bound. The bound checks only the range, so the
collector refuses any value off the profile's steps, and any other metric:
every value is public, and a value off the steps can single out its author. The
profile verifier refuses an assertion that holds a signed metric the profile
does not list, unless the deployment policy names it in `metricPolicies`.

Teams and panels are small, and whoever leads them knows their members, so the
proof hides less from them than from anyone else. A median over a few values is
close to the values themselves, and coarse steps hide a value only from those
who do not know the facts behind it: a lead who knows how a member feels,
estimates, or sees a question can match a value to them. The ring needs at
least one member more than the number who take part, or every member is known
to have taken part: four under the profile's threshold of three, or six for
peer bonus scores, whose teammate is in the ring. That is a floor, not a size
to aim for, so publish only once well more members have taken part than the
threshold. A collector that sees who sends each value knows who
gave it. A ring key is a receipt: have each member take part with a fresh
random key for each pulse, round, session, or survey, not one derived from a
key they keep, and destroy it once the values are collected, which protects
those who took part only while those who did not take part destroy theirs too.

Four of the five name an identifier that carries the period, the round, or the
survey, which each circle publishes before it opens for members to copy. A new
period or round is a new subject, with key images of its own, so a member's
values in two periods or rounds are not linked by key image. The identifier
format accepts any string, so the verifier pins the expected subject. A pulse
and a survey give each question a subject of its own, as values signed
together are linked. Peer bonus scores name a teammate by the fresh key they
enrolled in the ring that scores them, so the profile verifier sets one
signature aside. The profiles keep the five-minute freshness window, so raise
`maxAgeSeconds` where a median should stand, and name the publisher in
`acceptedPublishers`, without which a NIP-40 `expiration` does not hold.

### Morale, safety-culture, and satisfaction pulses

- Use: kind 30385 identifier assertion, with `k = 1068`.
- Subject: `pulse:<team id>:<statement id>:<YYYY-MM>`, with the month in UTC in
  which the pulse opens, such as `pulse:support.org.example:speak-up:2026-05`.
- Canonical helper: none. Copy the subject from the pulse's announcement.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metric: `rank` as agreement with a statement phrased so that agreeing is the
  better answer, in coarse steps: 100 agree, 50 neither agree nor disagree, 0
  disagree.
- Proof: proof v2.

A team answers the same few statements each month, such as on its morale, on
whether its members could raise a safety concern without fear, or on how
satisfied they are with their work, and each statement's median is read as a
trend. Each statement is a subject of its own.

Boundary: the team's lead knows each member and often how each of them feels,
so keep the lead out of the ring and out of the collector role, and act on what
a low median points to rather than on who might have given it. See
[morale, safety-culture, and satisfaction pulses](./use-case-pages/team-pulses.md).

### Forecasting and Delphi panels

- Use: kind 30385 identifier assertion, with `k = 40009`.
- Subject: `forecast:<panel id>:<question id>:r<round>`, such as
  `forecast:panel.example:q-0042:r2`.
- Canonical helper: none. Copy the subject from the round's announcement.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metric: `rank` as the expert's probability, in per cent, that the question
  resolves yes under the criteria the panel publishes with it, from 0 to 100 in
  steps of 10.
- Proof: proof v2.

A panel of experts gives probabilities for a question round by round, and each
round's median is published. In a Delphi panel the experts see the last
round's values before the next, and each round has a subject and a ring of its
own.

Boundary: a value that moves between rounds can point to whoever is known to
have changed their view, and the proof cannot score one expert's record, as it
does not show whose value was whose. Keep reasons out of the assertion. See
[forecasting and Delphi panels](./use-case-pages/forecasting-delphi-panels.md).

### Estimation rounds

- Use: kind 30385 identifier assertion, with `k = 1621`.
- Subject: `estimate:<team id>:<item id>:r<round>`, such as
  `estimate:platform.org.example:item-42:r1`.
- Canonical helper: none. Copy the subject from the round's announcement.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metric: `rank` as an estimate in points on a fixed deck: 0, 1, 2, 3, 5, 8,
  13, 20, 40, or 100.
- Proof: proof v2.

A team estimates an item of work, every member at once, and the median is
published. A round whose estimates spread widely is estimated again under a new
subject.

Boundary: holding estimates back until the round closes is the collector's
promise, not the proof's, and the team cannot ask whoever gave the highest or
the lowest estimate why. The median is an estimate, not a commitment. See
[estimation rounds](./use-case-pages/estimation-rounds.md).

### Peer bonus scores

- Use: kind 30382 user assertion.
- Subject: the fresh round key the teammate enrolled in the ring, in `d` and
  `p`.
- Canonical helper: `canonicalPubkeySubject`.
- Helper: `contributeAssertion` and `aggregateContributions`.
- Metric: `rank` in coarse steps: 100 contributed well beyond their part in the
  round, 50 their part, 0 short of their part.
- Proof: proof v2.

Teammates score how each of the others contributed in a bonus round. The
teammate scored is a member of the ring that scores them, so the profile sets
one signature aside: a score needs four signers and the ring at least six
members. The set-aside keeps a teammate's own signature out of the count, not
out of the median. The profile reports whether the round key is in the ring
and does not require it, so check that `proof.subjectInRing` is true.

Boundary: nothing limits how a member spreads scores across teammates, a batch
of one member's scores narrows its sender to the round keys it leaves out, and
only the curator's list ties a round key to a person. A score is the team's
opinion and personal data about the teammate, one input to a bonus process
that hears them. See [peer bonus scores](./use-case-pages/peer-bonus-scores.md).

### Member surveys

- Use: kind 30385 identifier assertion, with `k = 40010`.
- Subject: `survey:<roster id>:<survey id>:<question id>`, such as
  `survey:branch.union.example:2026-conditions:workload`.
- Canonical helper: none. Copy the subject from the survey's announcement.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions`.
- Metric: `rank` on the five-step scale the circle publishes with the
  question: 100, 75, 50, 25, or 0.
- Proof: proof v2.

Members of a roster respond to a survey, and each question's median and number
of responses are published. Each question is a subject of its own, so the key
image keeps one response per member to each question, and where a member sends
a second, the collector keeps the first and refuses the second, as a
contribution signs no time. Unlike a tally or a petition, a survey decides
nothing.

Boundary: each question's number of responses is public, and one event holds
one question's responses from a ring of about 25 who all respond, within the
64 KiB a stock strfry relay accepts. See
[member surveys](./use-case-pages/member-surveys.md).

### Liveness and canaries

The next five profiles count, for each period or each call, the distinct
members of a ring who signed its subject: staff attesting to a warrant canary
each month, trustees checking in each week, a roster's members checking in
each month, a body renewing its confidence in a mandate each quarter, and a
security council calling a pause on a system. Each pins `sum` and bounds every
contribution to exactly 1 and requires it, so the published count equals
`distinctSigners`. Refuse a contribution that carries any other metric when
collecting. The profile verifier refuses an assertion that holds a signed
metric the profile does not list, unless the deployment policy names it in
`metricPolicies`.

A count shows how many members signed, not who. A count below the size of the
ring shows that someone did not sign, and in a small ring, or to anyone who
knows who was away, a shortfall can point at a member. A count equal to the
size of the ring shows that every member signed. The profiles keep a threshold
of three, so a bare profile check does not read the trip point: the deployment
policy sets it, as each page says. A collector that sees who sends each
signature knows who signed, and when, so collect over a channel that does not
show the sender and keep no record of senders, addresses, or arrival times.
Every signature carries one response per ring member, so a ring and its signers
must fit one event: with these pages' subjects, 25 members who all sign, or 7
signers from a ring of 100, within the 64 KiB a stock strfry relay accepts. The
four periodic counts ride on `rank`, which strict validation caps at 100.

A contribution signs no time, so each periodic subject ends with an opening
value: 32 lower-case hex characters the curator draws at random and publishes,
signed by its key, only once the period opens. Members copy the whole subject,
and cannot sign it before the curator releases the value, though that the
value was kept back until the period opened is the curator's promise. The
curator publishes it where anyone can read it, and members fetch it over a
channel that does not show the reader, as fetching it can itself show who is
taking part. Each period is a new subject, with key images of its own, from a
ring of fresh random keys each member enrolled for that period before the run
opened, so that, within the run, enrolling is not itself a check-in, and a key
seized or leaked means a new run of rings. The schedule says when each period's
count is due, a time after it is published. A verifier pins the subject of the
latest period whose count is due, raises `maxAgeSeconds` until the next one is
due, and names the publisher in `acceptedPublishers`, without which a NIP-40
`expiration` does not hold. A ring key is a receipt, and destroying keys
protects members only while every member destroys theirs.

### Threshold warrant canaries

- Use: kind 30385 identifier assertion, with `k = 40011`.
- Subject: `canary:<organisation id>:<YYYY-MM>:<opening value>`, with the UTC
  month in which members attest.
- Canonical helper: none. Copy the subject from the curator's announcement.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Metric: `rank` as an attestation, exactly 1 per member who knows of no order
  of the kind the canary names.
- Proof: proof v2.

Staff who would know of an order of the kind the canary names attest each
month that they know of none. The page's deployment sets the threshold to the
size of the month's ring, so any one member who stops attesting trips the
canary; a member who is away trips it too, so a trip is a reason to ask. A
verifier records each month's ring and threshold from the run's schedule when
it is published, and reads any change to them as a trip to ask about. A live
canary speaks for the days its attestations were open.

Boundary: a canary shows what members signed, not that no order was served.
Whoever serves an order can make a member attest anyway, or watch them attest,
and whether a canary may lawfully be kept up, or let lapse, once an order is
served depends on the law that applies. See
[threshold warrant canaries](./use-case-pages/threshold-warrant-canaries.md).

### Dead-man quorums

- Use: kind 30385 identifier assertion, with `k = 40012`.
- Subject: `deadman:<arrangement id>:<YYYY-Www>:<opening value>`, with the ISO
  week in UTC.
- Canonical helper: none. Copy the subject from the curator's announcement.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Metric: `rank` as a check-in, exactly 1 per trustee who can still be reached.
- Proof: proof v2.

The trustees of an arrangement that needs a number of them to act check in
each week. The deployment sets the threshold to one more than that number, and
below the number of trustees, so that trustees can be away. It then trips while
those who can still be reached can act, as long as no more than one trustee is
lost between two counts; a higher threshold gives warning of more. Whoever the
arrangement names acts once the count falls below it, after checking with the
trustees by another route.

Boundary: a count shows that keys signed, not that the trustees are free:
whoever holds a trustee can make them check in, or stop them, and a script
holding a trustee's key can check in for them. See
[dead-man quorums](./use-case-pages/dead-man-quorums.md).

### Circle liveness

- Use: kind 30385 identifier assertion, with `k = 40013`.
- Subject: `liveness:<roster id>:<YYYY-MM>:<opening value>`, with the UTC month
  in which members check in.
- Canonical helper: none. Copy the subject from the curator's announcement.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Metric: `rank` as a check-in, exactly 1 per member who checks in.
- Proof: proof v2.

Members of a roster check in each month, and the count shows a curator how
many are still active, from a ring formed for liveness only, so it knows when
a circle should be formed again. The count is published once the month closes.

Boundary: a low count shows how few members are active, which narrows who could
have signed the roster's other proofs that month, so keep it within the roster
where those proofs need every member's cover. It says nothing about keys held
in any other circle. See [circle liveness](./use-case-pages/circle-liveness.md).

### Confidence renewals

- Use: kind 30385 identifier assertion, with `k = 40014`.
- Subject: `confidence:<body id>:<mandate id>:<YYYY-Qn>:<opening value>`, with
  the mandate named by its office and the UTC quarter.
- Canonical helper: none. Copy the subject from the curator's announcement.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Metric: `rank` as a renewal, exactly 1 per member who renews their
  confidence.
- Proof: proof v2.

A body renews its confidence in a mandate each quarter, and confidence lapses
unless the count meets the body's own rule. A member who withdraws confidence
does not sign, so withdrawal and absence read the same; a vote with ayes and
noes is a tally of ballots of 0 or 1 instead, which works today while its
profile is still to come.

Boundary: a board is small and its members know one another, so a shortfall
can point at a member. Form the ring without whoever holds the mandate, and
raise the threshold by one where they may hold a ring key. See
[confidence renewals](./use-case-pages/confidence-renewals.md).

### Emergency pause calls

- Use: kind 30385 identifier assertion, with `k = 40015`.
- Subject: `pause:<system id>:<YYYYMMDDTHHMMZ>`, the UTC minute the call opens,
  announced by the member who opens it.
- Canonical helper: none. Copy the subject from the call's announcement.
- Helper: `contributeIdentifierAssertion` and
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Metric: `reaction_cnt` as a call, exactly 1 per member who calls the pause.
- Proof: proof v2.

Members of a security council call a pause on a named system, and the
collector publishes once the count reaches the threshold. The pause guard reads
the subject from `d` and checks that it names its own system and a minute within
its window, allowing 60 seconds ahead for clocks that differ, and that the
minute is written as the UTC minute it names. It refuses a call it has already
acted on, keeping that record through restarts, and only then verifies the call
with that subject pinned, under the profile's 300-second window. The operator
reviews each pause.

Boundary: the council's cover holds only among the members who could have
signed when the call opened, and a count published the moment it reaches the
threshold shows when the last of them called. See
[emergency pause calls](./use-case-pages/emergency-pause-calls.md).

### Judging and assessment

The next five profiles cover work that a small panel judges: contest judges
scoring an entry, markers marking a submission, a reviewer standing behind a
referee report, referees answering for a candidate, and entrants standing
behind a submission they may claim later. The scores publish the median of
coarse steps in `rank`, bound every contribution to a `rank` from 0 to 100 and
require it, so aggregate with the same bound; the collector refuses any value
off the steps. The report and entry profiles count signatures instead: each
pins `sum` and bounds every contribution to exactly 1, so the count equals
`distinctSigners`. Refuse a contribution that carries any other metric when
collecting. The profile verifier refuses an assertion that holds a signed
metric the profile does not list, unless the deployment policy names it in
`metricPolicies`.

A panel of judges, markers, or referees is small and often published, so a
median over a few scores can be matched to its authors by anyone who knows the
panel, and every value is public: coarse steps hide a value only from those
who do not know the facts behind it. Publish a score only once well more
members have scored than the threshold, and keep the ring larger than the
number who score. The ring hides which member gave which score, a member with
a conflict of interest included, so the proof cannot show that a member
recused: take declared conflicts before scoring opens, and record recusals
outside the proof. A score of a piece of work, or of a person, is the panel's
opinion, not a finding, and personal data where whoever it is about can be
identified. A ring key is a receipt: have each member use a fresh random key
for each round, and destroy it once the values are collected, which protects
those who took part only while those who did not destroy theirs too. Each
round of judging, marking, or reviewing scores new events, so it is a new
subject, and each round or check has a new ring of fresh keys.

### Competition and hackathon entries

- Use: kind 30383 event assertion.
- Subject: the id of the event the organiser publishes for one entry when a
  round's judging opens, naming the entry and holding a value drawn at random.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions`.
- Metric: `rank` as a judge's score under the contest's criteria, in steps of
  25, the median of the scores.
- Proof: proof v2.

A contest's judges score each entry, and the median is published. Contests
often take a trimmed mean, which is a custom aggregate every verifier must be
given as code. The profile pins the median, which depends on the middle
scores after sorting. One judge can move it by changing which scores sit in
the middle. A contribution signs no time, so judges score an
event the organiser releases only when judging opens. The page's deployment
raises the threshold to five.

Boundary: an entrant who knows the panel, and how each judge sees its work,
can match a value to a judge where few scored. See
[competition and hackathon entries](./use-case-pages/competition-hackathon-entries.md).

### Blind marking and peer assessment

- Use: kind 30383 event assertion.
- Subject: the id of the event the school publishes for one submission when a
  round of marking opens, with its candidate number and the file's hash, and
  no name.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions`.
- Metric: `rank` as the band under the marking scheme, in steps of 25, the
  median of the marks.
- Proof: proof v2.

Double marking has two markers, below the threshold of three, and each of two
markers can read the other's mark, so at least three mark each submission:
half as much marking again. A staff panel's ring is all the assessment's
markers. In peer assessment the cohort is split into groups, and each group's
ring marks only other groups' work, so no student marks their own. The page's
deployment, for a group of a cohort, raises the threshold to five.

Boundary: a mark is personal data about the student, so keep it with the
school, and the proof cannot show who gave a mark, so a marker cannot be asked
to explain theirs unless they choose to say. See
[blind marking and peer assessment](./use-case-pages/blind-marking-peer-assessment.md).

### Referee reports with a proven reviewer pool

- Use: kind 30383 event assertion.
- Subject: the report's event id.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions` with
  `{ aggregate: 'sum' }`.
- Metric: `rank` as a signature, exactly 1 per pool key that stands behind the
  report.
- Proof: proof v2.

A reviewer signs their report from a ring of the round's whole reviewer pool,
so readers can check that it came from the pool. The proof leaves the signing
key anonymous within the pool. Set a threshold of one for a report the chair
assigned to one reviewer. Set the threshold before checking the proof and
publish it beside the report. A joint report has the profile's threshold of
three.

Boundary: the chair, which assigned the paper, knows who wrote each report,
and anyone who knows which reviewers had a paper can narrow its reports to
them. See
[referee reports with a proven reviewer pool](./use-case-pages/referee-reports-reviewer-pool.md).

### Reference checks

- Use: kind 30382 user assertion.
- Subject: the candidate's own key, outside the ring.
- Canonical helper: `canonicalPubkeySubject`.
- Helper: `contributeAssertion` and `aggregateContributions`.
- Metric: `rank` as whether the referee would recommend the candidate for the
  role, in steps of 50, the median of the answers.
- Proof: proof v2.

Referees the candidate nominated answer for a prospective employer, from a
ring formed for the check of fresh keys the employer took from each referee.
The page asks for at least five referees and raises the threshold to four, and
the verifier checks that `proof.subjectInRing` is false.

Boundary: the candidate nominated every referee, so every value is visible to
it and hides only among the people it named. See
[reference checks](./use-case-pages/reference-checks.md).

### Anonymous entries, claimable later

- Use: kind 30383 event assertion.
- Subject: the submission's event id, posted under a throwaway key.
- Canonical helper: `canonicalEventSubject`.
- Helper: `contributeEventAssertion` and `aggregateEventContributions` with
  `{ aggregate: 'sum' }`, from a circle created with the contest's own
  `scope`.
- Metric: `rank` as a signature, exactly 1 per entrant key that stands behind
  the submission.
- Proof: proof v2.

Entrants stand behind their submissions from a ring of the entrants, so the
work is judged without a name. To claim an entry later, its author signs the
same subject again with the same ring key, from a circle of that key and the
key they claim under, with the same scope, and publishes it under the key they
named: the claim's key image matches the one the entry holds. The page's claim
check accepts a claim only where both verify, the claim's ring is two keys, one
from the entry's ring and the other its publisher, outside that ring, and its
one signature's key image is in the entry. Set the threshold to one for
submissions eligible to be solo under the contest rules before checking the
proof.

Boundary: a claim is a choice the author makes, and it can be compelled; a lost
ring key can never claim, and a shared or stolen one can claim for someone
else. A claim reveals the entry-signing ring key that named the claimant.
Group valid claims by the accepted entry's id and key image, and resolve
different named keys within a group under the contest rules. Co-authors can
claim separately. Claims can help identify authors of unclaimed work when
combined with other information. See
[anonymous entries, claimable later](./use-case-pages/claimable-anonymous-entries.md).

## Future profiles

These are good fits for the design, but nostr-veil does not ship the whole
workflow yet.

### Anonymous credential or attestation co-signing

Today, a circle can score an event or addressable attestation with a NIP-85
assertion. That is enough to say "this circle rated this attestation highly".

A full anonymous endorsement profile needs an agreed event format for
credentials or attestations, including holder binding, what is being endorsed,
expiry, revocation, and presentation rules. Once that exists, proof v2 gives
the binding needed to keep the endorsement tied to the intended subject.

### Relay or community admission

Today, a circle can publish a threshold-backed assertion about a candidate
pubkey. A relay or community can use that as an input to admission policy, and
`createAdmissionChallenge()`, `createAdmissionPresentation()`, and
`verifyAdmissionRequest()` provide a reference pubkey-bound challenge around
that existing kind 30382 vouch.

The relay-backed smoke test in `examples/admission-gate-relay.ts` publishes the
kind 30382 vouch and a separate NIP-78 kind 30078 deployment-bundle carrier to
`wss://relay.primal.net`, fetches both back by id, and verifies the fetched
material with `verifyAdmissionRequest()`.

A full anonymous admission flow still needs more than NIP-85: the verifier must
check the proof without learning which trusted member opened the door, session
continuity and revocation must be defined, and the transport must avoid leaking
equivalent metadata. Until then, publish a threshold-backed vouch assertion,
verify the admission challenge, and let the relay or community apply its
ordinary admission policy.

### Anonymous group decisions, voting, and petitions

Every other use case here scores a subject. The same circle, LSAG, and key-image
machinery also tallies a *decision*: a vote, a board or committee resolution, or
a petition. Today, a circle can already produce a verifiable, one-vote-per-member
tally — `{ aggregate: 'sum' }` over a `rank` ballot via
`aggregateEventContributions`, with duplicate key images rejected and
`verifyProof` reporting `distinctSigners` as turnout. A key image stops a second
ballot, not a ballot worth more than one, so verify through the profile or pass
`requireAggregate: 'sum'` and `contributionBounds` of 0 to 1 to `verifyProof`.
The summed `rank` is validated as 0–100, so the tally suits small electorates
(boards, committees, panels); a petition instead counts distinct signatories,
which a profile of its own publishes in `rank`, in
[petitions and open letters](./use-case-pages/petitions-open-letters.md).
Either way the event grows with ring size times
signers, because each signature carries one response per ring member: a ring of
100 with 10 signers is about 80 KiB, above the 64 KiB default event limit of a
stock strfry relay.

This stays a future profile because a binding voting workflow needs more than the
tally: a defined ballot/motion format, a coercion-resistance decision (LSAG alone
is not receipt-free — a voter can prove how they voted, so pair it with a
receipt-free companion protocol where that matters), and failure handling for
replayed, wrong-motion, or late ballots. Multi-choice, weighted, and ranked or
score (Borda) ballots are not supported yet: custom per-option metric keys fail
strict validation, and bounded multi-vote rules would need a k-linkable ring
signature (k-LRS) construction the current primitive does not implement. See
[anonymous group decisions](./use-case-pages/anonymous-group-decisions.md).

## Recommended defaults

- Prefer proof v2 for new workflows.
- Use `validateAssertionStrict` for inbound NIP-85 events when compatibility
  with older extension tags is not required.
- Use `verifyProof(event, { requireProofVersion: 'v2' })` when replay across
  assertion classes would matter.
- Pin the aggregate with `requireAggregate`, or a profile's `aggregate`. For any
  aggregate but `median`, bound each contribution with `contributionBounds`.
- Set the signer threshold to a turnout that matters for the circle. The
  signatures are public, so any publisher can republish a subset of them.
- Where the circle has a designated publisher, name its key in the deployment
  policy (`acceptedPublishers`). The signatures carry no time either, so an old
  proof can be republished under a new timestamp.
- Keep trust-circle admission, revocation, and rotation policies explicit.
- Treat identifiers as application-profiled strings, not as global truth.
- Avoid sensitive collection workflows that expose contributor IP, timing, or
  relay metadata.
- Pair every caveat with a mitigation: evidence workflow, canonicalisation,
  expiry, revocation, transport privacy, Sybil policy, or companion protocol.
