# nostr-veil

[![CI](https://github.com/forgesworn/nostr-veil/actions/workflows/ci.yml/badge.svg)](https://github.com/forgesworn/nostr-veil/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/nostr-veil)](https://www.npmjs.com/package/nostr-veil)
[![licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](./LICENSE)
[![GitHub Sponsors](https://img.shields.io/github/sponsors/TheCryptoDonkey?logo=githubsponsors&color=ea4aaa&label=Sponsor)](https://github.com/sponsors/TheCryptoDonkey)

**Trust scores you can verify without seeing who contributed them.**

**Needs:** Node.js 22 or later, or a browser with a bundler. Local proof creation and verification can run entirely on your device.

A privacy layer for Nostr reputation systems. A reviewer can verify that distinct members of a known circle signed the score. The proof hides which member signed each value. The roster and values are public, and applications need separate controls for collection and network metadata.

**New here?** The [**use-case overview**](https://veil.forgesworn.dev/use-cases/) covers what nostr-veil is, the problem it solves, and practical things you can build on it today.

**What else can a reader check?** The [research lab and capability roadmap](./docs/research/README.md) compares a signed NIP-85 rating with its Veil proof. Run six local experiments on ballot inclusion, blind enrolment, issuer credentials, fixed rosters, confidential voting and participation at scale. These experiments use synthetic data and stay outside the published library API.

**How does someone join a ring?** The founders agree on a first roster. An organiser privately invites a key, the applicant signs to prove control, and the group checks eligibility and sponsorship. Readers choose whether to trust the updated roster. See the [membership guide](./docs/ring-membership.md) and [runnable example](./examples/ring-membership.ts).

---

## Key concepts

If you're new to this space, here's what the jargon means:

| Term | Plain English |
|------|--------------|
| **Web of Trust (WoT)** | Instead of a central authority deciding who's trustworthy, people vouch for each other. Your reputation is built from the opinions of people who know you. |
| **NIP-85** | A [Nostr standard](https://github.com/nostr-protocol/nips/blob/master/85.md) for publishing trust scores (e.g. "this person has 800 followers and a rank of 74"). Think of it as a shared format for reputation data. |
| **Ring signature** | A cryptographic technique where someone signs a message on behalf of a group. A verifier can confirm "someone in this group signed this" but cannot tell who. Like a sealed ballot -- you can count the votes but not trace them. |
| **LSAG** | Linkable Spontaneous Anonymous Group signature -- a specific type of ring signature that also detects duplicates. If the same person tries to vote twice, the system catches it, without revealing who they are. |
| **Trust circle** | The group of people who collectively produce a trust score. Each member contributes anonymously; the results are combined (median by default). |

---

## The trust trilemma

Today's Nostr trust scores (NIP-85) ask you to pick two:

| Property    | Standard NIP-85 | With nostr-veil |
|-------------|:---:|:---:|
| Verifiable  | ✓   | ✓  |
| Private     | ✗   | ✓  |
| Portable    | ✓   | ✓  |

Anyone who can see an ordinary score can see who published it, and multi-party reputation usually creates a visible contributor graph. That works fine for benign social signals. It fails the moment the subject matter is sensitive -- abuse reporting, whistleblowing, political dissent. The people who need reputation systems most are the ones who cannot afford to be identified.

nostr-veil solves all three for group assertions. The output is a standard NIP-85 event that NIP-85-aware apps can display. Apps with nostr-veil support can also verify the cryptographic proofs that back the scores.

---

## Architecture

```mermaid
graph TB
  subgraph Consumers["Nostr Clients"]
    any["Any NIP-85 client<br/>reads standard assertions"]
    veil["Veil-aware client<br/>verifies ring proofs"]
  end

  subgraph Veil["nostr-veil"]
    proof["nostr-veil/proof<br/>Ring signatures<br/>Anonymous contributions<br/>Threshold aggregation"]
    nip85["nostr-veil/nip85<br/>Trust score events<br/>Provider declarations<br/>Builders · Parsers · Filters"]
  end

  subgraph Crypto["Cryptographic Primitives"]
    ringsig["@forgesworn/ring-sig<br/>Ring signature engine"]
    noble["@noble/curves + hashes<br/>Cryptographic primitives"]
  end

  subgraph Companions["Companion Libraries"]
    nsec["nsec-tree<br/>sub-identity derivation"]
    canary["canary-kit<br/>coercion detection"]
    signet["signet<br/>identity verification"]
  end

  any -->|"read"| nip85
  veil -->|"verify"| proof
  proof -->|"builds on"| nip85
  proof --> ringsig
  nip85 --> noble
  nsec -.->|"personas for"| proof
  canary -.->|"liveness for"| proof

  style any fill:#3b82f6,color:#fff
  style veil fill:#d97706,color:#000
  style proof fill:#d97706,color:#000
  style nip85 fill:#0d9488,color:#fff
  style ringsig fill:#8b5cf6,color:#fff
  style noble fill:#8b5cf6,color:#fff
  style nsec fill:#374151,color:#e5e7eb
  style canary fill:#374151,color:#e5e7eb
  style signet fill:#374151,color:#e5e7eb
```

---

## Quick start

Install the library and the two packages used here to generate practice keys.

```sh
npm install nostr-veil '@noble/curves@^2' '@noble/hashes@^2'
```

Save this as `quickstart.mjs` and run `node quickstart.mjs`. It signs and verifies one assertion locally. The verifier's configuration pins the subject, circle and publisher before it reads the assertion.

```js
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { createTrustCircle, contributeAssertion, aggregateContributions, signEvent } from 'nostr-veil'
import {
  USER_REPUTATION_ABUSE_REPORTING_PROFILE,
  createDeploymentPolicy,
  verifyDeploymentPolicy,
} from 'nostr-veil/profiles'

function generateKeypair() {
  const secret = schnorr.utils.randomSecretKey()
  return { privkey: bytesToHex(secret), pubkey: bytesToHex(schnorr.getPublicKey(secret)) }
}

const alice = generateKeypair()
const bob = generateKeypair()
const carol = generateKeypair()
const members = [alice, bob, carol]
const subjectPubkey = generateKeypair().pubkey
const aggregator = generateKeypair()
const circle = createTrustCircle(members.map(member => member.pubkey))

const policy = createDeploymentPolicy(USER_REPUTATION_ABUSE_REPORTING_PROFILE, {
  expectedSubject: subjectPubkey,
  acceptedCircleIds: [circle.circleId],
  acceptedPublishers: [aggregator.pubkey],
})

const contributions = members.map((member, index) => contributeAssertion(
  circle,
  subjectPubkey,
  { rank: 75 + index },
  member.privkey,
  circle.members.indexOf(member.pubkey),
  { proofVersion: 'v2' },
))
const assertion = aggregateContributions(circle, subjectPubkey, contributions, { proofVersion: 'v2' })
const signed = signEvent(assertion, aggregator.privkey)

const decision = verifyDeploymentPolicy(signed, policy)
if (!decision.valid) throw new Error(decision.errors.join(', '))
console.log('accept', signed.id)
```

The built-in profile requires proof v2, a median of three distinct signers, and a fresh assertion. The policy checks the publisher's Nostr signature. Load the trusted circle and publisher keys from your application configuration in a real deployment.

**Formats.** Pubkeys (circle members, subjects, bundle signers) are 64-char lowercase hex x-only strings. Every `privateKey` argument (`contributeAssertion`, `signEvent`, `createSignedDeploymentBundle`) is a 64-char hex string. A `Uint8Array` is rejected (for example `ValidationError: privateKey must be a string`), so convert noble's byte keys with `bytesToHex` as above.

**Important:** `memberIndex` must match the member's position in the *sorted* pubkey array. `createTrustCircle` sorts pubkeys lexicographically -- the index you pass to `contributeAssertion` must reflect that sorted order, not the order you passed to `createTrustCircle`. Always use `circle.members.indexOf(myPubkey)`. A wrong index throws `Private key does not match ring member at signerIndex`.

**Who signs what.** The ring signatures live in the `veil-sig` tags. The outer Nostr signature from `signEvent` is made by the aggregator, the party that collects the contributions and publishes the event. Any Nostr key will do and it need not belong to a circle member. `verifyProof` checks the ring proofs only; use `verifySignedEvent(event)` to check the outer id and signature after fetching an event from an untrusted relay.

**A subject inside its own ring.** A ring signature hides which member signed, so when the subject of a kind 30382 assertion is itself a ring member, the proof cannot tell whether the subject signed. Key images allow at most one signature per scope from any member, so at most one of the valid signatures can be the subject's. `verifyProof` reports this as `subjectInRing` (the d-tag subject is a ring member) and `independentSigners` (`distinctSigners`, less one when `subjectInRing`: the signatures that cannot be the subject's). A subject in the ring does not make the proof invalid by default; pass `rejectSubjectInRing: true` to fail closed with `Subject is a veil-ring member`. The subject's contribution also sits inside the aggregated metric and cannot be removed after the fact. Comparing `independentSigners` with a threshold, rather than `distinctSigners`, keeps the count honest, but only `rejectSubjectInRing` gives a score the subject cannot have added to. `contributeAssertion` refuses to sign about the signer's own pubkey, and the external-signer helpers refuse when the member at `memberIndex` is the subject, though they cannot tell which member's key the signer holds (`A circle member cannot contribute to an assertion about themselves`). A modified client can still do it, which is why the verifier-side fields exist. A pubkey is the same key in any case, so `subjectInRing` and the builders' guard compare the subject in lower case. On kind 30382 `verifyProof` turns away a subject that is not already 64-character lowercase hex. The profile verifiers hold `minDistinctSigners` to `independentSigners` for a proof that verifies: where the subject is a ring member, one signature is set aside, so a proof about a member needs one signer more than the threshold. On kinds other than 30382 the d-tag is an event id, address or identifier, so `subjectInRing` is false in practice. `verifyFederation` reports the same two fields across the federation, where the subject can hold at most one key image.

When using the lower-level verifier directly, set the required proof version and aggregate in its [options](#options-and-types). For legacy proofs, pin the expected kind as described under [Proof v2](#proof-v2).

---

## API reference

### `nostr-veil/nip85` -- NIP-85 foundation

| Export | Description |
|--------|-------------|
| `buildUserAssertion(pubkey, metrics)` | Build a NIP-85 kind 30382 user assertion event template |
| `buildEventAssertion(eventId, metrics)` | Build a NIP-85 kind 30383 event assertion |
| `buildAddressableAssertion(address, metrics)` | Build a NIP-85 kind 30384 addressable event assertion |
| `buildIdentifierAssertion(identifier, kTag, metrics)` | Build a NIP-85 kind 30385 NIP-73/external identifier assertion |
| `buildProviderDeclaration(providers, encryptedContent?)` | Build a NIP-85 kind 10040 trusted service provider declaration |
| `parseAssertion(event)` | Parse a raw event into a `ParsedAssertion` |
| `parseProviderDeclaration(event, decryptFn?)` | Parse a kind 10040 provider declaration into `ParsedProvider[]` (supports optional NIP-44 decryption) |
| `validateAssertion(event, options?)` | Validate a NIP-85 assertion -- pass `{ strict: true }` for kind-specific metric checks and optional subject-hint validation |
| `validateAssertionStrict(event)` | Strict NIP-85 assertion validation shortcut |
| `validateProviderDeclarationStrict(event)` | Strict kind 10040 provider declaration validation for plaintext tags; encrypted declarations are accepted when tags are omitted |
| `assertionFilter({ kind, subject?, provider? })` | Build a relay query filter for assertions |
| `providerFilter(pubkey)` | Build a relay query filter for a provider declaration |
| `NIP85_KINDS`, `describeNip85Kind(kind)` | Kind constants and labels for the [NIP-85](https://nips.nostr.com/85) trusted assertion kinds |

### `nostr-veil/proof` -- Ring-signature proof layer

| Export | Description |
|--------|-------------|
| `createTrustCircle(memberPubkeys, options?)` | Create a trust circle from an array of pubkeys; pass `{ scope }` to federate circles for [cross-circle deduplication](#cross-circle-deduplication) |
| `contributeAssertion(circle, subject, metrics, privateKey, memberIndex, options?)` | Produce an anonymous ring-signed `Contribution`; v1 by default, v2 when `{ proofVersion: 'v2', kind, subjectTag, subjectTagValue }` is supplied |
| `contributeEventAssertion(circle, eventId, metrics, privateKey, memberIndex, options?)` | Produce a contribution for a kind 30383 event assertion |
| `contributeAddressableAssertion(circle, address, metrics, privateKey, memberIndex, options?)` | Produce a contribution for a kind 30384 addressable assertion |
| `contributeIdentifierAssertion(circle, identifier, kTag, metrics, privateKey, memberIndex, options?)` | Produce a contribution for a kind 30385 identifier assertion |
| `contributeAssertionAsync(circle, subject, metrics, signer, memberIndex, options?)`, `contributeEventAssertionAsync`, `contributeAddressableAssertionAsync`, `contributeIdentifierAssertionAsync` | The same four contributions, made by an [external signer](#options-and-types) that holds the private key. Each takes `signer` where its counterpart takes `privateKey`, and returns a promise |
| `aggregateContributions(circle, subject, contributions, options?)` | Aggregate user-score contributions into a kind 30382 NIP-85 event with veil tags (default aggregation: median) |
| `aggregateEventContributions(circle, eventId, contributions, options?)` | Aggregate into a kind 30383 event assertion with `d`/`e` tags |
| `aggregateAddressableContributions(circle, address, contributions, options?)` | Aggregate into a kind 30384 addressable assertion with `d`/`a` tags |
| `aggregateIdentifierContributions(circle, identifier, kTag, contributions, options?)` | Aggregate into a kind 30385 identifier assertion with `d`/`k` tags |
| `verifyProof(event, options?)` | Verify ring signatures, threshold metadata, signed metric aggregation, and optional circle (`acceptedCircleIds`, checked before any signature), proof-version (`requireProofVersion`), kind (`expectedKind`), aggregate (`requireAggregate`) and per-contribution (`contributionBounds`) requirements. A kind 30382 `d` tag must be a 64-character lowercase hex pubkey |
| `contributionBoundViolations(metrics, bounds)` | List how one contribution's metrics break a set of bounds, so an aggregator can leave a bad contribution out before it aggregates the rest |
| `verifyFederation(events, options?)` | Verify several scoped events together and count distinct contributors across circles ([cross-circle deduplication](#cross-circle-deduplication)) |
| `canonicalMessage(circleId, subject, metrics)` | Compute the canonical message signed by contributors |
| `canonicalMessageV2(circleId, subject, metrics, context)` | Compute the v2 canonical message that binds kind and subject hint tag |
| `computeCircleId(sortedPubkeys)` | Compute the deterministic circle ID (SHA-256 of colon-joined pubkeys) |

### `nostr-veil/profiles` -- safer deployment profiles

| Export | Description |
|--------|-------------|
| `USE_CASE_PROFILES` | Built-in machine-readable profiles for the documented use cases, including proof claims, limitations, required controls, and recommended actions |
| `USE_CASE_PROFILE_BY_ID` | Lookup table keyed by use-case slug |
| `validateUseCaseProfileDefinition(profile)` | Check custom profiles for NIP-85 route mismatches, unsupported metrics, missing safety metadata, and overclaiming warnings before production use |
| `verifyUseCaseProfile(events, profile, options)` | Verify NIP-85 syntax, proof v2, subject binding, threshold, freshness, accepted circles, and federation policy, with the profile's first-listed metric signed by at least the threshold of signers and no signed metric the profile does not list, unless the caller names it in `knownMetrics`, and, where given, the circles that must each present an event (`requiredCircleIds`) and a federation profile's signers for each circle (`federation.minSignersPerCircle`) |
| `createCircleManifest(options)` | Build a machine-readable circle manifest with member list, allowed profiles, expiry, revocation, and supersession metadata |
| `verifyCircleManifest(manifest, options?)` | Verify that a circle manifest matches its members and deployment constraints |
| `createDeploymentPolicy(profile, options)` | Build a fail-closed deployment policy with accepted circles, expected subject, metric bounds, freshness, threshold, signature requirements, the aggregate function, per-contribution bounds, optional companion evidence requirements, and, for a federation, the circles that must each present an assertion |
| `verifyDeploymentPolicy(events, policy, options?)` | Verify a profile plus deployment-specific controls and supplied companion evidence before acting on a score |
| `createSignedDeploymentBundle(policy, options)` | Sign a deployment policy and its manifests as trusted operator configuration, as bundle version 2 where the policy uses `requiredCircleIds` or `minSignersPerCircle` |
| `verifySignedDeploymentBundle(bundle, options?)` | Verify only the bundle: shape, expiry and future-`issuedAt` against `now`, the signer's BIP-340 signature, and `trustedPublishers`. Does not look at any events |
| `verifyDeploymentBundle(events, bundle, options?)` | Verify a signed bundle from trusted publishers, then verify the bundled deployment policy |
| `verifyProductionDeployment(events, bundle, options?)` | One-call production gate that also requires an expiring bundle and signed relay-fetched events by default |
| `createProductionDecisionReport(result)`, `verifyProductionDeploymentReport(events, bundle, options?)` | Produce an audit/UI-ready decision report with recommended action, issue remediation, and control status |
| `createAdmissionChallenge(options)`, `createAdmissionPresentation(challenge, privateKey, options?)` | Build and sign a pubkey-bound relay/community admission challenge outside the NIP-85 assertion |
| `verifyAdmissionPresentation(presentation, challenge, options?)`, `verifyAdmissionRequest(events, bundle, challenge, presentation, options?)` | Verify the admission handshake plus the existing signed kind 30382 vouch and deployment bundle |
| `createAnonymousAdmissionGate(options)` | Admit an approved roster member under a fresh session key, with one atomic grant per member for the configured audience and period |
| `buildCredentialPresentationRequest(challenge, now?)`, `verifyCredentialPresentation(request, options)` | Build a NIP-98 holder request and verify an endorsed NIP-VA credential against a trusted status observation and one-time challenge |
| `buildAdvisoryMotion(options)`, `createAdvisoryVote(motion, circle, organiserPubkey)` | Sign a binary motion and obtain ballot collection, tally building and verification for its fixed circle, voting window and quorum |
| `VerificationIssue`, `VerificationIssueCode` | Stable machine-readable issue codes returned alongside human-readable errors |
| `explainVerificationIssue(issueOrCode)`, `remediationForIssue(issueOrCode)` | Turn stable issue codes into concrete operator or verifier remediation guidance |
| `CompanionEvidence`, `CompanionEvidenceRequirement` | Types for external resolver, provenance, service, and list checks that a deployment policy can require alongside the cryptographic proof |
| `packageReleaseCompanionEvidenceRequirements(subject)`, `collectPackageReleaseCompanionEvidence(options)`, `resolvePackageReleaseCompanionEvidence(options)` | Require package provenance, SBOM, and vulnerability-feed evidence; collect from registry/SBOM/OSV-style observations or resolve already-collected observations |
| `nip05DomainCompanionEvidenceRequirements(subject)`, `collectNip05DomainCompanionEvidence(options)`, `resolveNip05DomainCompanionEvidence(options)` | Require NIP-05 resolution, HTTPS probe, and DNS-owner evidence; collect from NIP-05/HTTPS/DNS observations or resolve already-collected observations |
| `listLabelerCompanionEvidenceRequirements(subject)`, `collectListLabelerCompanionEvidence(options)`, `resolveListLabelerCompanionEvidence(options)` | Require list revision, sample-review, and correction-channel evidence; collect from relay/list/correction observations or resolve already-collected observations |
| `fetchNpmPackageVersionEvidence()`, `fetchOsvVulnerabilityReport()`, `normaliseSbomEvidence()`, `fetchNip05DocumentEvidence()`, `probeHttpsService()`, `fetchAddressableEventFromRelay()`, `probeCorrectionChannel()` | Lower-level adapters for building custom evidence collection pipelines. Each fetch has a `timeoutMs` deadline, 30,000 ms unless set (10,000 for the relay fetch, as before), and so do the collectors, which hold every fetch, check and given promise to it. Where no `fetch` is given, on a platform whose URL parser may write a host it cannot read back the library follows a redirect itself, as the platform's fetch does, and elsewhere the platform follows it, as before; the NIP-05 document fetch asks for `redirect: 'manual'` and follows no redirect it is handed |
| `canonicalRelaySubject`, `canonicalServiceSubject`, `canonicalNip05Subject`, `canonicalDomainSubject`, `canonicalLnurlpSubject`, `canonicalNip96Subject`, `canonicalNpmPackageSubject`, `canonicalPackageDigestSubject`, `canonicalGitRepositorySubject`, `canonicalGithubRepositorySubject`, `canonicalMaintainerSubject` | Canonical subject helpers for common real-world identifiers |
| `canonicalDoiSubject`, `canonicalGeoSubject` | Canonical NIP-73 subjects for a paper by DOI (`doi:<DOI name>`, with only the letters A to Z written in lower case, as the DOI Handbook makes DOI names case-insensitive for those letters only) and for a geohash cell (`geo:<geohash>`, in lower case). Each throws, rather than guess, on input it cannot take as one, such as a URL or a percent-encoded DOI |
| `canonicalPubkeySubject`, `canonicalEventSubject`, `canonicalAddressSubject` | Canonical subject helpers for Nostr-native subjects |

Freshness checks in `verifyCircleManifest`, `verifySignedDeploymentBundle`, `verifyDeploymentBundle`,
`verifyAdmissionPresentation`, and the verifiers built on them are fail closed:
expiry and future-`issuedAt` checks run against the current time unless you
pass an explicit `now` (intended for tests and historical verification).

The lists an operator keeps of what must not pass, `revokedApplicantPubkeys`
and `usedChallengeIds` for admission and `revokedCircleIds` for
`verifyCircleManifest`, are read with each entry trimmed and in lower case, so
a key written in any case still counts. An entry that is still not a
64-character hex value, such as an `npub`, or a value that is not a list, fails
what the list guards: the admission request is denied (an applicant on the
readable part of the list is still revoked), the presentation fails, and the
manifest fails as `circle.accepted_invalid`. That includes a list given as
`null` or as a string, so leave the option out for no list. Pass an array or a
`Set`: a one-shot iterator, such as a generator, is spent by the first call
that reads it, and reads as an empty list after that.

`verifyAdmissionRequest` decides a request that passes from `rank`, the lowest
rank among the events it is given, so in a federation the circle that scores
lowest sets the band. Where any event gives no rank once as a number, the
decision goes no higher than `manual-review`. Where no event gives one, or the
policy's `metricPolicies` do not name `rank`, `rank` is `null`, and such a
request is decided as `manual-review`. Under a profile that lists `rank` first,
as every built-in profile with a `rank` does, the profile verifier refuses a
request whose events between them carry `rank` from fewer signers than the
threshold, so there the cap applies only to a federation whose other events
carry enough, and a request with no rank at all is denied; under a profile that
lists another metric first, both apply as stated. To have every circle the
policy accepts take part, set the profile's `federation.minCircles` to the
number of circles it accepts; to require named circles, list them in the
policy's `requiredCircleIds`, with their publishers in `acceptedPublishers`,
so that only the named publishers' events count.

The built-in profiles include safety metadata for production UX and agentic
integrations: `proofClaims`, `proofLimitations`, `requiredControls`, and
`recommendedActions`. Use those fields to show what the proof actually supports
and which real-world checks must still happen outside nostr-veil. If you define
a custom profile, run `validateUseCaseProfileDefinition()` in tests or CI before
shipping it; warnings are where the profile may be technically valid but
underspecified for real-world decisions.

Use `companionEvidence` when a supported profile depends on facts outside the
NIP-85 event. For example, package policies can require `npm-provenance`,
`sbom`, and `vulnerability-feed`; provider policies can require
`nip05-resolution`, `https-probe`, and `dns-owner-check`; list policies can
require `list-revision-fetch`, `sample-review`, and `correction-channel`.
Missing, failed, stale, or wrong-subject evidence fails closed without changing
the underlying NIP-85 assertion. Prefer the collector helpers when the library
can fetch or normalise the observation for you, and the resolver helpers when
your application already has registry, service, or list observations from its
own infrastructure. Avoid hand-written `pass` records in production.

### `nostr-veil/membership` for private enrolment

Use this layer to decide which keys can contribute to a circle. The host
application checks real eligibility and keeps the registry private. The
[membership guide](./docs/ring-membership.md) covers each role and the
storage requirements. Times are Unix seconds and default to the local clock.

| Export | Purpose |
| --- | --- |
| `createMembershipRegistry(options, now?)` | Start with checked founders, expiry rules and separate registrar and appeal keys. |
| `createMembershipRequest(registry, action, seat, now?)` | Prepare a short-lived request to join, renew, revoke or appeal. |
| `signMembershipRequest(request, intent, privateKey)` | Sign one role's decision locally. |
| `membershipSigningDigest(request, intent)` | Get the bytes for an external BIP-340 signer. |
| `verifyMembershipInvitation(request, invite, context, now?)` | Check who invited the applicant, for which roster, key, action and time window. |
| `verifyMembershipSignature(request, signature, intent, pubkey)` | Check one role's signature against the expected key. |
| `applyMembershipDecision(registry, seatId, request, signatures, now?)` | Check the decision and return a new registry. Commit it atomically against the previous ID and revision. |
| `membershipManifest(registry, now?)` | Get the current public roster. Pause if the result is `undefined`. |

### Root export (`nostr-veil`) -- everything, plus signing

The root entry point re-exports `nostr-veil/nip85`, `nostr-veil/proof`, `nostr-veil/profiles` and `nostr-veil/membership`. The Nostr event signing helpers below are available from the root only.

| Export | Description |
|--------|-------------|
| `signEvent(template, privateKey)` | Sign an unsigned event template with BIP-340 Schnorr (`privateKey` is a 64-char hex string) -- returns a complete `SignedEvent` |
| `verifySignedEvent(event)` | Verify a signed Nostr event id and BIP-340 signature after fetching from an untrusted relay |
| `computeEventId(event)` | Compute the NIP-01 event ID (SHA-256 of canonical serialisation) |

### Options and types

**Metrics.** Contributions take `Record<string, number>`. Metrics given as a `Set` holding any entry, or as a `Map` holding an entry its own fields do not also hold with the same value, are refused (`metrics must be an object keyed by metric name`), as signing would lose that entry; a proxy over a `Map` or `Set` is not found, and is signed from its own fields, as before. Values must be finite (`NaN` and `Infinity` throw `Metric "<key>" must be a finite number`); integers are not required, and the published tag is `String(value)`. Metric names must not be a single character, start with `veil-`, be a Nostr tag with its own meaning (`expiration`, `alt`, `client`, `nonce`, `content-warning`), or be `__proto__`: contributing throws `Metric name "<name>" is reserved: ...`, aggregation rejects such a contribution, and `verifyProof` rejects an event whose signed metrics use one. This stops a single circle member from injecting a tag such as `expiration` into the published event. The publisher can still set a NIP-40 expiration or a NIP-31 alt on the event it signs: pass `{ expiration, alt }` to the aggregator. The circle does not sign these two tags; the publisher's own Nostr signature covers them, as it covers `content`. By default `verifyProof` accepts at most 128 metrics per signed message and names up to 64 characters. A metric name must not be empty: contributing throws `metric name must be non-empty`. The aggregator reads each signature tag it would publish as `verifyProof` reads one, with no limit applied, and refuses a contribution `verifyProof` would turn away whatever its limits, naming its index (`Contribution index 1 would fail verifyProof: ...`). It also refuses one signed under an LSAG domain other than ring-sig's own (`Contribution index 1 is signed under an LSAG domain nostr-veil does not use`). The limits are left to the verifier, so a contribution only a limit turns away still aggregates, unless you pass the aggregator `limits` (see the aggregation options below). The `nostr-veil/nip85` builders take typed metrics instead (all fields optional): `UserMetrics` (kind 30382: `followers`, `rank`, `first_created_at`, `post_cnt`, `reply_cnt`, `reactions_cnt`, `zap_amt_recd`, `zap_amt_sent`, `zap_cnt_recd`, `zap_cnt_sent`, `zap_avg_amt_day_recd`, `zap_avg_amt_day_sent`, `reports_cnt_recd`, `reports_cnt_sent`, `t` (string), `active_hours_start`, `active_hours_end`), `EventMetrics` (kinds 30383 and 30384: `rank`, `comment_cnt`, `quote_cnt`, `repost_cnt`, `reaction_cnt`, `zap_cnt`, `zap_amount`) and `IdentifierMetrics` (kind 30385: `rank`, `comment_cnt`, `reaction_cnt`).

**Fields left out.** An option left out, or a field left out of a policy, a profile, a circle manifest, a companion evidence entry or observation, or a fetched document (a registry entry, an SBOM, an OSV answer, a NIP-05 document or a relay event), is read as left out even where `Object.prototype` holds a field under its name. So is a field an earlier release left out of a stored result, such as `publishers` or `companionEvidence`; the report reads the fields the verifier always writes as they are given. `Object.prototype` here is that of the realm nostr-veil runs in. While it holds nothing under the name but its own built-ins, each such read is exactly as before. While a field has been added there, the read takes that field off `Object.prototype`, reads as before, and puts the field back as it was, so the read, its getters and its proxy traps are those of a process without it. A getter or proxy trap of your own that runs during such a read sees `Object.prototype` without the field, and where the read itself makes `Object.prototype` non-extensible, the field stays off. A field that cannot be taken off, because it is not configurable or `Object.prototype` cannot be extended, is read past instead: the read stops before `Object.prototype`, and a proxy is then asked only for its own fields and its prototype, so one that answers through `get` alone keeps its answer unless that answer is the value held there or the field held there is a getter. `verifySignedEvent`, whatever `Object.prototype` holds, checks an event's id and signature against the event's fields read in this way, and returns `false` where its tags is not a list or its content is not text. Not covered: the fields a proof event must hold, as `verifyProof` and the profile verifiers read them, and those a signed deployment bundle, an admission challenge or a presentation must hold (an event's signature ties its fields to it only where that signature is checked, as `verifySignedEvent` checks it; `verifyProof` checks none); the methods called on an object you give, such as the `json()` of a response your `fetch` returns, or a socket's; reads the platform or a dependency makes, such as the options of a request the library sends, or a proxy handler's traps; and the entries a list does not hold, such as a tag's missing value, which are read as a list reads them, through `Array.prototype` and then `Object.prototype`, except the name and value of a list event's `d` tag, which read a field `Object.prototype` holds, though not one `Array.prototype` holds, as left out.

**Aggregation options.** The `options` argument of `aggregateContributions` and the typed `aggregate*Contributions` helpers is either a bare function `(values: number[]) => number` or an object:

```ts
{
  aggregate?: 'median' | 'mean' | 'sum' | 'min' | 'max'  // built-in, default 'median'
  aggregateFn?: (values: number[]) => number              // custom; ignored if `aggregate` is set
  proofVersion?: 'v1' | 'v2'                              // default: the version the contributions were signed with
  kind?: number                                           // aggregateContributions only; legacy, default 30382
  expiration?: number                                     // NIP-40 expiration tag, unix seconds
  alt?: string                                            // NIP-31 alt tag, non-empty
  contributionBounds?: Record<string, { min?: number; max?: number; integer?: boolean; required?: boolean }>  // refuse a contribution outside these bounds
  limits?: Partial<VerifyLimits>                          // refuse to build an event over one of these limits
}
```

`median` and `mean` round to an integer; `sum`, `min` and `max` do not. A non-finite result throws, and an unknown `aggregate` name throws `Unknown aggregate function: <name>`. A built-in name is written to the `veil-agg` tag and `verifyProof` reads it from there, so verifying a summed tally needs no option: `aggregateContributions(circle, subject, contributions, { aggregate: 'sum' })` verifies with a bare `verifyProof(event)`. A custom function is written as `veil-agg: custom` and must be passed to the verifier too (`verifyProof(event, { aggregateFn })` or a bare function), otherwise it fails with `veil-agg is "custom": pass the aggregate function via options to verify the metric tags`.

**Limits at build time.** Without `limits` the aggregators apply no limit: a contribution only a limit turns away, such as one with a metric name over 64 characters, still aggregates, and `verifyProof` under its default limits then rejects the event. Pass `limits` to refuse such an event when you build it. They are what `verifyProof` takes, read and resolved as it reads and resolves them over `DEFAULT_VERIFY_LIMITS`, so `{ limits: {} }` holds the event to the defaults and `Infinity` lifts a limit. Once every other check has passed, a `d` tag over `maxSubjectLength` or a ring over `maxRingSize`, which every contribution shares, so that leaving one out cannot cure it, throws `The aggregated event would fail verifyProof: ...`. Then a contribution over a limit throws, naming its index in `verifyProof`'s words (`Contribution index 1 would fail verifyProof: signed metric name exceeds maximum length (64)`), so you can leave it out and aggregate the rest. Last, the event as it is returned may hold no more tags than `maxTagCount`, counting the `expiration`, `alt` and `veil-scope` tags the aggregator adds, or it throws the same event error. A value that is not a limit throws as `verifyProof` reports it (`limits.maxRingSize must be a non-negative number`). Left out, or `undefined`, no limit is applied, as before. Any value but `undefined` is read as `verifyProof` reads it, so `null` applies the defaults, and so does `limits: enabled && myLimits` where `enabled` is false: write `limits: enabled ? myLimits : undefined` to apply none. The template returned is the one built without `limits`, and the check covers that template only: tags you add to it before signing are not checked. All four aggregators take `limits`. The contribute helpers do not, as they build a contribution rather than an event, and the aggregator checks each contribution it is given.

**The publisher chooses the aggregate, and each member chooses their value.** The circle does not sign `veil-agg`, and the signatures are public, so anyone can republish the same signatures under another function: three scores of 20, 20 and 95 read as 20 under `median` and 95 under `max`, and both pass a bare `verifyProof`. A verifier that expects a particular function says so with `requireAggregate` (the built-in profiles do). A key image stops a member contributing twice, not contributing one large value, and under `sum`, `mean`, `min` or `max` one contribution can move the result. Bound each contribution with `contributionBounds`, for example `{ rank: { min: 0, max: 1, integer: true, required: true } }` for a tally of ayes; a metric with no entry is not bounded. Add `required: true` to reject a signer who left the metric out: without it that member still counts towards `distinctSigners`, so a value can rest on fewer contributions than the signer count. Aggregation then throws on a contribution outside the bounds (`Contribution index 2 metric "rank" value 3 is above the contribution maximum 1`), and `contributionBoundViolations(contribution.metrics, bounds)` lets an aggregator find and leave out such a contribution first. The profile verifiers also hold a profile's first-listed metric to the signer threshold, whatever its bound: see **Profile metrics** below.

`expiration` and `alt` are publisher tags: the circle does not sign them, and `verifyProof` does not read them as metrics. `expiration` must be a non-negative safe integer and `alt` a non-empty string, or aggregation throws. `verifyProof` accepts at most one of each, rejects an `expiration` that is not a unix time in seconds or an empty `alt`, and does not compare expiry with the clock, so archived events can still be re-checked. The profile verifiers (`verifyUseCaseProfile`, `verifyDeploymentPolicy` and the bundle verifiers built on them) do: they reject an assertion whose `expiration` is at or before `now`, because many relays and caches still serve expired events. These tags are only as trustworthy as the outer Nostr signature, which `verifyProof` does not check: verify the event signature (`verifySignedEvent`, or `requireNostrSignature` in a deployment policy) before relying on them. Other general tags (`client`, `nonce`, `-`, `L`, `l`, `i`, `content-warning`) are not accepted on veil events, and `verifyProof` reads them as unsigned metrics. A metric tag must be exactly `[name, value]`: the circle signs only those two, so `verifyProof` rejects a metric tag with anything after the value, and the same for the `d` tag and the `k` tag. The proof tags have a fixed shape too: a second `veil-ring`, `veil-threshold`, `veil-agg`, `veil-version` or `veil-scope` tag, or extra elements on any of them or on a `veil-sig`, makes the event invalid. Unknown `veil-*` tags are ignored, so a verifier keeps working when a later release adds one. A `k` tag is accepted only on kind 30385, where it names the identifier type.

**`verifyProof(event, options?)`.** `options` is a bare aggregate function or an object `{ acceptedCircleIds?, aggregateFn?, expectedKind?, requireProofVersion?, requireAggregate?, contributionBounds?, rejectSubjectInRing?, limits? }`:

| Option | Type | Meaning |
|--------|------|---------|
| `acceptedCircleIds` | `Iterable<string>` | Turn away a proof from a circle not on the list, with `Circle is not accepted`, before any signature is checked. Each id is 64-character lowercase hex. A value that is not a list, or an entry that is not such an id, fails every proof, and an empty list accepts none. It is read on each call; `verifyFederation` reads it once for all its events |
| `aggregateFn` | `(values: number[]) => number` | Needed only when `veil-agg` is `custom` |
| `expectedKind` | `number` | Reject events of any other NIP-85 kind. Recommended for v1 proofs, which are not kind-bound |
| `requireProofVersion` | `'v1' \| 'v2'` | Reject signatures of the other proof version |
| `requireAggregate` | `'median' \| 'mean' \| 'sum' \| 'min' \| 'max' \| 'custom'` | Reject the event unless its `veil-agg` tag names this function, with `veil-agg is "max" but "median" is required`. An event with no `veil-agg` tag reads as `median`. When this names a built-in function the metric tags are recomputed with it, whatever `aggregateFn` is passed. Recommended: the publisher chooses the tag |
| `contributionBounds` | `Record<string, { min?, max?, integer?, required? }>` | Reject the event if any contribution's value for a named metric is outside its bounds. Needed under `sum`, `mean`, `min` and `max`. Malformed bounds fail the proof; they are never ignored. Bounds given as a `Map`, `Set`, `WeakMap` or `WeakSet`, or one bound given as one, are malformed, as a value that is not an object is |
| `rejectSubjectInRing` | `boolean` | Fail with `Subject is a veil-ring member` when the d-tag subject is a ring member. Default `false`; `subjectInRing` is reported either way |
| `limits` | `Partial<VerifyLimits>` | Override `DEFAULT_VERIFY_LIMITS`: `maxRingSize` 1000, `maxSigPayloadBytes` 128000, `maxSignedMessageBytes` 16384, `maxMetricCount` 128, `maxMetricNameLength` 64, `maxSignatureWork` 10000 (ring size times signature tags, described below), `maxSubjectLength` 512 (UTF-16 code units of the `d` tag; no longer subject can be signed, as the LSAG election id holds it and is limited to 512 bytes), and `maxTagCount`, which, left out, is `maxRingSize + maxMetricCount + 72` (1,200), so it rises with the ring limit. A proof's signatures, distinct metric names and fixed tags must together be within it, so a proof whose members sign different metric names can need it raised. An event with more tags, a tag name longer than `maxMetricNameLength` (or 14, the longest proof tag name) that does not begin `veil-`, or a longer `d` tag fails before any tag is read. Each limit must be a non-negative number, `Infinity` to lift it, and any other value, such as `NaN` or a string, fails the proof |

`limits.maxSignatureWork` caps the ring size multiplied by the number of
signature tags, which is what verification time follows. For example, a proof
with 25 members and 10 signers needs 250 units of work. The default is 10,000
units, which allows 100 members with 100 signers. Earlier releases had no
default, and the other limits alone allow a ring of 1,000 with 1,000
signatures: a million units. A proof over the budget fails with
`Proof signature work 10100 exceeds the limit of 10000`. Raise the limit for a
larger circle, lower it for a slow device, or pass `Infinity` to lift it. The
verifier checks this after confirming the circle and before parsing
signatures. An aggregator given any `limits` applies the same budget, default
included; one given none applies no budget. A federation applies it to each
proof.

It returns `{ valid, circleSize, threshold, distinctSigners, subjectInRing, independentSigners, errors }`.

**`contributeAssertion` options and `canonicalMessageV2`.** `contributeAssertion(..., options?)` takes `{ proofVersion?: 'v1' | 'v2', kind?: number, subjectTag?: 'p' | 'e' | 'a' | 'k', subjectTagValue?: string }`; for v2 the defaults are kind 30382, tag `p` and the subject itself. The typed helpers (`contributeEventAssertion`, `contributeAddressableAssertion`, `contributeIdentifierAssertion`) take only `{ proofVersion?: 'v1' | 'v2' }`, fill in the kind and tag, and sign v2 unless given `{ proofVersion: 'v1' }`. `contributeAssertion` stays v1 by default, because it cannot know which kind the contribution will be published under. A `proofVersion` left out, `undefined` or `null` signs the helper's default; any value but `'v1'` or `'v2'` throws `proofVersion must be v1 or v2`, where before it signed the default. Aggregators follow the version the contributions were signed with, so an aggregator on this release still combines v1 contributions from members on an older one; contributions that mix versions throw, as does an explicit `proofVersion` that differs from theirs. `canonicalMessageV2(circleId, subject, metrics, context)` takes `context` as `{ kind, subjectTag, subjectTagValue }`, all required: `kind` a non-negative safe integer, `subjectTag` one of `p`, `e`, `a`, `k`, and `subjectTagValue` a non-empty string.

**External signers.** The `*Async` contribute helpers take an `LsagSigner` in place of a private key, so the key can stay on a hardware device, in a remote signer or in another process:

```ts
interface LsagSigner {
  lsagSign(request: { message: string; ring: string[]; signerIndex: number; electionId: string }):
    Promise<Contribution['signature']> | Contribution['signature']
}
```

The return value is the object `lsagSign(message, ring, signerIndex, privateKey, electionId)` gives in `@forgesworn/ring-sig`. `message` is the canonical JSON naming the circle, the subject and the metrics, so a signer can show the member what they are about to sign. The answer is treated as untrusted input: it must be an LSAG signature over that message, ring and election id, held to what the helper asked for and not to the copy the signer is handed, and it must verify, or the helper throws (`External signer signed a different message`, `External signer returned an invalid LSAG signature` and so on). The ring that ring-sig's checks run on, and that the signer is asked to sign, is the circle's members read once, by index, as a plain list of 2 to 1,000 strings, in lower case as ring-sig signs them. Before the signer is asked, what ring-sig would refuse to sign over that list is turned away, with ring-sig's errors, as the local helpers meet them: an election id over 512 bytes, a member index that is not an integer or not a position, a member twice, a message over 65,536 bytes, or a member key that is not hex or not a curve point. A member that is not a string is turned away too. A signer that throws, or fails while its answer settles, rejects with its own error, such as a member declining; a settled answer that cannot be read is `External signer did not return an LSAG signature`. Only the signature fields are kept, as plain copies, and an answer under an LSAG domain other than ring-sig's own is rejected, so nothing a signer attaches to its answer travels on. A signer can still hide data in the signature's random values, which is one more reason to use only a signer you control. A ring signature hides which member signed, so the answer cannot be checked against `memberIndex`. As with the local helpers, nothing here applies `contributionBounds`: pass them to `aggregateContributions` and `verifyProof`, which check what the signer was asked to sign. The NIP-07, NIP-46 and NIP-55 signer interfaces define no LSAG method, so this is for signers you control. It has not been exercised against a third-party signer.

**NIP-85 parse results.** `parseAssertion(event)` returns `{ kind: number, subject: string, metrics: Record<string, string | number> }`: `subject` is the `d` tag value (empty string if absent) and `metrics` holds every tag except `d`, `p`, `e`, `a`, `k`, `expiration`, `alt` and `veil-*`; the values are the raw tag strings. On an event that passes `verifyProof`, `metrics` therefore holds only circle-signed values. `parseProviderDeclaration(event)` returns `ParsedProvider[]`, each `{ kind: number, metric: string, servicePubkey: string, relayHint: string }` (the same shape as the `ProviderEntry` passed to `buildProviderDeclaration`). With a `decryptFn: (ciphertext: string) => Promise<string>` it returns a `Promise<ParsedProvider[]>`.

**Profiles options.** All timestamps are Unix seconds. `now` defaults to the current time wherever it appears. A `now` that cannot be compared, such as `NaN`, is an error in every verifier that takes one (`verification.now_invalid` where the result carries issue codes, which an admission request's result does only in its `deployment`, and circle manifest and admission presentation results do not), and `createDeploymentPolicy` throws on it: against such a value nothing would expire or go stale. So is a `maxAgeSeconds` that is not a non-negative integer (`policy.max_age_seconds_invalid`), a `minDistinctSigners` that is not a positive integer (`policy.min_distinct_signers_invalid`), and a `metricPolicies` `min` or `max` that is not a finite number (`policy.metric_policy_invalid`): read as it stands, each would switch its check off. In a policy read from a bundle, every other field the verifier reads must be absent or of its type, and `null` is not absent (a value with a check of its own, such as `maxFutureSeconds`, a companion evidence window, the accepted publishers, the contribution bounds, or a manifest's version, status and expiry, keeps its own code, and the run goes on): one that is not is rejected as `policy.field_invalid`, `profile.field_invalid` or `circle.manifest_field_invalid`, and nothing else in that policy is checked. A bundle that stored a `null` `expectedSubjectTagValue`, or a `null` `required` or `integer` in a metric entry, as `createDeploymentPolicy` could, must be reissued.

**Profile metrics.** The profile verifiers, and the policy, bundle, production and admission verifiers through them, read what each member of a proof that verified signed. A profile's first-listed metric must be signed by at least `minDistinctSigners` distinct signers, the threshold the policy sets, with one set aside where the subject is a ring member and each member counted once across a federation; short of that the proof fails as `proof.threshold_not_met` (`federation.threshold_not_met`), naming the metric. A signature that leaves the metric out still counts towards `distinctSigners`, and not towards this count. List a custom profile's primary metric first: three signers who give only the metric listed second fail. A metric listed after the first can rest on fewer values unless its bound sets `required: true`. An assertion holding a signed metric the profile does not list fails as `metric.unknown` (path `event[i].tags.<name>`), unless the deployment policy names the metric in `metricPolicies`; `verifyUseCaseProfile` takes such names as `knownMetrics`. A name admitted there must still be one NIP-85 lists for the kind, or the syntax check refuses it, and naming a metric in `contributionBounds` bounds it without admitting it. A profile that lists no metric is refused as `profile.field_invalid`. A federation profile can also hold each circle to a number of its own with `federation.minSignersPerCircle`: each event whose proof verifies must then have that many distinct signers, one set aside where the subject is a member of its ring, and, where any of them gives the first-listed metric, as many giving it, or it fails as `proof.threshold_not_met` at `event[i]`. An event that gives the metric from none of its signers is not held to it, and the federation's own count still applies. Left out, no event is held to a number of its own; that is not the same as `1`, which still sets aside a lone signer who may be the subject. A value that is not a positive integer is refused as `profile.field_invalid`. `rejectUnknownMetrics: true` is narrower: it refuses every published metric `metricPolicies` does not name, the profile's own included, so its `metricPolicies` must name at least the profile's first-listed metric, or no assertion passes. Under it, where the proof verifies, a signed metric neither listed nor named is reported twice, as `metric.unknown` with the same path, once by the profile verifier and once by the switch. A signed bundle carries the profile it was issued with, bounds included. A metric added to a built-in profile later is refused under an earlier bundle unless its `metricPolicies` names it; reissue the bundle to take it up. A bound added later, such as `required: true` on the probe committee and evaluator panel profiles, does not reach an earlier bundle either.

| Function | Options |
|----------|---------|
| `createCircleManifest(options)` | Required: `issuedAt`, `members`, `name`, `profileIds`, `purpose`. Optional: `expiresAt`, `status` (`'active' \| 'revoked' \| 'superseded'`), `supersedes`, `revokedCircleIds`, `contact`, `evidenceProcess`, `policyUri` |
| `verifyCircleManifest(manifest, options?)` | `allowSuperseded`, `now`, `profileId`, `revokedCircleIds` |
| `createDeploymentPolicy(profile, options)` | Required: `expectedSubject`, plus at least one active circle from `acceptedCircleIds` or `circleManifests`. Optional: `expectedSubjectTagValue`, `id` (default: the profile id), `maxAgeSeconds` and `minDistinctSigners` (default: the profile's), `maxFutureSeconds` (default `DEFAULT_MAX_FUTURE_SECONDS`, 60: how far ahead of the verifier's clock an assertion's `created_at` may be; `0` allows no skew, and setting it with `maxAgeSeconds` 0 throws), `metricPolicies` (`{ [metric]: { required?, min?, max?, integer? } }`, bounds on the published aggregate, and a metric named here may be signed where the profile does not list it, though a name outside NIP-85's list for the kind still fails the syntax check; it and `contributionBounds` must be plain data, as a signed bundle's policy must: objects keyed by metric name whose prototype is the plain one or none, with every field an enumerable value that is a string, a number, a boolean, `null`, or a list or plain object of them (a field of an entry left `undefined` is left out), and anything else is refused, naming where), `aggregate` (default: the profile's), `contributionBounds` (`{ [metric]: { min?, max?, integer?, required? } }`, bounds on each contribution, replacing the profile's for that metric, `required` included), `rejectUnknownMetrics` (default `false`; `true` refuses every published metric `metricPolicies` does not name, the profile's own included, so `metricPolicies` must then name the profile's first-listed metric), `requireNostrSignature` (default `false`), `acceptedPublishers` (hex pubkeys that may sign the assertion events; naming any turns `requireNostrSignature` on), `requiredCircleIds` (for a profile with a federation: circle ids, each one the policy accepts, that must each present an assertion, or the set fails as `federation.circle_missing`; it needs `acceptedPublishers`, and is taken as plain data as `metricPolicies` is), `companionEvidence`, `allowSupersededCircleIds` (default `false`), `now` |
| `createSignedDeploymentBundle(policy, options)` | Required: `id`, `issuedAt`, `privateKey` (hex). Optional: `expiresAt` (must be greater than `issuedAt`). Returns a frozen bundle carrying the `signer` pubkey and `signature`, whose `policy` is the policy exactly as JSON writes it, frozen: what was signed. Otherwise it throws, for example on a policy holding a getter, a class instance, a function, or values nested more than 100 levels deep; a field left `undefined` is left out, and `-0` is written as `0`. It writes `version: 2` where the policy names `requiredCircleIds` or its profile's federation sets `minSignersPerCircle`, and `1` for every other policy |
| `verifyUseCaseProfile(events, profile, options?)` | `acceptedCircleIds`, `aggregate`, `aggregateFn`, `contributionBounds`, `expectedSubject`, `expectedSubjectTagValue`, `knownMetrics` (metric names a member may sign beside those the profile lists; `verifyDeploymentPolicy` passes the names in `metricPolicies`, and a value that is not a list names none), `maxAgeSeconds`, `maxFutureSeconds` (an assertion dated further ahead of `now` than this fails with `assertion.created_at_future`; it is the upper end of the freshness window, so setting it with `maxAgeSeconds` 0 is an error), `limits` (as `verifyProof` takes them: an event over one is rejected as `event.limit_exceeded` before strict validation, the subject check or the proof reads its tags, and a limit that is not one fails the run as `verification.limits_invalid`, with no event checked beyond its Nostr signature), `minDistinctSigners`, `now`, `requiredCircleIds` (circles that must each present an event, read as given: one that no event's ring names fails as `federation.circle_missing`, path `requiredCircleIds[i]`), `requireKnownCircle` (fails when no accepted circle is supplied unless set to `false`). A proof whose ring names a circle missing from a non-empty list, or, unless it is `false`, any circle where the list is empty or absent, is turned away before its signatures are read, and reported as `proof.invalid` (`Circle is not accepted`, or the policy's own fault where its aggregate or bounds are malformed) beside the circle check's own issue |
| `verifyDeploymentPolicy(events, policy, options?)` | `aggregateFn`, `companionEvidence` (the supplied `CompanionEvidence[]`), `limits` (passed to `verifyUseCaseProfile`; no metric of an event over a limit is read), `now` |
| `verifySignedDeploymentBundle(bundle, options?)` | `now`, `trustedPublishers` |
| `verifyDeploymentBundle(events, bundle, options?)` | The `verifyDeploymentPolicy` options plus `trustedPublishers` |
| `verifyProductionDeployment(events, bundle, options?)` | The `verifyDeploymentBundle` options plus `requireBundleExpiry` and `requireSignedEvents`, both `true` unless set to `false` |

`trustedPublishers` is effectively required for bundle verification: without at least one valid pubkey it fails with `no trusted bundle publishers configured`. `verifyProductionDeployment` returns the bundle and policy results plus `{ decision: 'accept' | 'reject', valid, errors, issues }`.

A bundle whose policy names `requiredCircleIds`, or whose profile's federation sets `minSignersPerCircle`, is written as version 2, and every other bundle as version 1, as before. The verifiers read both. Verifiers that predate version 2 reject those bundles. Read the overall result, since an authentic bundle can still produce policy diagnostics. Current verifiers also reject a version 1 bundle that holds either field with `bundle.version_invalid`.

Every built-in profile pins the aggregate function: `median`, and `sum` for `anonymous-group-decisions`, which also bounds each ballot to 0 or 1, and for the profiles that count signers (the rebuild, sign-off and concern counts, the four flag counts, the three machine-member counts, and the five statement counts), which bound each contribution to exactly 1. The profile verifiers reject an event published under any other function (issue code `proof.aggregate_mismatch`) or holding a contribution outside the bounds (`proof.contribution_out_of_bounds`). To publish under another function, say so in the policy (`aggregate: 'mean'`) and bound each contribution. A custom profile sets `aggregate` and, per metric, `contribution: { min, max, integer }`; `validateUseCaseProfileDefinition` warns when either is missing. A signed bundle embeds the profile it was issued with, so a bundle issued by an earlier release does not carry these checks: re-issue it.

A proof does not say who published it, or when. The ring signatures are public and carry no time, so anyone can republish a favourable subset of them, or an old proof under a new `created_at`, with their own key; `maxAgeSeconds` reads the timestamp that key set. Where the circle has a designated publisher, name it: `acceptedPublishers: [aggregator.pubkey]` in `createDeploymentPolicy`. The policy then checks every event's Nostr signature and rejects an event signed by any other key (issue code `event.publisher_unaccepted`). `createDeploymentPolicy` throws on an empty or malformed list, and a policy read from a bundle with one rejects every event (`policy.accepted_publishers_invalid`). A named publisher is still trusted to include every signature it was given, and a relay can still serve that publisher's earlier event for as long as the freshness window allows. The list is not `trustedPublishers`, which names who may sign a deployment bundle. A verifier on an earlier release ignores the field in a bundle.

### Profiles example

To distribute an application policy, have an operator sign it with a separate key. This continues from the quick start using `policy`, `signed` and `generateKeypair`.

```js
import { createSignedDeploymentBundle, verifyProductionDeployment } from 'nostr-veil/profiles'

const operator = generateKeypair()
const now = Math.floor(Date.now() / 1000)
const bundle = createSignedDeploymentBundle(policy, {
  id: 'abuse-reporting-2026-01',
  issuedAt: now,
  expiresAt: now + 24 * 60 * 60,
  privateKey: operator.privkey,
})

// The verifier pins the operator's pubkey and checks the fetched events
const verdict = verifyProductionDeployment(signed, bundle, { trustedPublishers: [operator.pubkey] })
// verdict.decision === 'accept', verdict.valid === true, verdict.errors === []
```

A bundle signed by any other key fails with the issue code `bundle.signer_untrusted`, and an event signed by any key but the aggregator's fails with `event.publisher_unaccepted`. For the other built-in profiles, companion evidence and the report helpers, see [examples/production-recipes.ts](./examples/production-recipes.ts), which runs seven production-shaped gates (`npm run test:production-recipes`).

---

## CLI

Installing the package puts a `nostr-veil` binary on your path (`npx nostr-veil --help` also works).

```bash
nostr-veil assert user <pubkey> [--json '<metrics>']
nostr-veil assert event <event-id> [--json '<metrics>']
nostr-veil assert address <address> [--json '<metrics>']
nostr-veil assert identifier <id> <k-tag> [--json '<metrics>']
nostr-veil provider-declare [--json '<entries>']
nostr-veil verify '<event-json>' [--kind <n>] [--aggregate <fn>] [--max-signature-work <n>]
nostr-veil complete-admission <gate.json> <signed-device-request.json>
nostr-veil --help
```

- `assert` builds a plain NIP-85 assertion (kind 30382, 30383, 30384 or 30385 respectively) and signs it with one key. It does not make ring signatures; use the library for that. `--json` takes a JSON object of metrics, for example `--json '{"rank":74}'`. Without it the metrics are empty.
- `provider-declare` builds and signs a kind 10040 provider declaration. `--json` takes a JSON array of `{ kind, metric, servicePubkey, relayHint }` entries.
- `assert` and `provider-declare` read the signing key from `NOSTR_SECRET_KEY` (64-char hex) or from the file named by `NOSTR_SECRET_KEY_FILE`, which takes precedence. They print the signed event as JSON on stdout, ready to pipe to a relay publisher.
- `verify` needs no key. `<event-json>` is the event itself as an inline JSON string, not a file path (for a file use `nostr-veil verify "$(cat event.json)" --kind 30382`). The event must be a JSON object with a `tags` array. `--kind <n>` takes a non-negative integer and applies the `expectedKind` check; it is recommended for v1 proofs. `--aggregate <fn>` takes `median`, `mean`, `sum`, `min` or `max` and applies the `requireAggregate` check. Without it `verify` accepts whichever function the event names, and the publisher chooses that, so the same signatures also verify as a `max` or a `min`. An option may come before or after the event, written `--kind 30382` or `--kind=30382`. The command fails on unknown or duplicate options.
- `--max-signature-work <n>` takes a non-negative safe integer. It refuses proofs whose ring size multiplied by signature count exceeds the limit. Left out, the library's default of 10,000 applies. Use `--max-signature-work 48` to apply the tested interactive atlas budget. The library option is `limits: { maxSignatureWork: 48 }`.
- `complete-admission` uses the trusted room configuration and the device's signed request to build a membership proof locally. Pipe the dedicated enrolment key in lowercase hex to stdin. The completed request is JSON on stdout, ready to paste into the device's membership prompt. [Admission CLI guide](./docs/use-case-pages/relay-community-admission.md#complete-the-membership-proof-with-the-cli)
- `verify` prints the `verifyProof` result as JSON. It exits 0 even when `valid` is `false`, and exits 1 only for bad arguments or unparseable JSON, so read the `valid` field rather than the exit code.

---

## How it works

Each member of a trust circle independently submits their scores. Under the hood, each submission is wrapped in a ring signature -- a cryptographic envelope that proves "a member of this group signed this" without revealing which member.

The published event carries extra tags on top of the standard NIP-85 format:

- `veil-ring` -- the full list of circle members (the group who could have contributed)
- `veil-threshold` -- how many members actually contributed vs. total circle size
- `veil-agg` -- which aggregate function produced the metric tags: `median` (default), `mean`, `sum`, `min`, `max`, or `custom`
- `veil-sig` (one per contributor) -- the ring signature and a duplicate-detection token
- `veil-version` -- present only on proof v2 events
- `veil-scope` -- present only for a federated circle; see [Cross-circle deduplication](#cross-circle-deduplication)

The publisher may also add a NIP-40 `expiration` or a NIP-31 `alt` tag. The circle does not sign these; they carry only the publisher's own Nostr signature.

A verifier calls `verifyProof`, which:

1. Checks each ring signature is valid (a real member signed it)
2. Checks the duplicate-detection tokens are all different (nobody voted twice)
3. Confirms the threshold metadata matches the ring and distinct signatures
4. Confirms the published metric tags match the aggregate of the signed contributions

At no point does verification require knowing which member produced which signature. The group membership is public. The identities of the actual contributors are not. The signed metric values are public inside the proof, so nostr-veil hides contributor identity, not the fact that an anonymous contributor submitted a particular score.

Aggregation is median by default. Pass `{ aggregate: 'mean' | 'sum' | 'min' | 'max' }` to `aggregateContributions` (or any typed `aggregate*Contributions` helper) to choose another built-in. The name is recorded in the `veil-agg` tag and `verifyProof` reads it from there, so a summed tally verifies with a bare `verifyProof(event)`. Only a custom function (`{ aggregateFn }`, recorded as `veil-agg: custom`) must be passed to `verifyProof` as well, otherwise verification fails. See [Options and types](#options-and-types).

### Proof v2

Proof v1 signs the circle ID, the `d`-tag subject, and numeric metrics, and it uses `veil:v1:<scope-or-circleId>:<subject>` as the LSAG election ID. It is still the default for `contributeAssertion`.

Proof v2 signs the same data plus the NIP-85 assertion kind and the subject hint tag/value (`p`, `e`, `a`, or `k`), and derives the key image from that semantic context. That prevents a valid contribution for one assertion class being replayed as another when a subject string is reused, and on kind 30385 it is what signs the `k` tag. Since 0.32.0 the typed helpers sign v2 by default; verifiers have accepted v2 since 0.14.0. When a circle upgrades, upgrade the aggregator first: an aggregator on 0.32.0 combines v1 contributions from older members, but an aggregator before 0.32.0 assumes v1 and rejects the v2 contributions that 0.32.0 members now send, unless they pass `{ proofVersion: 'v1' }`.

This continues from the [Quick start](#quick-start): `alice` and `circle` are defined there. `eventId` is the 64-char lowercase hex id of the Nostr event being assessed; the typed helpers throw if it is not.

```ts
import { contributeEventAssertion, aggregateEventContributions, verifyProof } from 'nostr-veil'

const eventId = '0123456789abcdef'.repeat(4) // placeholder: use the real event id

const contribution = contributeEventAssertion(
  circle,
  eventId,
  { rank: 90 },
  alice.privkey,
  circle.members.indexOf(alice.pubkey),
  { proofVersion: 'v2' },
)

// One contribution keeps the example short; a real workflow collects several.
const eventAssertion = aggregateEventContributions(circle, eventId, [contribution], { proofVersion: 'v2' })
const eventResult = verifyProof(eventAssertion, { requireProofVersion: 'v2' })
// { valid: true, circleSize: 3, threshold: 1, distinctSigners: 1,
//   subjectInRing: false, independentSigners: 1, errors: [] }
```

Old v1 events still verify without changes. Use `requireProofVersion: 'v2'` only when your application policy wants to reject legacy proofs for that workflow.

Note that v1 signatures are not bound to the event kind: a valid v1 proof can
be re-published under a different NIP-85 kind with the same `d` tag (for
example, a user assertion re-tagged as an event assertion) and still pass bare
`verifyProof`. When consuming v1 proofs, pass `expectedKind` so verification
fails unless the event carries the kind your workflow expects:

```ts
import { NIP85_KINDS, verifyProof } from 'nostr-veil'

// legacyAssertion is an event created with proof v1.
const legacyResult = verifyProof(legacyAssertion, { expectedKind: NIP85_KINDS.USER })
```

The CLI equivalent is `nostr-veil verify '<event-json>' --kind 30382`; see [CLI](#cli).

---

## Threat model

nostr-veil is a privacy layer for already-defined trust circles. It gives you:

- Anonymous membership proof: each contribution was signed by some member of the public ring, without revealing which member.
- Duplicate detection: one member cannot contribute twice within the same circle/scope and subject without reusing the same LSAG key image.
- Signed metric integrity: `verifyProof` checks the published metric tags against the aggregate of the signed contribution messages.
- Optional semantic binding: proof v2 binds the assertion kind and subject hint tag into the signed message and election ID.
- Standard NIP-85 output: non-veil clients can still read the aggregate score.

The boundary is deliberately narrow. Pair each limitation with the right
application control:

- The ring membership list is public; use a cover set large enough for the risk
  and avoid circles that reveal vulnerable participants by membership alone.
- Anonymous metric values are public so anyone can recompute the aggregate;
  publish only metrics your workflow is comfortable exposing.
- Network, timing, relay, and collector metadata are outside the proof; use
  batching, transport privacy, and careful logging for sensitive collection.
- Circle quality is social policy; publish admission, rotation, Sybil, and
  conflict rules for circles that drive real decisions.
- A shared federation `scope` intentionally reveals cross-circle overlap by key
  image; use scoped federation only when deduplication is worth that signal.
- The publisher chooses the aggregate function, which signatures to include and
  the event's `created_at`. The circle signs none of the three, and the
  signatures are public. Anyone can republish a subset of them, the same set as
  a `max` or a `min`, or an old proof under a new timestamp, with their own key.
  Pin the function with `requireAggregate` (the built-in profiles do), set the
  signer threshold to a turnout that matters for the circle, and where the
  circle has a designated publisher name its key in the deployment policy
  (`acceptedPublishers`). A named publisher is still trusted to include every
  signature, and a relay can still serve its earlier event for as long as the
  freshness window allows.
- A key image stops a member contributing twice, not contributing one large
  value. Under `sum`, `mean`, `min` or `max`, bound each contribution with
  `contributionBounds`.
- A key image depends only on the member's private key and the election id.
  Whoever holds a member's key, then or later, can find that member's
  contributions; a member can prove what they signed; and a non-signer can prove
  they did not, so a whole roster can be asked for alibis. Use per-circle keys
  that are destroyed after use where that matters, and do not rely on
  nostr-veil where keys can be seized or members can be made to show which
  contribution is theirs.
- An event grows with ring size times signers, because each signature carries
  one response per ring member, and verification time grows the same way. A
  ring of 100 with 10 signers is about 80 KiB, above the 64 KiB default event
  limit of a stock strfry relay. Size circles for the relays in use.

For sensitive deployments, combine nostr-veil with careful collection,
transport privacy, key hygiene, and a clear policy for how circles are admitted
and rotated.

Production verifiers should prefer `verifyProductionDeployment()` over manually
composing lower-level checks. It returns the existing human-readable `errors`
plus stable `issues[].code` values such as `bundle.signer_untrusted`,
`event.signature_invalid`, `event.publisher_unaccepted`, `circle.unaccepted`,
and `metric.below_min`. Read the codes from `issues`, not from the `errors`
strings, which quote text from the event. Use
`explainVerificationIssue()` or `remediationForIssue()` to show the exact
operator action for each failure. A code this version does not know, such as
one a later release wrote into a stored result, is explained as unknown and
asks for `manual-review`, and the decision report then reads no control as
passed. For application UI, audit logs, and support
runbooks, `verifyProductionDeploymentReport()` returns the same decision with a
recommended action, expanded issue remediations, and pass/fail/not-checked
status for the production controls.

A bundle's policy is applied only when the bundle is authentic: validly signed
by a key in `trustedPublishers`. For any other bundle the decision is `reject`,
no assertion is verified against its policy, and the report shows the policy
controls as `not-checked` and leaves the profile, the policy id and the subject
blank. Events, bundles and admission presentations can come
from anyone. A malformed event, or a malformed bundle that is not authentic, is
rejected with an issue code, and a malformed presentation is denied with an
error. No verifier throws on any of them. That does not cover a bundle you
signed yourself with a malformed policy inside: check what you sign.

---

## Use cases

The shipped primitives support more than user trust scores. See
[docs/use-cases.md](./docs/use-cases.md) for the implementation field guide:
one worked page per use case, subject formats, helper functions, metrics,
proof-v2 verification, and the operational controls needed beyond the proof.

Supported today:

- User reputation and abuse reporting with NIP-85 kind 30382 user assertions.
- Source corroboration and peer review, using NIP-85 kind 30382 for pubkeys or kind 30385 for NIP-73/external identifiers.
- Event and claim verification with NIP-85 kind 30383 event assertions via `aggregateEventContributions`.
- Article, long-form note, research, grant, and proposal review with NIP-85 kind 30384 addressable event assertions via `aggregateAddressableContributions`.
- Relay, service, vendor, marketplace, package, release, maintainer, NIP-05, and domain reputation with NIP-85 kind 30385 identifier assertions via `aggregateIdentifierContributions`.
- Verifier and issuer legitimacy, so communities can decide which personhood, residency, credential, or witness verifiers they accept without exposing every reviewer.
- Anonymous co-signing of direct NIP-VA credentials, with an endorsement of the exact credential revision, a private holder-signed presentation, and an issuer-authoritative freshness and revocation check.
- Community list, labeler, and moderation-list reputation where users can compare curation sources without mapping every reviewer.
- Federated moderation where scoped circles count overlapping contributors once, not once per circle.
- Coalition head-counts for an authenticated roll call, with named rosters, a minimum turnout per organisation, and one count per participating key across overlapping rosters.
- Sharded counts that fit individual assertions to a relay's event budget while counting each signing key once across the complete set.
- Rolling rosters that count participation once per key when an approved roster expands during a round.
- Anonymous advisory voting on signed binary motions, with one ballot per enrolled key, an exclusive closing time and quorum verification.
- Privacy-preserving onboarding where an already-trusted circle can vouch for a new account without naming the individual vouchees.
- AI agent trust and vouching, where a human-curated circle vouches for an agent's pubkey without naming the humans. Agent-only circles prove nothing about Sybil resistance.
- Ecash mint reliability and Lightning service-provider and wallet back-end reputation, with NIP-85 kind 30385 identifier assertions under `k` namespaces of their own (`38172` and `13194`), from circles that score many mints or providers, so that membership does not show which one a member uses.
- DVM and paid API reputation from paying customers, on the service's Nostr pubkey with NIP-85 kind 30382 user assertions.
- Client app review by NIP-89 handler record with NIP-85 kind 30384, and MCP server, agent tool, and skill review with NIP-85 kind 30385 under a `k` namespace of its own (`40000`), apart from release review.
- Software supply chain signals: counts of reproducible-build confirmations on a package digest and of release or merge sign-offs on a git commit (kind 30385 under `k` namespaces of their own, `40001` and `40002`, summed with each contribution bounded to exactly 1), vulnerability confirmation on a private advisory event id before disclosure and review of model weights, data sets, and firmware images through their NIP-94 file metadata event (kind 30383), and a count of concerns about a maintainer's or a release-signing key (kind 30382).
- Flags and warnings that surface only once enough distinct members have raised them: misconduct reports about a person's pubkey (kind 30382), and scam payee flags on a Lightning address, counterfeit and product-safety reports on a GS1 batch URI, and censorship and outage sightings of a relay from a network on a day (kind 30385), each a count with every flag bounded to exactly 1 under `sum`; and hazard and near-miss reports on a site register entry for the month (kind 30385), which publish the median severity. A surfaced flag shows how many members raised it, not that it is right, and it hides who raised it only while the ring is well above the count and the collector cannot see who sent each flag.
- Collective statements with NIP-85 kind 30383 event assertions: petitions and open letters, co-signed advisories and statements, leak authentication, multi-source confirmation of a claim, and field confirmations of an incident. Each counts the distinct members of a public ring who signed one event, as signatures of exactly 1 under `sum`. The proof does not show which members signed, but a count equal to the ring size shows that all did, and a collector who sees who sends each signature knows who did.
- Nostr-native subjects: reviews of a NIP-99 classified listing, a NIP-72 moderated community, and a NIP-54 wiki entry or a competing fork of it, by address (kind 30384; the record can change after it is scored, so record the event id of the revision reviewed), freelancers' scores of a client who posts jobs and bounties, by its key (kind 30382), and implementers' stances on a protocol proposal sent as a NIP-34 patch or pull request, by event id (kind 30383).
- Machines as members: the median of a probe committee's readings of whether a relay answered in an hour (kind 30385 under `k` `10166`), the median of an evaluator panel's scores for a model output, by the id of the event that carries it, such as a NIP-90 job result (kind 30383), and counts, each contribution bounded to exactly 1 under `sum`, of an agent fleet's flags on an event (kind 30383), of road hazard reports from enrolled vehicles and sensors in a geohash cell for an hour (kind 30385 under `k` `40003`), and of threat-intelligence sightings of a file by its SHA-256 on a day (kind 30385 under `k` `1063`). A machine key costs nothing to mint, so what a count or a median shows rests on the curator's rule for admitting keys, and distinct keys are not distinct machines, models, operators, or sensors.
- People in roles: members' scores of a community moderator or admin by key (kind 30382), of an employer and of a letting agent, landlord business, or contractor by the domain it trades under (kind 30385 under `k` namespaces of their own, `40004` and `40005`), and of one run of a course and of an event or a talk by their NIP-52 calendar records (kind 30384), each the median of coarse steps. The party scored usually knows who dealt with it and how it treated each of them, so a score is the circle's opinion, published only once well more members have dealt with the party than the threshold, and every value stays visible to it.
- Providers, places, and papers: members' scores of an exchange, custodian, or trading platform, of a hardware, hosting, or VPN provider, and of an investor, funder, or grant programme, by the domain each trades under (kind 30385 under `k` namespaces of their own, `40006`, `40007`, and `40008`), of a venue open to the public by the NIP-73 geohash of the cell that holds its entrance (`k` `geo`), and of one version of a research paper by its DOI (`k` `doi`), each the median of coarse steps from one ring formed for a wider group, such as a whole guild, so that membership does not show which platform, provider, funder, or venue a member deals with, or which paper a member reads. The party scored can often tell who dealt with it, so a score is the circle's opinion, published only once well more members have dealt with the party than the threshold, and a venue score shows that the group's members know the place.
- Measurement and pulses: the medians of a team's answers to a monthly pulse, by team, statement, and month (kind 30385 under `k` `1068`), of a panel's probabilities for a forecasting question, by round (`k` `40009`), of a team's estimates of an item of work, by round (`k` `1621`), and of a roster's responses to one question of a survey, one response per member to each question (`k` `40010`), each subject published before it opens for members to copy, and teammates' scores of one another for a bonus round, by the fresh key each enrolled in the ring that scores them (kind 30382), for which the verifier sets one signature aside, so a score needs four signers. Each is the median of coarse steps, and a team or a panel is small, so every value stays visible to a lead who knows the facts behind it, and a median is published only once well more members have taken part than the threshold.
- Liveness and canaries: counts, each period, of the staff who attest to a warrant canary that they know of no order of the kind it names (kind 30385 under `k` `40011`), of an arrangement's trustees who check in to a dead-man quorum (`40012`), of a roster's members who check in (`40013`), and of a body's members who renew their confidence in a mandate (`40014`), and counts of a security council's calls to pause a system (`40015`), each contribution bounded to exactly 1 under `sum`. The trip point, such as a canary's threshold equal to the size of its ring, is set in the deployment policy, and each periodic subject ends with a value published only once the period opens, as a contribution signs no time. A count shows how many signed, not who, but one below the size of the ring shows that someone did not, and a canary shows what members signed, not that no order was served.
- Judging and assessment: the medians of a contest's judges' scores of an entry, by the event the organiser publishes for it when a round's judging opens, and of markers' marks of a submission under a candidate number, by the event the school publishes for it when marking opens (kind 30383), from at least three markers where double marking has two, and the median of the answers of referees a candidate nominated, by the candidate's key outside the ring (kind 30382); counts of the keys of a round's reviewer pool that stand behind a referee report, and of entrant keys that stand behind a submission judged without its author's name (kind 30383, each contribution bounded to exactly 1 under `sum`), which an author who keeps their ring key can later claim with a second signature from a ring of that key and the key they claim under, under the contest's scope, whose key image matches the entry's. A panel is small and often known, so every value stays visible to whoever knows it, the ring cannot show that a member with a conflict stayed out, and a claim is the author's choice, can be compelled, and is impossible once the ring key is lost.
- Private roster-based community admission with session-bound proofs, atomic
  grants and a reference service for staged, rate-limited and revocable
  writes. The pubkey-bound path uses a kind 30382 vouch and separate
  challenge. [Relay or community admission](./docs/use-case-pages/relay-community-admission.md)

nostr-veil proves that distinct keys from a public trust circle contributed. Trust-circle formation, Sybil policy, revocation, and anonymous access control are separate application-layer decisions.

---

## Cross-circle deduplication

By default every trust circle is cryptographically isolated. A contributor's duplicate-detection token -- the LSAG key image -- is derived from the circle itself, so the same person contributing to two different circles produces two unrelated tokens. Nobody can tell the circles share a member.

That isolation is the right default, but it caps a trust score at one circle. To count honestly across a *federation* of circles all assessing the same subject, give them a shared `scope`:

```ts
// Two community moderation circles, one federation
const circleA = createTrustCircle(membersA, { scope: 'community-moderators' })
const circleB = createTrustCircle(membersB, { scope: 'community-moderators' })
```

Scopes are lowercase slugs: letters, digits, dot, hyphen, and underscore.

Circles sharing a `scope` derive the key image from the scope rather than the circle, so a contributor who appears in several of them produces the *same* token in each. `verifyFederation` gathers events from across the federation, verifies each one, and counts the distinct contributors -- matched by key image, never by identity:

```ts
import { verifyFederation } from 'nostr-veil'

// Aggregated events from every circle in the federation, all about the same subject
const result = verifyFederation([circleAEvent, circleBEvent, circleCEvent])
// { valid: true, scope: 'community-moderators', circleCount: 3,
//   totalSignatures: 7, distinctSigners: 5, subjectInRing: false,
//   independentSigners: 5, ... }
// distinctSigners < totalSignatures: two contributors signed in more than one circle
```

A scoped event carries a `veil-scope` tag, which both `verifyProof` and `verifyFederation` read automatically. `verifyFederation` rejects the federation if the events disagree on kind, subject or scope, were signed under different election ids (a different proof version, or for v2 a different bound subject tag or `k` value, gives one signer a different key image), or if any event is unscoped -- an isolated circle's key images cannot be matched across circles. Circles created without a `scope` behave exactly as before: no tag, fully isolated.

**Trade-off.** A shared scope is what enables cross-circle counting, and equally what makes cross-circle membership *overlap* observable: anyone collecting the events can see that one contributor signed in several circles, still without learning who. Use a `scope` when federated counting is worth that signal, and omit it otherwise.

**Which circles take part.** `verifyFederation` checks the events it is given and reports `circleCount`; a federation profile holds that count to `federation.minCircles`. Where every circle a deployment accepts must take part, set `minCircles` to the number of circles the policy accepts. To require named circles, list them in the policy's `requiredCircleIds`: a set that holds no event from one of them fails as `federation.circle_missing`. `createDeploymentPolicy` takes `requiredCircleIds` only with `acceptedPublishers`, so that only the named publishers' events count. To hold each circle to its own number of signers, set `federation.minSignersPerCircle` in the profile. A bundle that uses either field is signed as version 2, which verifiers that do not read the fields refuse.

---

## Companion projects

nostr-veil is one layer of a broader identity and trust stack:

- [@forgesworn/ring-sig](https://github.com/forgesworn/ring-sig) -- The ring signature engine (the core cryptography)
- [nsec-tree](https://github.com/forgesworn/nsec-tree) -- Generate separate anonymous identities from a single master key
- [canary-kit](https://github.com/forgesworn/canary-kit) -- Detect when someone is being coerced (duress signals)
- [signet](https://github.com/forgesworn/signet) -- Decentralised identity verification for Nostr
- [dominion](https://github.com/forgesworn/dominion) -- Epoch-based encrypted content access control

Each project is independently maintained and published. nostr-veil focuses solely on anonymous trust assertions.

---

## Further reading

- [IMPACT.md](./IMPACT.md) -- Problem statement and ecosystem impact
- [docs/use-cases.md](./docs/use-cases.md) -- Concrete implementation map with individual worked use-case pages
- [CONTRIBUTING.md](./CONTRIBUTING.md) -- Setup, testing, and PR guidelines
- [SECURITY.md](./SECURITY.md) -- Vulnerability reporting and cryptographic scope
- [llms.txt](./llms.txt) -- Machine-readable project summary for LLMs
- [CLAUDE.md](./CLAUDE.md) -- AI agent instructions for contributing

## Part of the ForgeSworn Toolkit

[ForgeSworn](https://forgesworn.dev) builds open-source cryptographic identity, payments, and coordination tools for Nostr.

| Library | What it does |
|---------|-------------|
| [nsec-tree](https://github.com/forgesworn/nsec-tree) | Deterministic sub-identity derivation |
| [ring-sig](https://github.com/forgesworn/ring-sig) | Ring signature engine (core cryptography) |
| [range-proof](https://github.com/forgesworn/range-proof) | Pedersen commitment range proofs |
| [canary-kit](https://github.com/forgesworn/canary-kit) | Coercion-resistant spoken verification |
| [spoken-token](https://github.com/forgesworn/spoken-token) | Human-speakable verification tokens |
| [toll-booth](https://github.com/forgesworn/toll-booth) | L402 payment middleware |
| [geohash-kit](https://github.com/forgesworn/geohash-kit) | Geohash toolkit with polygon coverage |
| [nostr-attestations](https://github.com/forgesworn/nostr-attestations) | NIP-VA verifiable attestations |
| [dominion](https://github.com/forgesworn/dominion) | Epoch-based encrypted access control |
| [nostr-veil](https://github.com/forgesworn/nostr-veil) | Privacy-preserving Web of Trust |

## Licence

MIT
