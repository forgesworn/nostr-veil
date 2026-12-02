import { NIP85_KINDS } from '../nip85/types.js'
import { field } from '../field.js'
import type { ContributionBound } from '../proof/types.js'
import type { MetricProfile, UseCaseProfile } from './types.js'

const rankMetric: MetricProfile = {
  name: 'rank',
  meaning: 'Application-defined confidence score from 0 to 100.',
  direction: 'higher-is-better',
}

const reactionMetric: MetricProfile = {
  name: 'reaction_cnt',
  meaning: 'Count-like corroborating interaction signal.',
  direction: 'count',
}

const commentMetric: MetricProfile = {
  name: 'comment_cnt',
  meaning: 'Count-like review or discussion signal.',
  direction: 'count',
}

const reportMetric: MetricProfile = {
  name: 'reports_cnt_recd',
  meaning: 'Count of received reports included in the signed reviewer signal.',
  direction: 'count',
}

/**
 * A confirmation, a sign-off or a concern can only say yes. Each member
 * contributes exactly 1, so the published sum is the number of members who
 * said it, which is also the count of distinct signers. A key image stops a
 * second contribution, not one worth more than 1, and `required` stops a
 * signer who left the metric out from counting.
 */
const yesOnly: ContributionBound = { min: 1, max: 1, integer: true, required: true }

/**
 * Every built-in profile pins the aggregate function: median unless the
 * profile names another. The publisher chooses the `veil-agg` tag and the
 * circle does not sign it, so without a pin the same signatures can be
 * republished as a max or a min and still verify.
 */
function profile(profile: UseCaseProfile): UseCaseProfile {
  return { aggregate: 'median', ...profile }
}

interface SafetyOptions {
  proofClaims: string[]
  proofLimitations: string[]
  recommendedActions: string[]
  requiredControls: Array<{ risk: string; control: string }>
}

const commonFailurePolicy = [
  'Reject malformed NIP-85 events and invalid nostr-veil proofs.',
  'Reject stale assertions outside the application freshness window.',
  'Reject assertions from circles that are not accepted by the deployment policy.',
  'Treat the score as a threshold signal, not as proof that the underlying real-world claim is true.',
]

const commonProofClaims = [
  'Distinct members of the accepted circle contributed to the same canonical subject.',
  'The published aggregate metrics match the signed anonymous contributions.',
  'Proof v2 binds the contribution to the NIP-85 kind and subject hint used by the profile.',
]

const commonProofLimitations = [
  'It does not prove the underlying real-world claim is true.',
  'It does not prove the circle is socially legitimate or Sybil-resistant.',
  'It does not replace deployment policy, freshness, revocation, or evidence handling.',
  'It does not show that every contribution the circle made is included: the signatures are public, so any publisher can republish a subset of them.',
  'It does not show when the circle signed: the ring signatures carry no time, so the freshness window reads a timestamp the publisher sets.',
]

const commonRequiredControls = [
  {
    risk: 'Untrusted or stale circle membership.',
    control: 'Use accepted circle manifests with admission, rotation, revocation, expiry, and conflict rules.',
  },
  {
    risk: 'Ambiguous or replayed subjects.',
    control: 'Canonicalise the subject before signing and verify the exact expected subject, kind, and subject hint.',
  },
  {
    risk: 'Unsafe automatic action from a score alone.',
    control: 'Gate application decisions with metric bounds, freshness, thresholds, audit logs, and manual-review fallbacks.',
  },
  {
    risk: 'A publisher republishing a favourable subset of the signatures, the same signatures under another aggregate function, or an old proof under a new timestamp.',
    control: 'Keep the aggregate the profile pins, set minDistinctSigners to a turnout that matters for the circle size, and where the circle has a designated publisher name its key in the deployment policy (acceptedPublishers) so that no other key can republish the circle\'s signatures.',
  },
]

function safety(options: SafetyOptions): Pick<
  UseCaseProfile,
  'proofClaims' | 'proofLimitations' | 'recommendedActions' | 'requiredControls'
> {
  return {
    proofClaims: [...commonProofClaims, ...options.proofClaims],
    proofLimitations: [...commonProofLimitations, ...options.proofLimitations],
    recommendedActions: options.recommendedActions,
    requiredControls: [...commonRequiredControls, ...options.requiredControls],
  }
}

const peopleControls = [
  {
    risk: 'The score could be used as an unappealable judgement about a person.',
    control: 'Publish appeal, evidence-retention, reviewer-conflict, and moderation-escalation rules before acting on the score.',
  },
]

export const USER_REPUTATION_ABUSE_REPORTING_PROFILE = profile({
  id: 'user-reputation-abuse-reporting',
  title: 'User reputation and abuse reporting',
  group: 'People',
  status: 'supported',
  kind: NIP85_KINDS.USER,
  subjectTag: 'p',
  subjectFormats: ['pubkey'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric, reportMetric],
  failurePolicy: commonFailurePolicy,
  ...safety({
    proofClaims: [
      'The accepted reviewers produced an anonymous threshold signal about the target pubkey.',
    ],
    proofLimitations: [
      'It does not prove abuse occurred or that a user should be punished automatically.',
    ],
    recommendedActions: [
      'Show reputation context, queue moderation review, or apply proportionate friction according to the community policy.',
    ],
    requiredControls: peopleControls,
  }),
})

export const PRIVACY_PRESERVING_ONBOARDING_PROFILE = profile({
  id: 'privacy-preserving-onboarding',
  title: 'Privacy-preserving onboarding',
  group: 'People',
  status: 'supported',
  kind: NIP85_KINDS.USER,
  subjectTag: 'p',
  subjectFormats: ['pubkey'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: commonFailurePolicy,
  ...safety({
    proofClaims: [
      'The accepted onboarding circle vouched for the target pubkey without revealing which members contributed.',
    ],
    proofLimitations: [
      'It does not prove the person is safe, unique, non-Sybil, or entitled to unlimited access.',
    ],
    recommendedActions: [
      'Use the signal to reduce onboarding friction, then keep normal rate limits, abuse monitoring, and recovery paths.',
    ],
    requiredControls: [
      ...peopleControls,
      {
        risk: 'Onboarding can become a Sybil shortcut.',
        control: 'Combine the score with rate limits, staged permissions, abuse monitoring, and circle accountability.',
      },
    ],
  }),
})

export const AI_AGENT_TRUST_PROFILE = profile({
  id: 'ai-agent-trust',
  title: 'AI agent trust and vouching',
  group: 'Agents',
  status: 'supported',
  kind: NIP85_KINDS.USER,
  subjectTag: 'p',
  subjectFormats: ['pubkey'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: commonFailurePolicy,
  ...safety({
    proofClaims: [
      'A human-curated circle vouched for the agent pubkey without revealing which members contributed.',
    ],
    proofLimitations: [
      'It does not show the agent is safe, aligned, non-malicious, or still controlled by its operator.',
      'It does not show the agent is the only one its operator runs: one operator can have many vouched agents.',
      'Agent keys are free, so a circle made only of agent keys is a Sybil farm and its vouches should be ignored.',
    ],
    recommendedActions: [
      'Use the vouch as one input before reading a DM, accepting a task, paying an invoice, or admitting a key, and keep spending caps and human approval for high-risk actions.',
    ],
    requiredControls: [
      ...peopleControls,
      {
        risk: 'A circle of agents or a partly trusted ring is accepted as a human vouch.',
        control: 'Accept a proof only when the circle ID is on the accepted list, the publisher is trusted, or every ring member is already trusted; a fraction of trusted members is not enough. Report proofs from unknown circles as unverified-origin.',
      },
      {
        risk: 'The agent key leaks, rotates, or changes operator.',
        control: 'Use short expiry, publish a revocation, and vouch for the replacement key afresh after re-review.',
      },
      {
        risk: 'A vouched agent misbehaves after admission.',
        control: 'Apply post-admission enforcement, rate limits, and logging, and have the circle re-review and revoke.',
      },
      {
        risk: 'The subject appears in its own ring.',
        control: 'Discount one signature per scope before comparing against the threshold.',
      },
    ],
  }),
})

export const SOURCE_CORROBORATION_PROFILE = profile({
  id: 'source-corroboration',
  title: 'Source corroboration',
  group: 'Content',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  subjectTagValue: '0',
  subjectFormats: ['source'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: commonFailurePolicy,
  ...safety({
    proofClaims: [
      'The accepted editorial or review circle anonymously corroborated the same source identifier.',
    ],
    proofLimitations: [
      'It does not prove the source is truthful, safe to expose, or safe to contact.',
    ],
    recommendedActions: [
      'Use the signal to route editorial attention while preserving separate fact-checking and source-protection workflows.',
    ],
    requiredControls: [
      {
        risk: 'Corroboration can expose source relationships or operational timing.',
        control: 'Use secure collection, batching, minimised logs, source-protection rules, and separate evidence review.',
      },
    ],
  }),
})

export const EVENT_CLAIM_VERIFICATION_PROFILE = profile({
  id: 'event-claim-verification',
  title: 'Event and claim verification',
  group: 'Content',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric, reactionMetric],
  failurePolicy: commonFailurePolicy,
  ...safety({
    proofClaims: [
      'The accepted fact-checking or moderation circle anonymously scored the exact event id.',
    ],
    proofLimitations: [
      'It does not prove the event is objectively true or false.',
    ],
    recommendedActions: [
      'Display context, confidence, or review status beside the event, with correction and dispute paths.',
    ],
    requiredControls: [
      {
        risk: 'A claim score can be mistaken for a final truth judgement.',
        control: 'Maintain methodology, evidence, correction, dispute, and reviewer-conflict policies outside the proof.',
      },
    ],
  }),
})

export const ARTICLE_RESEARCH_REVIEW_PROFILE = profile({
  id: 'article-research-review',
  title: 'Article, research, and long-form review',
  group: 'Content',
  status: 'supported',
  kind: NIP85_KINDS.ADDRESSABLE,
  subjectTag: 'a',
  subjectFormats: ['address'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric, commentMetric, reactionMetric],
  failurePolicy: commonFailurePolicy,
  ...safety({
    proofClaims: [
      'The accepted reviewers anonymously scored the exact addressable article, research note, or long-form record.',
    ],
    proofLimitations: [
      'It does not prove the research is correct, reproducible, or free of conflicts.',
    ],
    recommendedActions: [
      'Show review confidence, request further review, or gate publication features according to the editorial policy.',
    ],
    requiredControls: [
      {
        risk: 'A review score can hide methodology or conflicts.',
        control: 'Keep separate methods, evidence, conflict-of-interest, correction, reproducibility, and reviewer-selection policies.',
      },
    ],
  }),
})

export const RELAY_SERVICE_REPUTATION_PROFILE = profile({
  id: 'relay-service-reputation',
  title: 'Relay and service reputation',
  group: 'Infrastructure',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  subjectTagValue: '10002',
  subjectFormats: ['relay', 'service'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric, reactionMetric],
  failurePolicy: commonFailurePolicy,
  ...safety({
    proofClaims: [
      'The accepted service-review circle anonymously scored the same relay or service endpoint.',
    ],
    proofLimitations: [
      'It does not prove live uptime, honest operation, censorship resistance, or absence of malware.',
    ],
    recommendedActions: [
      'Use the signal for relay or service preference, warnings, or routing hints alongside live telemetry.',
    ],
    requiredControls: [
      {
        risk: 'Service behaviour changes faster than reputation.',
        control: 'Pair the score with uptime probes, latency checks, incident reports, expiry, and downgrade assertions.',
      },
      {
        risk: 'Different service classes on one domain can be confused.',
        control: 'Use separate canonical subjects and namespaces for relays, upload services, moderation APIs, bots, and other services.',
      },
    ],
  }),
})

export const NIP05_DOMAIN_SERVICE_PROVIDER_TRUST_PROFILE = profile({
  id: 'nip05-domain-service-provider-trust',
  title: 'NIP-05, domain, and service-provider trust',
  group: 'Infrastructure',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  subjectTagValue: '0',
  subjectFormats: ['nip05', 'domain', 'lnurlp', 'nip96', 'service'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: commonFailurePolicy,
  ...safety({
    proofClaims: [
      'The accepted provider-review circle anonymously scored the same NIP-05, domain, LNURLp, NIP-96, or service-provider subject.',
    ],
    proofLimitations: [
      'It does not prove DNS, HTTPS, NIP-05, LNURLp, or NIP-96 verification succeeded.',
    ],
    recommendedActions: [
      'Show provider trust context or warnings only after the underlying protocol verification still passes.',
    ],
    requiredControls: [
      {
        risk: 'Provider reputation can be confused with protocol verification.',
        control: 'Continue to verify DNS, HTTPS, NIP-05, LNURLp, NIP-96, and service metadata directly.',
      },
      {
        risk: 'Domains and service endpoints can be taken over or delegated.',
        control: 'Use expiry, ownership-change monitoring, incident response, and separate subjects for delegated services.',
      },
    ],
  }),
})

export const VERIFIER_ISSUER_LEGITIMACY_PROFILE = profile({
  id: 'verifier-issuer-legitimacy',
  title: 'Verifier and issuer legitimacy',
  group: 'Infrastructure',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  subjectTagValue: '0',
  subjectFormats: ['verifier', 'service'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric, reactionMetric],
  failurePolicy: [
    ...commonFailurePolicy,
    'Do not treat verifier legitimacy as proof that every attestation from that verifier is true.',
  ],
  ...safety({
    proofClaims: [
      'The accepted reviewer circle anonymously scored the same verifier, issuer, witness service, or method-scoped verifier subject.',
    ],
    proofLimitations: [
      'It does not prove a verifier performed a specific ceremony correctly or that an issued credential is true.',
    ],
    recommendedActions: [
      'Use the signal to decide whether a community should accept, warn about, rate-limit, or manually review attestations from that verifier under the credential-class policy.',
    ],
    requiredControls: [
      {
        risk: 'Verifier reputation can become a single unchecked trust root.',
        control: 'Scope trust by credential class, verification method, issuer key, expiry, revocation source, appeal path, and incident response.',
      },
      {
        risk: 'A trusted verifier can still issue a bad or stale attestation.',
        control: 'Verify the concrete attestation artefact, holder binding, presentation challenge, expiry, revocation, and evidence trail before accepting it.',
      },
    ],
  }),
})

export const LIST_LABELER_MODERATION_LIST_REPUTATION_PROFILE = profile({
  id: 'list-labeler-moderation-list-reputation',
  title: 'Community list, labeler, and moderation-list reputation',
  group: 'Infrastructure',
  status: 'supported',
  kind: NIP85_KINDS.ADDRESSABLE,
  subjectTag: 'a',
  subjectFormats: ['address'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric, reactionMetric],
  failurePolicy: commonFailurePolicy,
  ...safety({
    proofClaims: [
      'The accepted reviewers anonymously scored the exact addressable list, labeler, or moderation-list event.',
    ],
    proofLimitations: [
      'It does not prove the list is fair, complete, or suitable for every community.',
    ],
    recommendedActions: [
      'Use the signal to choose, warn about, or review lists while preserving local moderation policy.',
    ],
    requiredControls: [
      {
        risk: 'List reputation can become outsourced moderation without accountability.',
        control: 'Publish reviewer criteria, appeal paths, list-change review, community override rules, and conflict policies.',
      },
    ],
  }),
})

export const RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE = profile({
  id: 'release-package-maintainer-reputation',
  title: 'Release, package, and maintainer reputation',
  group: 'Infrastructure',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  subjectTagValue: '0',
  subjectFormats: ['package', 'package-digest', 'git', 'maintainer'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: [
    ...commonFailurePolicy,
    'Do not treat the score as a package scan, SBOM, provenance, or reproducible-build proof.',
  ],
  ...safety({
    proofClaims: [
      'The accepted security-review circle anonymously scored the exact package, release, repository, or maintainer subject.',
    ],
    proofLimitations: [
      'It does not prove the package is safe, scanned, reproducibly built, or backed by valid provenance.',
    ],
    recommendedActions: [
      'Surface reviewed-release confidence, queue manual review, or block high-risk automation until external artefact checks pass.',
    ],
    requiredControls: [
      {
        risk: 'A reputation score can be mistaken for a software supply-chain proof.',
        control: 'Combine it with signatures, provenance, SBOMs, reproducible builds, vulnerability scans, CI, malware checks, and human audit.',
      },
      {
        risk: 'Package, release, repository, and maintainer risk are different.',
        control: 'Use separate canonical subjects for packages, versions, artefact digests, repositories, commits, and maintainer identities.',
      },
    ],
  }),
})

export const VENDOR_MARKETPLACE_SIGNALS_PROFILE = profile({
  id: 'vendor-marketplace-signals',
  title: 'Vendor and marketplace signals',
  group: 'Markets',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  subjectTagValue: '0',
  subjectFormats: ['vendor'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric, reactionMetric],
  failurePolicy: commonFailurePolicy,
  ...safety({
    proofClaims: [
      'The accepted marketplace or buyer-review circle anonymously scored the same vendor identifier.',
    ],
    proofLimitations: [
      'It does not prove fulfilment, legality, solvency, product quality, or absence of fraud.',
    ],
    recommendedActions: [
      'Use the score for warnings, review queues, escrow friction, or search ranking under the marketplace policy.',
    ],
    requiredControls: [
      {
        risk: 'Vendor scores can be gamed or misapplied across contexts.',
        control: 'Use purchase evidence, dispute handling, escrow rules, category-specific policy, and review-fraud monitoring.',
      },
    ],
  }),
})

export const FEDERATED_MODERATION_PROFILE = profile({
  id: 'federated-moderation',
  title: 'Federated moderation',
  group: 'Governance',
  status: 'supported',
  kind: NIP85_KINDS.USER,
  subjectTag: 'p',
  subjectFormats: ['pubkey'],
  proofVersion: 'v2',
  minDistinctSigners: 4,
  maxAgeSeconds: 300,
  metrics: [rankMetric, reportMetric],
  federation: {
    minCircles: 2,
    requireScope: true,
  },
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject federations that mix subjects, scopes, or unscoped events.',
  ],
  ...safety({
    proofClaims: [
      'Accepted scoped circles contributed enough distinct anonymous reviewers across the federation.',
    ],
    proofLimitations: [
      'It does not prove a moderation action is fair, lawful, or appropriate without human review.',
    ],
    recommendedActions: [
      'Queue human moderation review, add friction, or display federation context rather than auto-banning from the proof alone.',
    ],
    requiredControls: [
      {
        risk: 'Cross-circle overlap can inflate or deanonymise moderation evidence if scoped incorrectly.',
        control: 'Require shared federation scope, verify distinct signers across circles, and document when overlap disclosure is acceptable.',
      },
      {
        risk: 'Federated signals can bypass local governance.',
        control: 'Keep local appeal, evidence, reviewer-conflict, escalation, and community override processes.',
      },
    ],
  }),
})

export const GRANT_FUNDING_PROPOSAL_REVIEW_PROFILE = profile({
  id: 'grant-funding-proposal-review',
  title: 'Grant, funding, and proposal review',
  group: 'Governance',
  status: 'supported',
  kind: NIP85_KINDS.ADDRESSABLE,
  subjectTag: 'a',
  subjectFormats: ['address'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: commonFailurePolicy,
  ...safety({
    proofClaims: [
      'The accepted reviewers anonymously scored the exact proposal or grant address.',
    ],
    proofLimitations: [
      'It does not prove the applicant can deliver, that funding is lawful, or that conflicts are absent.',
    ],
    recommendedActions: [
      'Use the score for triage, shortlisting, additional review, or disclosure prompts under the funding policy.',
    ],
    requiredControls: [
      {
        risk: 'Funding scores can hide conflicts or replace due diligence.',
        control: 'Maintain eligibility checks, conflict disclosures, budget review, milestone policy, appeals, and public accountability.',
      },
    ],
  }),
})

export const ANONYMOUS_CREDENTIAL_ATTESTATION_COSIGNING_PROFILE = profile({
  id: 'anonymous-credential-attestation-cosigning',
  title: 'Anonymous credential or attestation co-signing',
  group: 'Future profiles',
  status: 'profile-needed',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat this as today\'s proof building block until the credential endorsement profile is final.',
  ],
  ...safety({
    proofClaims: [
      'The accepted circle can provide an anonymous threshold signal about a credential or attestation event.',
    ],
    proofLimitations: [
      'It is not yet a complete credential issuance, disclosure, revocation, or holder-binding protocol.',
    ],
    recommendedActions: [
      'Use this only as a building block until the credential endorsement profile, holder flow, and revocation model are defined.',
    ],
    requiredControls: [
      {
        risk: 'A threshold signal can be mistaken for a complete anonymous credential.',
        control: 'Define issuer trust, holder binding, selective disclosure, expiry, revocation, replay protection, and verifier challenge flow.',
      },
    ],
  }),
})

export const RELAY_COMMUNITY_ADMISSION_PROFILE = profile({
  id: 'relay-community-admission',
  title: 'Relay or community admission',
  group: 'Future profiles',
  status: 'profile-needed',
  kind: NIP85_KINDS.USER,
  subjectTag: 'p',
  subjectFormats: ['pubkey'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat this as an admission signal, not as the complete access-control protocol.',
  ],
  ...safety({
    proofClaims: [
      'The accepted admission circle anonymously vouched for the target pubkey.',
    ],
    proofLimitations: [
      'It is not a complete authentication, authorisation, rate-limit, payment, or abuse-response protocol.',
    ],
    recommendedActions: [
      'Use the signal as one admission input alongside account creation, rate limits, monitoring, and appeal handling.',
    ],
    requiredControls: [
      {
        risk: 'Admission can become permanent unchecked access.',
        control: 'Pair the score with explicit admission policy, staged permissions, rate limits, revocation, expiry, and abuse response.',
      },
    ],
  }),
})

export const ANONYMOUS_GROUP_DECISIONS_PROFILE = profile({
  id: 'anonymous-group-decisions',
  title: 'Anonymous group decisions, voting, and petitions',
  group: 'Future profiles',
  status: 'profile-needed',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A tally is the sum of the ballots, and nothing else: published as a
  // median or a max the same ballots would read as a different result.
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Approval tally for the motion: each ballot contributes 1 (aye) or 0, sum-aggregated into the count of aye ballots. Bounded to 0-100 by rank validation, so suited to small electorates; petitions count distinct signatories instead.',
      direction: 'count',
      // A key image stops a second ballot, not a ballot worth more than one.
      // Required, so the signer count is the number of ballots cast.
      contribution: { min: 0, max: 1, integer: true, required: true },
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat this as an anonymous tally building block, not a coercion-resistant or receipt-free election.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted decision circle cast ballots about the same motion, and the published tally matches the signed ballots.',
      'Each ballot is a 0 or a 1, and the published tally is their sum.',
    ],
    proofLimitations: [
      'It is not receipt-free or coercion-resistant: a voter can demonstrate how they voted.',
      'Ballot values are public, only unlinked from identity, so a small or lopsided circle can leak the distribution.',
    ],
    recommendedActions: [
      'Use the tally as an anonymous decision or petition signal where coercion is out of scope, and keep eligibility, quorum, and dispute handling outside the proof.',
    ],
    requiredControls: [
      {
        risk: 'A coordinator-free tally can be mistaken for a coercion-resistant secret ballot.',
        control: 'For coercion-sensitive votes, add a receipt-free companion layer or a coordinator-based scheme; do not use this profile alone for binding secret ballots.',
      },
      {
        risk: 'Weighted or cumulative multi-vote rules are not supported.',
        control: 'Keep one ballot per member; defer cumulative or bounded multi-vote rules to a k-linkable ring-signature construction.',
      },
      {
        risk: 'A member signing a ballot worth more than one, or a tally republished under another aggregate function.',
        control: 'Verify through this profile, which bounds each ballot to 0 or 1 and requires the sum aggregate. A custom policy or a bare verifyProof call must set contributionBounds and requireAggregate itself.',
      },
      {
        risk: 'The event grows with electorate size times turnout, and relays cap event size.',
        control: 'Each ballot carries one response per ring member. Size the electorate to the event limit of the relays in use.',
      },
    ],
  }),
})

/**
 * Mint users or auditors score a Cashu mint by its URL. The circle should
 * review many mints, not one: the ring is public, and a circle of one mint's
 * users would publish who they are.
 */
export const ECASH_MINT_RELIABILITY_PROFILE = profile({
  id: 'ecash-mint-reliability',
  title: 'Ecash mint reliability',
  group: 'Markets',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // NIP-87's kind for a Cashu mint announcement, which a NIP-87 recommendation
  // of a Cashu mint also carries in its k tag. Here it is a nostr-veil profile
  // namespace, not a NIP-73 type.
  subjectTagValue: '38172',
  subjectFormats: ['service'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: [
    ...commonFailurePolicy,
    'Do not treat a mint score as a solvency check or as a promise that the mint will honour the next redemption.',
  ],
  ...safety({
    proofClaims: [
      'The accepted circle of mint users or auditors anonymously scored the same canonical mint subject.',
    ],
    proofLimitations: [
      'It does not show the mint is solvent, holds the bitcoin behind its ecash, or will honour the next redemption.',
      'It does not show the circle\'s members hold funds at the mint: who counts as a user is the curator\'s admission rule.',
    ],
    recommendedActions: [
      'Use the score to rank or warn about mints in a wallet, keep the balance held at any one mint small, and check the mint answers before sending it funds.',
    ],
    requiredControls: [
      {
        risk: 'A mint can stop paying out faster than its scores change.',
        control: 'Check the mint live before each deposit, cap the balance held at any one mint, expire scores quickly, and publish a downgrade when redemptions fail.',
      },
      {
        risk: 'The profile accepts a service subject of any class, and a mint can move to a new URL or be imitated at a look-alike one.',
        control: 'Canonicalise the mint URL with canonicalServiceSubject, pin it as the expected subject, and review the mint again when its URL or the pubkey it reports at /v1/info changes.',
      },
      {
        risk: 'The ring is public, so a circle of one mint\'s users publishes who they are.',
        control: 'Curate a circle that scores many mints, so membership does not show which mint a member uses.',
      },
    ],
  }),
})

/**
 * Customers or node operators score a Lightning service provider or a hosted
 * wallet back end by its host or URL. A NIP-47 connection names a wallet
 * service key that should be unique per connection, so that key is not the
 * provider.
 */
export const LIGHTNING_SERVICE_PROVIDERS_WALLET_BACKENDS_PROFILE = profile({
  id: 'lightning-service-providers-wallet-backends',
  title: 'Lightning service providers and wallet back ends',
  group: 'Markets',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // The kind a NIP-47 wallet service publishes to describe itself. It names
  // the wallet half of this profile, and LSP subjects share it. Here it is a
  // nostr-veil profile namespace, not a NIP-73 type.
  subjectTagValue: '13194',
  subjectFormats: ['service'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: [
    ...commonFailurePolicy,
    'Do not treat a provider score as a promise that the next payment will succeed or that funds the provider holds are safe.',
  ],
  ...safety({
    proofClaims: [
      'The accepted circle of customers or node operators anonymously scored the same canonical Lightning provider subject.',
    ],
    proofLimitations: [
      'It does not show the provider will route the next payment, open a channel it was paid for, or return funds it holds.',
      'It does not identify the provider behind a wallet connection: a NIP-47 connection names a wallet service key, which should be unique per connection, and no provider.',
    ],
    recommendedActions: [
      'Use the score to rank or warn about providers where a user chooses a wallet back end or an LSP, and keep balance caps and live payment checks in the wallet.',
    ],
    requiredControls: [
      {
        risk: 'Provider behaviour, liquidity, and fees change faster than scores.',
        control: 'Pair the score with live payment probes, balance caps, fee checks at the time of payment, expiry, and downgrade assertions after failures.',
      },
      {
        risk: 'The profile accepts a service subject of any class, and one domain can run several Lightning services.',
        control: 'Use one canonical service subject per service class, such as an LSP and a hosted wallet on the same domain, and pin the exact subject as the expected subject.',
      },
      {
        risk: 'The ring is public, so a circle of one provider\'s customers publishes who they are.',
        control: 'Curate a circle that scores many providers, so membership does not show which provider a member uses.',
      },
    ],
  }),
})

/**
 * Paying customers score a NIP-90 data vending machine, or a paid API that
 * has a Nostr service key, by that key. An API known only by its URL is a
 * service subject for the relay and service profile instead.
 */
export const DVM_PAID_API_REPUTATION_PROFILE = profile({
  id: 'dvm-paid-api-reputation',
  title: 'DVMs and paid APIs',
  group: 'Markets',
  status: 'supported',
  kind: NIP85_KINDS.USER,
  subjectTag: 'p',
  subjectFormats: ['pubkey'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: [
    ...commonFailurePolicy,
    'Accept customer scores only from circles curated as customers of this service class: other kind 30382 assertions about the same key have the same shape.',
  ],
  ...safety({
    proofClaims: [
      'The accepted circle of paying customers anonymously scored the same service pubkey.',
    ],
    proofLimitations: [
      'It does not show the service will deliver the next job, return a correct result, or charge what it quotes.',
      'It does not say which question the circle answered: a customer score, an agent vouch, and a user reputation score about the same key are events of the same shape, so the accepted circle gives the score its meaning.',
      'It does not hide that a customer used the service: NIP-90 job requests are signed by the customer, and job results tag the customer\'s key.',
    ],
    recommendedActions: [
      'Use the score to choose which provider gets a job or a request, to warn before paying, or to cap spend per provider, and pay after delivery where the service allows it.',
    ],
    requiredControls: [
      {
        risk: 'Events about the same key from other circles, such as agent vouches or abuse reports, are presented as customer scores.',
        control: 'Accept only circles curated as customers of this service class, and publish customer scores under a publisher key of their own: one publisher\'s kind 30382 events about the same key replace one another on relays.',
      },
      {
        risk: 'The ring is public, so a circle of one provider\'s customers publishes who they are.',
        control: 'Curate customers of a service class who score several providers, so membership does not show who buys from whom.',
      },
      {
        risk: 'One key can serve several job kinds or endpoints of different quality.',
        control: 'State which job kinds or endpoints the circle scored, and ask operators to run separate keys where quality differs.',
      },
      {
        risk: 'The subject appears in its own ring.',
        control: 'Discount one signature per scope before comparing against the threshold.',
      },
    ],
  }),
})

/**
 * Security reviewers score a client app by the NIP-89 handler record it
 * publishes. The record is addressable, so its author can change it after the
 * review without changing the address.
 */
export const CLIENT_APP_NIP89_HANDLER_REVIEW_PROFILE = profile({
  id: 'client-app-nip89-handler-review',
  title: 'Client apps and NIP-89 handlers',
  group: 'Infrastructure',
  status: 'supported',
  kind: NIP85_KINDS.ADDRESSABLE,
  subjectTag: 'a',
  subjectFormats: ['address'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat the score as a review of the handler record revision the circle saw, not of later revisions.',
  ],
  ...safety({
    proofClaims: [
      'The accepted security-review circle anonymously scored the same NIP-89 handler address.',
    ],
    proofLimitations: [
      'It does not show the app handles keys well, respects privacy, or is free of malware.',
      'It does not pin a revision: the handler record is addressable, so its author can change the URLs it points to without changing the address.',
    ],
    recommendedActions: [
      'Use the score to order or warn about handlers when a client offers apps for an event kind, and queue a re-review when the handler record changes.',
    ],
    requiredControls: [
      {
        risk: 'The author changes the handler record after the review.',
        control: 'Record the event id of the revision the circle reviewed, fetch the current record before acting, and treat a changed record as unreviewed until the circle reviews it again.',
      },
      {
        risk: 'The address format accepts any addressable kind, and an app author can sit in the circle that reviews their app.',
        control: 'Pin the exact 31990 address as the expected subject, and keep app authors out of the circle that reviews their app.',
      },
    ],
  }),
})

/**
 * Security reviewers score a tool an agent can be given: an MCP server, an
 * agent tool package, or a skill, by version, digest, commit, or endpoint.
 */
export const MCP_AGENT_TOOL_SKILL_REVIEW_PROFILE = profile({
  id: 'mcp-agent-tool-skill-review',
  title: 'MCP servers, agent tools, and skills',
  group: 'Agents',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // A nostr-veil profile namespace with no meaning outside this profile. It
  // keeps tool reviews apart from release reviews of the same package, which
  // use 0: proof v2 binds k, so neither verifies as the other.
  subjectTagValue: '40000',
  subjectFormats: ['package', 'package-digest', 'git', 'service'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: [
    ...commonFailurePolicy,
    'Do not treat the score as a package scan, a sandbox, or permission to run the tool without limits.',
  ],
  ...safety({
    proofClaims: [
      'The accepted security-review circle anonymously scored the exact tool package, artefact, repository revision, or server endpoint.',
    ],
    proofLimitations: [
      'It does not show the tool is safe to give an agent, does only what its descriptions say, or is free of malware.',
      'It does not cover another version, or what a remote server serves after the review: a server can change its tool list at any time.',
    ],
    recommendedActions: [
      'Use the score to decide whether to install or enable a tool or to ask a human first, and keep sandboxing, least-privilege credentials, and approval for high-risk tool calls.',
    ],
    requiredControls: [
      {
        risk: 'A tool score can be mistaken for a software supply-chain proof.',
        control: 'Combine it with signatures, provenance, SBOMs, vulnerability and malware checks, and a human audit of what the tool reads, writes, and sends.',
      },
      {
        risk: 'A tool changes its descriptions or behaviour after the review.',
        control: 'Score exact versions, digests, or commits. For a remote server, compare the tool list the agent is shown with the reviewed one, and treat a changed list as unreviewed.',
      },
      {
        risk: 'One publisher\'s tool review and release review of the same package replace one another on relays, because k is not part of an event\'s address.',
        control: 'Publish tool reviews under a publisher key of their own.',
      },
    ],
  }),
})

export const REPRODUCIBLE_BUILD_CONFIRMATIONS_PROFILE = profile({
  id: 'reproducible-build-confirmations',
  title: 'Reproducible-build confirmations',
  group: 'Supply chain',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // A nostr-veil profile namespace with no meaning outside this profile, from
  // its block of 40000 upwards. It keeps rebuild confirmations apart from
  // release reviews of the same digest, which use 0: proof v2 binds k, so
  // neither verifies as the other.
  subjectTagValue: '40001',
  subjectFormats: ['package-digest'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of matching rebuilds: published as a median or a max, the same
  // confirmations would read as 1.
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Count of matching rebuilds: a rebuilder contributes 1 only after building the declared source and getting exactly this digest, and the sum is the number of rebuilders who reproduced it. A rebuilder whose digest differs does not sign. Bounded to 0-100 by rank validation, so suited to small rebuilder circles.',
      direction: 'count',
      contribution: yesOnly,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Do not read a count of matching rebuilds as evidence that no rebuild failed: a rebuilder whose digest differs does not sign this profile.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted rebuilder circle each confirmed the same artefact digest, and the published count matches their confirmations.',
      'Each confirmation is exactly 1, so the published count equals the number of distinct confirming rebuilders.',
    ],
    proofLimitations: [
      'It does not show that the rebuilders built from the declared source, or that their build environments are independent of each other.',
      'It does not show that no rebuild failed: a rebuilder whose digest differs does not contribute, and a publisher can leave a confirmation out.',
      'It does not show the source is free of malicious code: a reproducible build of a backdoored source reproduces the backdoor.',
    ],
    recommendedActions: [
      'Require the confirmation count, with the release signature and provenance checks, before installing or deploying the exact artefact, and hold the release when a rebuilder reports a mismatch.',
    ],
    requiredControls: [
      {
        risk: 'A confirmation count can be read as a code review, and a mismatch does not show in a count of matches.',
        control: 'Keep audit, provenance, and vulnerability review as separate gates, and give rebuilders a route to report a mismatching digest that does not depend on this profile.',
      },
      {
        risk: 'Rebuilders who share a toolchain, a build service, or an operator are not independent.',
        control: 'Admit rebuilders whose build environments are independent, publish the source revision and build instructions they must use, and pin the digest algorithm in the deployment policy.',
      },
    ],
  }),
})

export const VULNERABILITY_CONFIRMATION_BEFORE_DISCLOSURE_PROFILE = profile({
  id: 'vulnerability-confirmation-before-disclosure',
  title: 'Vulnerability confirmation before disclosure',
  group: 'Supply chain',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'Reproduction score for the advisory event, in coarse steps because every contributed value is public: 100 reproduced as described, 50 reproduced with different preconditions or impact, 0 could not reproduce.',
      direction: 'higher-is-better',
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the id of the advisory event the verifier holds.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted researcher panel scored their reproduction of the same advisory event, which the assertion names only by its event id.',
    ],
    proofLimitations: [
      'It does not show the vulnerability is real, exploitable, or correctly rated: it carries the panel\'s reproduction scores, not the reproduction.',
      'Wherever the assertion is published, it does not hide that the panel scored a report, or when the assertion was published, and its ring names the panel.',
      'It does not hide who took part when every member of the panel scores, or from a coordinator that knows who sent each score.',
      'It does not protect a researcher whose key is seized or handed over: whoever holds the key can find its contribution from the key image.',
    ],
    recommendedActions: [
      'Before disclosure, hand the signed assertion to the vendor or coordinator privately and use it to prioritise the report; publish it with the advisory event at disclosure.',
    ],
    requiredControls: [
      {
        risk: 'A published assertion can reveal the affected product before a fix exists.',
        control: 'Use as the subject the id of an advisory event that carries a random value and stays private until disclosure, put no product, package, repository, version, digest, or advisory identifier in any tag or in content, and keep the assertion off public relays until disclosure.',
      },
      {
        risk: 'A panel formed for one vendor or product names that product through its ring.',
        control: 'Use a standing panel whose roster says nothing about the product under review, with per-circle keys so the roster does not show members\' main identities.',
      },
      {
        risk: 'A researcher can be pressed to hand over a key, and each contributed value is public.',
        control: 'Use per-circle keys, destroyed once every report they signed is disclosed, score in coarse steps only, and collect scores over a private channel that does not show the sender.',
      },
    ],
  }),
})

export const RELEASE_MERGE_SIGNOFF_QUORUMS_PROFILE = profile({
  id: 'release-merge-signoff-quorums',
  title: 'Release and merge sign-off quorums',
  group: 'Supply chain',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // A nostr-veil profile namespace with no meaning outside this profile, from
  // its block of 40000 upwards. It keeps sign-offs apart from release reviews
  // of the same commit, which use 0: proof v2 binds k, so neither verifies as
  // the other.
  subjectTagValue: '40002',
  subjectFormats: ['git'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of sign-offs: published as a median or a max, the same sign-offs
  // would read as 1.
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Count of sign-offs on the exact commit: a maintainer who approves contributes 1, and the sum is the number of distinct maintainers who signed off. A maintainer who does not approve does not sign. Bounded to 0-100 by rank validation, so suited to small maintainer circles.',
      direction: 'count',
      contribution: yesOnly,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject a sign-off whose subject names a branch, a tag, a short commit id, or no revision: the subject format accepts any ref, so pin the full commit id as the expected subject.',
  ],
  ...safety({
    proofClaims: [
      'A quorum of distinct members of the accepted maintainer circle signed off on the same repository commit, and the published count matches their sign-offs.',
      'Each sign-off is exactly 1, so the published count equals the number of distinct maintainers who signed off.',
    ],
    proofLimitations: [
      'It does not show that the maintainers reviewed the change, ran the tests, or checked the release artefacts.',
      'It does not name the maintainers who signed off, so it is not a named approval record.',
      'It does not hide who signed off when the count reaches the size of the ring, or from a collector that knows who sent each sign-off.',
      'It does not show that no maintainer objected: a maintainer who disagrees does not sign this profile.',
    ],
    recommendedActions: [
      'Gate the merge or release on the sign-off count for the exact commit, and keep branch protection, required CI, release signatures, and provenance checks in place.',
    ],
    requiredControls: [
      {
        risk: 'A sign-off on a branch or tag name can be moved to another commit.',
        control: 'Sign off on a full commit id, and check at merge or release time that the commit is the one in the subject.',
      },
      {
        risk: 'An anonymous sign-off can stand in for review, or remove an audit trail that governance needs.',
        control: 'Publish the review checklist a maintainer completes before signing, keep CI, release signatures, provenance, and SBOM checks as separate gates, and keep a named approval record where governance requires one.',
      },
      {
        risk: 'An objection has no place in the count.',
        control: 'Give maintainers a separate route to block a merge or release, such as the project\'s security contact.',
      },
    ],
  }),
})

export const MODEL_DATASET_FIRMWARE_REVIEW_PROFILE = profile({
  id: 'model-dataset-firmware-review',
  title: 'Model weights, data sets, and firmware images',
  group: 'Supply chain',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'Review score for the exact file a NIP-94 file metadata event (kind 1063) names by the SHA-256 in its x tag, under the checklist the circle publishes for that class of file.',
      direction: 'higher-is-better',
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject the file when its SHA-256 differs from the x tag of the reviewed file metadata event, or when that event\'s id differs from the subject.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted review circle scored the same file metadata event, whose id commits to the file\'s SHA-256.',
    ],
    proofLimitations: [
      'It does not show the file is safe to load or flash, free of a backdoor or of code that runs on load, lawfully licensed, or fit for a use.',
      'It does not cover any other file: a fine-tune, a quantisation, a format conversion, a new snapshot, or a patched image has another digest.',
      'It does not check the file: the verifier must hash the file and compare it with the x tag of the reviewed event.',
    ],
    recommendedActions: [
      'Before loading weights, using a data set, or flashing an image, match the file to the reviewed event, and keep vendor signature checks, sandboxed loading, and staged rollout in place.',
    ],
    requiredControls: [
      {
        risk: 'A review score can be applied to a file nobody reviewed.',
        control: 'Fetch the kind 1063 event, check that its id is the subject and that the expected publisher signed it, and compare the SHA-256 of the file with its x tag before acting.',
      },
      {
        risk: 'Code that runs when a model loads, poisoned or personal data, and firmware backdoors do not show in a score.',
        control: 'Publish what reviewers must check for each class of file, such as model formats that run code on load, the licence and personal data in a data set, or a firmware audit against vendor source and signature, and load, train, or flash in a sandbox or a staged rollout.',
      },
    ],
  }),
})

export const MAINTAINER_KEY_CONCERNS_PROFILE = profile({
  id: 'maintainer-key-concerns',
  title: 'Concerns about a maintainer or a key',
  group: 'Supply chain',
  status: 'supported',
  kind: NIP85_KINDS.USER,
  subjectTag: 'p',
  subjectFormats: ['pubkey'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of concerns: published as a median or a max, the same concerns
  // would read as 1.
  aggregate: 'sum',
  metrics: [
    {
      name: 'reports_cnt_recd',
      meaning: 'Count of concerns raised about the key: a member who has a concern contributes 1, and the sum is the number of distinct members who raised one. The collector holds the concerns and publishes only once the count reaches the threshold.',
      direction: 'count',
      contribution: yesOnly,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat a concern count as a reason for review under the project or registry incident process, not as a finding that the key is compromised or its holder acted in bad faith.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted maintainer circle each raised a concern about the same key, and the published count matches the concerns they signed.',
      'Each concern is exactly 1, so the published count equals the number of distinct members who raised one.',
    ],
    proofLimitations: [
      'It does not show the key is compromised, that its holder did anything wrong, or what the concern is.',
      'It does not show the concerns are independent: members can coordinate, and the collector sees each concern before the count is published.',
      'It does not let a member withdraw a concern.',
      'It does not hide who raised a concern when the count reaches the size of the ring, less the key\'s holder where the key is a member\'s, or from a collector that knows who sent each concern.',
    ],
    recommendedActions: [
      'Pause automatic trust in releases signed by the key and open a review under the project or registry incident process, with a route for the key holder to respond.',
    ],
    requiredControls: [
      {
        risk: 'A concern count names a person\'s key and can read as an accusation.',
        control: 'Keep the assertion inside a governed incident process with evidence, a response from the key holder, and appeal, and publish it on public relays only if that process decides to.',
      },
      {
        risk: 'The flagged key may belong to a circle member, who could sign about their own key.',
        control: 'Verify through the profile, which sets one signature aside when the subject is in the ring, so a concern about a member needs one more signer than the threshold.',
      },
      {
        risk: 'A concern count is not a key revocation.',
        control: 'Combine the count with signature, key rotation, and revocation records, and audit the releases the key signed while the concern was open.',
      },
    ],
  }),
})

export const USE_CASE_PROFILES = [
  USER_REPUTATION_ABUSE_REPORTING_PROFILE,
  PRIVACY_PRESERVING_ONBOARDING_PROFILE,
  AI_AGENT_TRUST_PROFILE,
  SOURCE_CORROBORATION_PROFILE,
  EVENT_CLAIM_VERIFICATION_PROFILE,
  ARTICLE_RESEARCH_REVIEW_PROFILE,
  RELAY_SERVICE_REPUTATION_PROFILE,
  NIP05_DOMAIN_SERVICE_PROVIDER_TRUST_PROFILE,
  LIST_LABELER_MODERATION_LIST_REPUTATION_PROFILE,
  RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE,
  VERIFIER_ISSUER_LEGITIMACY_PROFILE,
  VENDOR_MARKETPLACE_SIGNALS_PROFILE,
  FEDERATED_MODERATION_PROFILE,
  GRANT_FUNDING_PROPOSAL_REVIEW_PROFILE,
  ANONYMOUS_CREDENTIAL_ATTESTATION_COSIGNING_PROFILE,
  RELAY_COMMUNITY_ADMISSION_PROFILE,
  ANONYMOUS_GROUP_DECISIONS_PROFILE,
  ECASH_MINT_RELIABILITY_PROFILE,
  LIGHTNING_SERVICE_PROVIDERS_WALLET_BACKENDS_PROFILE,
  DVM_PAID_API_REPUTATION_PROFILE,
  CLIENT_APP_NIP89_HANDLER_REVIEW_PROFILE,
  MCP_AGENT_TOOL_SKILL_REVIEW_PROFILE,
  REPRODUCIBLE_BUILD_CONFIRMATIONS_PROFILE,
  VULNERABILITY_CONFIRMATION_BEFORE_DISCLOSURE_PROFILE,
  RELEASE_MERGE_SIGNOFF_QUORUMS_PROFILE,
  MODEL_DATASET_FIRMWARE_REVIEW_PROFILE,
  MAINTAINER_KEY_CONCERNS_PROFILE,
] as const satisfies readonly UseCaseProfile[]

export const USE_CASE_PROFILE_BY_ID = Object.freeze(
  Object.fromEntries(USE_CASE_PROFILES.map(profile => [profile.id, profile])),
) as Readonly<Record<string, UseCaseProfile | undefined>>

export function getUseCaseProfile(id: string): UseCaseProfile | undefined {
  return field(USE_CASE_PROFILE_BY_ID, id) as UseCaseProfile | undefined
}
