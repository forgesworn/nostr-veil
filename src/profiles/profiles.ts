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

const sentReportMetric: MetricProfile = {
  name: 'reports_cnt_sent',
  meaning: 'Count of reports the subject sent, included in the signed reviewer signal.',
  direction: 'count',
}

const quoteMetric: MetricProfile = {
  name: 'quote_cnt',
  meaning: 'Count-like quotation signal.',
  direction: 'count',
}

const repostMetric: MetricProfile = {
  name: 'repost_cnt',
  meaning: 'Count-like repost signal.',
  direction: 'count',
}

const zapCountMetric: MetricProfile = {
  name: 'zap_cnt',
  meaning: 'Count-like zap signal.',
  direction: 'count',
}

const zapAmountMetric: MetricProfile = {
  name: 'zap_amount',
  // NIP-85 gives the tag's value as "int, sats" for kinds 30383 and 30384
  meaning: 'Zap amount in sats.',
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
  metrics: [rankMetric, reportMetric, sentReportMetric],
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

export const SHARDED_COUNTS_PROFILE = profile({
  id: 'sharded-counts',
  title: 'Sharded counts',
  group: 'Governance',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 5,
  maxAgeSeconds: 300,
  aggregate: 'sum',
  metrics: [{
    name: 'rank',
    meaning: 'Number of participating keys in this shard. Each contribution is exactly 1. The combined count is the federation’s distinct signer count.',
    direction: 'count',
    contribution: yesOnly,
  }],
  federation: {
    minCircles: 1,
    requireScope: true,
    minSignersPerCircle: 2,
  },
  failurePolicy: [
    ...commonFailurePolicy,
    'Require one signed assertion per appointed shard publisher, for one circle, the expected count subject and its scope.',
  ],
  ...safety({
    proofClaims: [
      'Each shard verifies independently with its full roster. The shared scope lets the verifier count each signing key once across the supplied shards.',
    ],
    proofLimitations: [
      'The count covers the assertions supplied. A publisher can omit a contribution, and repeated key images show signing overlap between shards.',
      'Splitting the transport does not reduce the total signature verification work or hide the roster.',
    ],
    recommendedActions: [
      'Show the verified distinct signer count only after all appointed publishers’ assertions verify. Save their event ids with the result.',
    ],
    requiredControls: [
      {
        risk: 'A missing shard, a replacement under the same event address, or an event larger than a relay will accept.',
        control: 'Use one publisher per shard, pin the roster and complete publisher set, enforce the relay byte limit, and keep the accepted final event ids.',
      },
    ],
  }),
})

export const ROLLING_ROSTERS_PROFILE = profile({
  id: 'rolling-rosters',
  title: 'Rolling rosters',
  group: 'Governance',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 5,
  maxAgeSeconds: 900,
  aggregate: 'sum',
  metrics: [{
    name: 'rank',
    meaning: 'Number of participating keys in one authorised roster snapshot. Each contribution is exactly 1. The round’s count is the federation’s distinct signer count.',
    direction: 'count',
    contribution: yesOnly,
  }],
  federation: {
    minCircles: 2,
    requireScope: true,
    minSignersPerCircle: 2,
  },
  failurePolicy: [
    ...commonFailurePolicy,
    'Require a final assertion from each authorised roster snapshot and its appointed publisher for this round.',
  ],
  ...safety({
    proofClaims: [
      'The accepted roster snapshots contributed to one round. A key retained across snapshots counts once when it signs in both under the round’s shared scope.',
    ],
    proofLimitations: [
      'The result counts participation across authorised snapshots. Present-day eligibility and any removal or revocation depend on the roster operator.',
      'Public rings expose roster changes, and repeated key images expose overlap in signing. Small intersections can identify a signer.',
    ],
    recommendedActions: [
      'Keep both approved snapshots and their final event ids with the round total. Use a new round when an earlier roster can no longer be accepted.',
    ],
    requiredControls: [
      {
        risk: 'An unapproved snapshot, removed key, or replacement assertion changes what the total means.',
        control: 'Approve each roster and publisher for the round, require every named snapshot, and close and reissue the round under a new subject and scope if prior eligibility is withdrawn.',
      },
    ],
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
  metrics: [rankMetric, reactionMetric, commentMetric, quoteMetric, repostMetric, zapCountMetric, zapAmountMetric],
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
  metrics: [rankMetric, commentMetric, reactionMetric, quoteMetric, repostMetric, zapCountMetric, zapAmountMetric],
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
  metrics: [rankMetric, reactionMetric, commentMetric],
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
  metrics: [rankMetric, reactionMetric, commentMetric, quoteMetric, repostMetric, zapCountMetric],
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
  metrics: [rankMetric, reactionMetric, commentMetric],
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

export const COALITION_HEAD_COUNTS_PROFILE = profile({
  id: 'coalition-head-counts',
  title: 'Coalition head-counts',
  group: 'Governance',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 5,
  maxAgeSeconds: 300,
  aggregate: 'sum',
  metrics: [{
    name: 'rank',
    meaning: 'Number of enrolled keys that confirmed participation in this roll call within one organisation. Each contribution is exactly 1. The coalition total is the federation’s distinct signer count.',
    direction: 'count',
    contribution: yesOnly,
  }],
  federation: {
    minCircles: 2,
    requireScope: true,
    minSignersPerCircle: 3,
  },
  failurePolicy: [
    ...commonFailurePolicy,
    'Require a final assertion from each named organisation, signed by its appointed publisher for the expected roll call and scope.',
  ],
  ...safety({
    proofClaims: [
      'Each accepted assertion counts the keys that confirmed participation in one enrolled circle. The common scope lets the federation count a key that signed in several circles once.',
    ],
    proofLimitations: [
      'The head-count measures participating keys. Eligibility and one-key-per-person enrolment depend on the coalition register.',
      'The public rings reveal roster overlap. Repeated key images reveal signing overlap, and the intersection of small rings can reveal a signer.',
    ],
    recommendedActions: [
      'Show the verified federation distinct signer count as turnout for this roll call. Use the coalition’s own process to decide what action the count permits.',
    ],
    requiredControls: [
      {
        risk: 'Missing organisations, mixed snapshots or a publisher reporting for another organisation.',
        control: 'Require the enrolled circles, pin a distinct publisher to each circle, and verify one final assertion per circle against the signed roll call and its scope.',
      },
      {
        risk: 'One participant with several keys can increase turnout, and one key published in intersecting rosters can expose its holder.',
        control: 'Enrol one fresh key per eligible participant, reuse it across that participant’s organisations for this roll call, and agree what overlap may be disclosed before publishing.',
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
  group: 'People',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [rankMetric],
  failurePolicy: [
    ...commonFailurePolicy,
    'Require a current issuer-signed credential of the configured class, a holder-signed request, and a one-time challenge before accepting the presentation.',
  ],
  ...safety({
    proofClaims: [
      'An accepted circle endorsed the exact event id of the credential or attestation while keeping the contributing keys hidden within the ring.',
    ],
    proofLimitations: [
      'The proof covers the endorsement. Credential issuance, the holder key and current credential state are checked by the application.',
    ],
    recommendedActions: [
      'Verify the NIP-VA credential and its endorsement with the holder-signed presentation before relying on the credential class.',
    ],
    requiredControls: [
      {
        risk: 'A threshold signal can be mistaken for a complete anonymous credential.',
        control: 'Pin the issuer, class, circles and publishers. Read the current record from an issuer-authoritative source and consume the holder’s challenge atomically.',
      },
    ],
  }),
})

export const RELAY_COMMUNITY_ADMISSION_PROFILE = profile({
  id: 'relay-community-admission',
  title: 'Relay or community admission',
  group: 'People',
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
    'Apply the operator’s admission policy and verify session authorisation before giving access.',
  ],
  ...safety({
    proofClaims: [
      'The accepted admission circle anonymously vouched for the target pubkey.',
    ],
    proofLimitations: [
      'The public vouch names the target pubkey. The private membership gate uses a separate proof and session key.',
    ],
    recommendedActions: [
      'Verify control of the vouched key for public admission. Use the private membership gate for roster-based anonymous access.',
    ],
    requiredControls: [
      {
        risk: 'Admission can become permanent unchecked access.',
        control: 'Store issued challenges and session grants atomically. Check current revocation, expiry, staged permissions and rate limits on protected actions.',
      },
    ],
  }),
})

export const ANONYMOUS_GROUP_DECISIONS_PROFILE = profile({
  id: 'anonymous-group-decisions',
  title: 'Anonymous advisory voting',
  group: 'Governance',
  status: 'supported',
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
    'For an advisory vote, pin the signed motion and organiser, accept one ballot per key image within the voting window, and require quorum after close.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted decision circle cast ballots about the same motion, and the published tally matches the signed ballots.',
      'Each ballot is a 0 or a 1, and the published tally is their sum.',
    ],
    proofLimitations: [
      'A voter can demonstrate how they voted. Public ballot values and a small or lopsided circle can reveal information about voters.',
      'The proof covers included ballots. Collection timing and inclusion depend on the organiser and ballot store.',
    ],
    recommendedActions: [
      'Use the tally for binary advisory motions where public ballot values and voter receipts are acceptable.',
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

/**
 * A flag can only be raised. Each member who raises one contributes exactly 1,
 * so the published sum is the number of distinct members who raised it, which
 * is also the count of distinct signers. A bound of 0 to 1 would let a member
 * who raised nothing count towards the threshold. A key image stops a second
 * flag, not one worth more than 1, and `required` stops a signer who left the
 * metric out from counting.
 */
const oneFlag: ContributionBound = { min: 1, max: 1, integer: true, required: true }

/** What a flag profile does not show, whatever it flags. */
const flagLimitations = [
  'It does not show the flags are independent or right: members can coordinate, and as few members as the threshold can surface a false flag together.',
  'It does not show that a subject with no flag is sound: a member who has nothing to flag does not sign.',
  'It does not hide who flagged where the number of signers equals the size of the ring, less the subject where the subject is a member, as every other member is then known to have signed, and it hides nothing from a collector that can see who sent each flag.',
  'It does not let a member withdraw a flag, and nobody can open a signature to find who raised one, the circle\'s curator included. Whoever holds a member\'s key can find that member\'s flags from their key images, and a member who raised none can be pressed to show it.',
]

/** The controls every flag profile needs, whatever it flags. */
const flagControls = [
  {
    risk: 'Members coordinate to surface a false flag, or one member flags many subjects.',
    control: 'Set the threshold against the size of the circle, keep members with a stake in a subject out of its circle, check the evidence before acting, and watch how often flags surface: key images do not link one member\'s flags across subjects.',
  },
  {
    risk: 'A number of signers close to the size of the ring narrows down who flagged, and one equal to it, less the subject where the subject is a member, shows that every other member did.',
    control: 'Keep the ring well above the threshold, so that a flag that surfaces leaves many members who may or may not have raised it.',
  },
  {
    risk: 'The collector sees each flag before the count reaches the threshold, and one that can see who sends a flag knows who signed it. Holding flags until the threshold is its promise, not the proof\'s.',
    control: 'Choose a collector the circle trusts, collect over a channel that does not show who sent each flag, keep no record of senders, addresses, or times, and publish nothing until the count reaches the threshold.',
  },
  {
    risk: 'A flag outlives its review, and a member cannot withdraw one.',
    control: 'Publish a route to appeal, name the collector in acceptedPublishers, and set each publication\'s NIP-40 expiration shortly after the next publication is due: the circle does not sign the expiration, so without the pin anyone can strip it and sign the proof again. To withdraw a flag, stop republishing it and send a NIP-09 deletion request from the collector\'s key. The last publication then stops verifying at its expiration, which the profile verifier checks whatever its freshness window, and otherwise only once the window the verifier uses has passed.',
  },
  {
    risk: 'Under the five-minute freshness window a flag goes stale five minutes after it is published.',
    control: 'Have the collector publish a flag again while it stands, or pass a longer maxAgeSeconds where a flag is meant to persist, such as one handed to a committee for review.',
  },
]

/**
 * Members of a community, conference, or project roster report a person by
 * pubkey, and the reports surface only once enough distinct members have made
 * one. Nobody wants to be first. The proof shows how many reported, and hides
 * who only while the ring is well above the count and the collector cannot
 * see who sent each report. The person reported is often on the roster too.
 */
export const MISCONDUCT_REPORTS_THRESHOLD_PROFILE = profile({
  id: 'misconduct-reports-threshold',
  title: 'Misconduct reports that surface at a threshold',
  group: 'Flags and warnings',
  status: 'supported',
  kind: NIP85_KINDS.USER,
  subjectTag: 'p',
  subjectFormats: ['pubkey'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of reports: published as a median or a max, the same reports
  // would read as 1.
  aggregate: 'sum',
  metrics: [
    {
      name: 'reports_cnt_recd',
      meaning: 'Count of misconduct reports about the person: a member who makes a report contributes exactly 1, and the sum is the number of distinct members who made one. The collector holds the reports and publishes only once the count reaches the threshold.',
      direction: 'count',
      contribution: oneFlag,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat a report count as a reason to open a case under the community\'s conduct process, not as a finding that the person did anything.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted circle each made a report about the same pubkey, and the published count matches the reports they signed.',
      'Each report is exactly 1, so the published count equals the number of distinct members who made one.',
    ],
    proofLimitations: [
      'It does not show the person did what was reported, what the reports say, or that they describe the same conduct.',
      ...flagLimitations,
    ],
    recommendedActions: [
      'Open a case with the conduct committee, hear the person reported, and act on what that process finds, not on the count alone.',
    ],
    requiredControls: [
      {
        risk: 'A report count names a person and can read as a public accusation.',
        control: 'Hand the assertion to the conduct committee over a private channel and keep it inside a governed process with evidence, a response from the person, and appeal. Publish it on public relays only if that process decides to.',
      },
      {
        risk: 'The person reported is often on the roster, and could sign about themselves.',
        control: 'Verify through the profile, which sets one signature aside when the subject is in the ring, so a report about a member needs one more reporter than the threshold.',
      },
      {
        risk: 'A proof does not say which profile it was made for, so the circle gives it its meaning.',
        control: 'Give the circle member keys that no other circle uses, such as per-circle keys from nsec-tree, and name the collector in acceptedPublishers.',
      },
      ...flagControls,
    ],
  }),
})

/**
 * Member firms or traders flag a Lightning address they saw used to take money
 * in a scam. It flags a payee: it is not a score for coins, transactions, or
 * on-chain addresses, and it does not follow funds.
 */
export const SCAM_PAYEE_FLAGS_PROFILE = profile({
  id: 'scam-payee-flags',
  title: 'Scam payee flags',
  group: 'Flags and warnings',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // NIP-57's kind for a zap request, the event a Nostr client signs to pay a
  // Lightning address. Here it is a nostr-veil profile namespace, not a NIP-73
  // type. It keeps a flag apart from a provider trust score of the same
  // address, which uses 0: proof v2 binds k, so neither verifies as the other.
  subjectTagValue: '9734',
  subjectFormats: ['lnurlp'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of flags: published as a median or a max, the same flags would
  // read as 1.
  aggregate: 'sum',
  metrics: [
    {
      name: 'reaction_cnt',
      meaning: 'Count of scam flags on the Lightning address: a member who saw it used to take money in a scam contributes exactly 1, and the sum is the number of distinct members who flagged it. It is a count, not a score, so more is worse: rank would read the other way round.',
      direction: 'count',
      contribution: oneFlag,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat a flag count as a reason to warn the payer or hold a payment for review, not as a finding that whoever holds the address is a fraudster.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted circle each flagged the same canonical Lightning address, and the published count matches their flags.',
      'Each flag is exactly 1, so the published count equals the number of distinct members who flagged the address.',
    ],
    proofLimitations: [
      'It does not show the address took money in a scam, who holds it now, or that a payment to it will be lost.',
      ...flagLimitations,
    ],
    recommendedActions: [
      'Warn the payer, or hold the payment for review, before paying a flagged address, and give whoever holds it a route to appeal.',
    ],
    requiredControls: [
      {
        risk: 'A flag names a payee, who may be a person, and can be wrong.',
        control: 'Publish an appeal route for whoever holds the address and for the operator of its domain, decide appeals on evidence, and keep counts off public relays where the deployment cannot run that process.',
      },
      {
        risk: 'One Lightning address can be written with its name in another case, change hands or domains, or be imitated at a look-alike domain.',
        control: 'Canonicalise the address with canonicalLnurlpSubject and write the name in lower case, as the helper keeps it as given; pin it as the expected subject, resolve it over HTTPS (LNURLp) at the time of payment, and review the flag when the ownership of its domain changes.',
      },
      {
        risk: 'A member can flag a competitor or a counterparty in a dispute.',
        control: 'Keep members with a stake in a payee out of the circle, and keep each member\'s evidence of the scam attempt for the review, sent apart from the flag, as evidence can show who flagged.',
      },
      ...flagControls,
    ],
  }),
})

/**
 * Staff report a hazard or a near miss at a place, machine, or procedure on
 * the site's register, for one month. Each report carries a coarse potential
 * severity, and the median is published once enough distinct staff have
 * reported.
 */
export const HAZARD_NEAR_MISS_REPORTS_PROFILE = profile({
  id: 'hazard-near-miss-reports',
  title: 'Hazard and near-miss reports',
  group: 'Flags and warnings',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // NIP-56's kind for a report. Here it is a nostr-veil profile namespace, not
  // a NIP-73 type: NIP-73 has no type for an entry on a site's register, and a
  // geo identifier has no room for the month.
  subjectTagValue: '1984',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'Potential severity of the hazard on the rank scale, where lower is worse, in coarse steps because every value is public: 75 minor injury or damage, 50 an injury needing treatment, 25 a serious injury, 0 a death or a life-changing injury. A report is never above 75, as 100 would mean no hazard. The published rank is the median of the reports.',
      direction: 'higher-is-better',
      // Every signer counted towards the threshold reported a hazard
      contribution: { min: 0, max: 75, integer: true, required: true },
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the register entry and month the verifier asked about.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted staff circle each reported a hazard at the same register entry for the same month, and the published rank is the median of the severities they signed.',
      'Each report carries a rank from 0 to 75, so none reads as no hazard.',
    ],
    proofLimitations: [
      'It does not show the hazard exists, how serious it is, or who or what caused it.',
      'It does not hide an unusual value: each severity is public, so in a small roster a step nobody else chose can point to its reporter.',
      ...flagLimitations,
    ],
    recommendedActions: [
      'Send the safety team to inspect, deal with the most severe entries first, and act on the hazard rather than on who reported it.',
    ],
    requiredControls: [
      {
        risk: 'The identifier format accepts any string, so a report about another entry or another month passes the format check.',
        control: 'Build the subject as hazard:<site host>:<register entry>:<YYYY-MM>, with the month in UTC, and pin the one for the entry and month the verifier asks about as the expected subject.',
      },
      {
        risk: 'Reports are used to find and blame whoever made them.',
        control: 'Publish a no-blame policy, keep line managers out of the collector role, use per-circle keys and a roster wider than one shift, and allow only the coarse severity steps.',
      },
      {
        risk: 'The subject names the site.',
        control: 'Keep the assertion on the organisation\'s own relay or hand it to the safety committee, and publish it more widely only if the organisation decides to.',
      },
      ...flagControls,
    ],
  }),
})

/**
 * Pharmacists, inspectors, or other professionals report a product batch they
 * suspect is counterfeit or unsafe, by the batch's GS1 Digital Link URI.
 */
export const COUNTERFEIT_PRODUCT_SAFETY_REPORTS_PROFILE = profile({
  id: 'counterfeit-product-safety-reports',
  title: 'Counterfeit and product-safety reports',
  group: 'Flags and warnings',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // The NIP-73 type for a URL. The subject is the batch's GS1 Digital Link URI
  // on id.gs1.org, a URL with nothing added.
  subjectTagValue: 'web',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of reports: published as a median or a max, the same reports
  // would read as 1.
  aggregate: 'sum',
  metrics: [
    {
      name: 'reaction_cnt',
      meaning: 'Count of reports on the product batch: a professional who suspects the batch is counterfeit or unsafe contributes exactly 1, and the sum is the number of distinct members who reported it. It is a count, not a score, so more is worse.',
      direction: 'count',
      contribution: oneFlag,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat a report count as a reason to quarantine stock of the batch and refer it to the manufacturer and the regulator, not as a finding that the batch is counterfeit or unsafe.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted circle each reported the same product batch, and the published count matches their reports.',
      'Each report is exactly 1, so the published count equals the number of distinct members who reported the batch.',
    ],
    proofLimitations: [
      'It does not show the batch is counterfeit or unsafe, or which of the two the reporters suspect.',
      ...flagLimitations,
    ],
    recommendedActions: [
      'Quarantine stock of the batch, refer it to the manufacturer and the regulator for testing, and warn the public only on what testing finds.',
    ],
    requiredControls: [
      {
        risk: 'A report count about a brand and a batch can harm a supplier if it is wrong.',
        control: 'Send the count to the regulator and the manufacturer over a private channel, give the brand owner a route to answer, and publish a public warning only on what testing finds.',
      },
      {
        risk: 'The identifier format accepts any string, and two reporters can write the same batch differently.',
        control: 'Build the subject as https://id.gs1.org/01/<GTIN>/10/<batch>, with the GTIN as 14 digits and the batch exactly as printed, and pin it as the expected subject.',
      },
      {
        risk: 'Reporters who all buy through one wholesaler, or a rival of the brand, sit in the circle.',
        control: 'Admit professionals who buy through different channels, and keep anyone with a commercial interest in the brand or its rivals out of the circle.',
      },
      ...flagControls,
    ],
  }),
})

/**
 * Vetted volunteers report that a relay could not be reached from a network
 * on a day. The day and the network are in the subject, so a sighting cannot
 * be passed off as one from another day or network.
 */
export const CENSORSHIP_OUTAGE_SIGHTINGS_PROFILE = profile({
  id: 'censorship-outage-sightings',
  title: 'Censorship and outage sightings',
  group: 'Flags and warnings',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // NIP-66's kind for relay discovery, which relay monitors publish to say
  // whether a relay answers. Here it is a nostr-veil profile namespace, not a
  // NIP-73 type.
  subjectTagValue: '30166',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of sightings: published as a median or a max, the same sightings
  // would read as 1.
  aggregate: 'sum',
  metrics: [
    {
      name: 'reaction_cnt',
      meaning: 'Count of sightings: a volunteer who could not reach the relay from the network on the day contributes exactly 1, and the sum is the number of distinct volunteers who sighted it. It is a count, not a score, so more is worse.',
      direction: 'count',
      contribution: oneFlag,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the relay, network, and day the verifier asked about.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted circle each reported the same relay as unreachable from the same network on the same day, and the published count matches their sightings.',
      'Each sighting is exactly 1, so the published count equals the number of distinct members who reported one.',
    ],
    proofLimitations: [
      'It does not show the relay was blocked rather than down, who blocked it, or that anyone else on the network was affected.',
      'It does not hide who is in the circle: the ring lists every member key, and the subject names the network.',
      ...flagLimitations,
    ],
    recommendedActions: [
      'Compare the count with sightings from other networks and with relay monitors, then point clients on that network to other relays or to a way round the block.',
    ],
    requiredControls: [
      {
        risk: 'The ring is public: anyone who sees the assertion sees every member key, and a key tied to a person shows that the person is in the circle.',
        control: 'Enrol per-circle keys used for nothing else, admit only volunteers who accept that exposure, prefer a circle that spans many networks so the ring does not say who is where, and keep the assertion off public relays unless the circle has accepted that risk.',
      },
      {
        risk: 'Sending a sighting can expose the volunteer: the network and the collector can see where and when it was sent.',
        control: 'Take sightings over Tor or another channel the network cannot read, batch them, keep no record of where they came from, and do not ask for sightings at a fixed time.',
      },
      {
        risk: 'A seized device or key exposes what its holder sighted.',
        control: 'Rotate per-circle keys often and destroy the old ones: whoever holds a key can find every sighting made with it from the key images.',
      },
      {
        risk: 'The identifier format accepts any string, so a sighting from another day or network passes the format check.',
        control: 'Build the subject as unreachable:<UTC date>:<network>:<relay subject>, with the relay from canonicalRelaySubject, and pin the one for the day and network the verifier asks about as the expected subject.',
      },
      ...flagControls,
    ],
  }),
})

/**
 * The statement profiles count who stands behind one event: a letter, a
 * statement, a leaked statement, a claim, or an incident report. Signing is
 * the only way to say yes, so each signer contributes exactly 1 and the
 * published sum equals the count of distinct signers. A key image stops a
 * second signature, not one worth more than 1, and `required` stops a signer
 * who left the metric out from counting. A proof does not say which profile it
 * was made for, so the circle gives it its meaning.
 */
const statementLimitations = [
  'It does not hide who signed when the count is close to the ring size, and a count equal to the ring size shows that every member signed.',
  'It does not hide who signed from a collector who sees who sends each contribution.',
]

const statementControls = [
  {
    risk: 'The proof names the statement only by its event id, while readers are shown its text.',
    control: 'Fetch the statement event, check that its id is the subject and that its Nostr signature is valid, and show readers that event, not a copy, a quote, or an edited version.',
  },
  {
    risk: 'A count equal to the ring size shows that every member signed, and a collector who sees who sends each contribution knows who signed.',
    control: 'Keep the ring well above the threshold, and collect contributions over a channel that does not show who sent each.',
  },
  {
    risk: 'A member who did not sign can prove it, and a key seized later shows its own signature.',
    control: 'Do not rely on the proof where members can be made to show their keys or to prove what they signed.',
  },
  {
    risk: 'A proof does not say which profile it was made for, so the circle gives it its meaning.',
    control: 'Give the circle member keys that no other circle uses, such as per-circle keys, name the collector\'s key in the deployment policy (acceptedPublishers), and pin the statement event id as the expected subject.',
  },
  {
    risk: 'Under the profile\'s 300-second window a count goes stale five minutes after the created_at its publisher set, and anyone who republishes an event can leave out its NIP-40 expiration tag.',
    control: 'Raise maxAgeSeconds in the deployment policy where a count should persist, and pin the publisher in acceptedPublishers so that an expiration tag holds.',
  },
]

export const PETITIONS_OPEN_LETTERS_PROFILE = profile({
  id: 'petitions-open-letters',
  title: 'Petitions and open letters',
  group: 'Statements',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of signatures: published as a median or a max, the same
  // signatures would read as 1.
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Count of signatures on the letter: a member who signs contributes 1, and the sum is the number of distinct members who signed. A member who does not sign is not counted either way, so the count says nothing about how many oppose the letter. Bounded to 0-100 by rank validation, though one event holds far fewer signatures than that on a relay with a 64 KiB event limit.',
      direction: 'count',
      // Exactly 1, and required, so the sum is the number of signers
      contribution: { min: 1, max: 1, integer: true, required: true },
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Read the count against the size of the roster in the ring, and do not read a member who did not sign as an opponent.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted roster signed the same letter event, and the published count matches their signatures.',
      'Each signature is exactly 1, so the published count equals the number of distinct signers.',
    ],
    proofLimitations: [
      ...statementLimitations,
      'It does not show how many members oppose the letter, or that the signers agree with every word of it.',
      'It is limited by event size: every signature carries one response per ring member, so a large roster cannot sign one event in full.',
    ],
    recommendedActions: [
      'Show the count beside the letter as signers out of the roster size, name the roster the ring was drawn from, and handle the letter\'s demands and any reply outside the proof.',
    ],
    requiredControls: [
      ...statementControls,
      {
        risk: 'Signing can cost a member their job or standing, and the roster in the ring is public.',
        control: 'Draw the ring from a roster that can be public, or enrol per-circle keys, and collect signatures over a channel the employer or institution cannot watch.',
      },
      {
        risk: 'The event grows with roster size times signatures, and relays cap event size.',
        control: 'Size the roster to the event limit of the relays in use, and do not promise a count that one event cannot carry.',
      },
    ],
  }),
})

export const CO_SIGNED_ADVISORIES_STATEMENTS_PROFILE = profile({
  id: 'co-signed-advisories-statements',
  title: 'Co-signed advisories and statements',
  group: 'Statements',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of co-signers: published as a median or a max, the same
  // signatures would read as 1.
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Count of co-signers: a member of the body who stands behind the statement contributes 1, and the sum is the number of distinct members who co-signed. A member who disagrees or abstains does not sign. Bounded to 0-100 by rank validation, so suited to small bodies.',
      direction: 'count',
      // Exactly 1, and required, so the sum is the number of co-signers
      contribution: { min: 1, max: 1, integer: true, required: true },
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject a statement whose event was not signed by the body\'s own key, where the body has one, or whose co-signers fall short of the body\'s quorum.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted body co-signed the same statement event, and the published count matches their signatures.',
      'Each co-signature is exactly 1, so the published count equals the number of distinct co-signers.',
    ],
    proofLimitations: [
      ...statementLimitations,
      'It does not show which members co-signed, so a reader cannot hold any one member to the statement.',
      'It does not show that the members who did not co-sign disagree, or that the advisory or statement is correct.',
      'It does not show what each co-signer checked before signing.',
    ],
    recommendedActions: [
      'Show the statement as co-signed by N of the body\'s members, set the body\'s quorum as the signer threshold, and act on an advisory through the project\'s own update and disclosure channels.',
    ],
    requiredControls: [
      ...statementControls,
      {
        risk: 'Anyone can attach the body\'s co-signatures to a copy of the statement, or republish them under their own key.',
        control: 'Check that the statement event was signed by the body\'s key, and name the body\'s publisher key in the deployment policy (acceptedPublishers) so that no other key can republish its co-signatures.',
      },
      {
        risk: 'A small body gives each co-signer little cover.',
        control: 'Show the body size beside the count, and where co-signing puts a member at risk, enrol per-circle keys and say so in the circle manifest.',
      },
    ],
  }),
})

export const LEAK_AUTHENTICATION_PROFILE = profile({
  id: 'leak-authentication',
  title: 'Leak authentication',
  group: 'Statements',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of signing keys: published as a median or a max, the same
  // signatures would read as 1.
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Count of ring keys that signed the statement: each signer contributes 1, and the sum is the number of distinct ring keys that signed. That is a count of people only if every key in the ring belongs to a different person. Bounded to 0-100 by rank validation.',
      direction: 'count',
      // Exactly 1, and required, so the sum is the number of signing keys
      contribution: { min: 1, max: 1, integer: true, required: true },
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat the proof as showing that holders of keys in the ring signed the statement, not who wrote it, that what it describes happened, or that any document it quotes is genuine.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct keys in the accepted ring signed the same statement event, and the published count matches their signatures.',
      'Each signature is exactly 1, so the published count equals the number of distinct keys that signed.',
    ],
    proofLimitations: [
      ...statementLimitations,
      'It does not show that the signers are insiders, or different people: that holds only as far as every key in the ring belongs to a different insider, which the reader must check key by key.',
      'It hides which ring keys signed only from someone who cannot make the key holders prove what they signed: a member who did not sign can prove it, so the signers are whoever cannot.',
      'It does not hide the statement\'s wording or timing, or the network it was signed and sent from, and it puts every other member of the ring under suspicion.',
    ],
    recommendedActions: [
      'Show the statement as signed by N keys of a named ring, publish how each ring key was tied to an insider, and treat what it says as a claim to investigate.',
    ],
    requiredControls: [
      ...statementControls,
      {
        risk: 'A ring the signers chose can hold keys they made, or keys of outsiders, so one person can look like several insiders.',
        control: 'Accept the ring only when every key is tied to a different insider by a record the signers do not control, such as a staff directory or NIP-05 names under the organisation\'s domain.',
      },
      {
        risk: 'Signing needs the raw private key, and the other members of the ring did not agree to become suspects.',
        control: 'Sign on a device the organisation does not control, and weigh the harm to the other members of the ring before publishing.',
      },
      {
        risk: 'The statement can identify its author whatever the ring hides.',
        control: 'Remove metadata and identifying detail, publish through a channel that hides the network it came from, and leave time between signing and publishing.',
      },
    ],
  }),
})

export const MULTI_SOURCE_CONFIRMATION_PROFILE = profile({
  id: 'multi-source-confirmation',
  title: 'Multi-source confirmation',
  group: 'Statements',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of confirmations: published as a median or a max, the same
  // confirmations would read as 1.
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Count of confirmations of the claim: a source who confirms it from their own knowledge contributes 1, and the sum is the number of distinct ring keys that confirmed. A source who cannot confirm does not sign. Bounded to 0-100 by rank validation.',
      direction: 'count',
      // Exactly 1, and required, so the sum is the number of confirmations
      contribution: { min: 1, max: 1, integer: true, required: true },
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat a confirmation count as the number of anonymous sources behind a claim, not as a fact-check or as evidence that the sources are independent of each other.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct keys in the accepted source ring confirmed the same claim event, and the published count matches their confirmations.',
      'Each confirmation is exactly 1, so the published count equals the number of distinct keys that confirmed.',
    ],
    proofLimitations: [
      ...statementLimitations,
      'It does not show the sources are independent of each other: they may share one account of events, and one person may hold more than one key in the ring.',
      'It does not show the claim is true, or how each source knows it.',
      'It does not hide the sources from anyone who can make the ring\'s members prove what they signed, and a published ring shows who the reporter thought might know.',
    ],
    recommendedActions: [
      'Hand the proof to the editor with the claim, report it as N sources from a named ring, and keep the reporter\'s own checks and the subject\'s right of reply outside the proof.',
    ],
    requiredControls: [
      ...statementControls,
      {
        risk: 'One person holding several keys in the ring counts as several sources.',
        control: 'Build the ring only from keys the reporter has tied to different people, and keep that record out of anything published.',
      },
      {
        risk: 'A published ring tells the organisation which of its people the reporter thought could know.',
        control: 'Keep the proof between the reporter and the editor, include people in the ring who were not approached, and publish the proof only where every source accepts that risk.',
      },
    ],
  }),
})

export const FIELD_INCIDENT_CONFIRMATIONS_PROFILE = profile({
  id: 'field-incident-confirmations',
  title: 'Field confirmations of an incident',
  group: 'Statements',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of confirmations: published as a median or a max, the same
  // confirmations would read as 1.
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Count of field confirmations: a monitor who saw the incident the report describes contributes 1, and the sum is the number of distinct monitors who confirmed it. A monitor who was not there, or saw it differently, does not sign. Bounded to 0-100 by rank validation.',
      direction: 'count',
      // Exactly 1, and required, so the sum is the number of confirmations
      contribution: { min: 1, max: 1, integer: true, required: true },
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat the count as monitors confirming what a report describes, not as an investigation of the incident or of who was responsible for it.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted monitor roster confirmed the same incident report event, and the published count matches their confirmations.',
      'Each confirmation is exactly 1, so the published count equals the number of distinct monitors who confirmed.',
    ],
    proofLimitations: [
      ...statementLimitations,
      'It does not show the monitors were present, saw the same thing, or are right about it.',
      'It does not show that a monitor who did not confirm saw nothing, or disagrees.',
      'It does not hide when or from which network a monitor sent a confirmation, and the ring shows the roster to anyone who reads the event.',
    ],
    recommendedActions: [
      'Show the report as confirmed by N monitors of a named roster, keep the monitors\' evidence in a separate channel, and leave responsibility for the incident to a later investigation.',
    ],
    requiredControls: [
      ...statementControls,
      {
        risk: 'The ring shows the monitor roster to anyone who reads the event, including the people the monitors report on.',
        control: 'Enrol per-circle keys that do not show monitors\' main identities, and publish who curates the roster rather than who is on it.',
      },
      {
        risk: 'Sending a confirmation from the field can reveal where a monitor is.',
        control: 'Collect confirmations over a channel that hides the network and location, and publish them together after the monitors have moved on.',
      },
      {
        risk: 'A report that describes more than one thing draws confirmations for parts a monitor did not see.',
        control: 'Confirm only a report that describes one incident, with its place and time, and file any correction as a new report.',
      },
    ],
  }),
})

/** A proof does not say which profile it was made for, so the circle gives it its meaning. */
const ownCircleControl = {
  risk: 'A proof does not say which profile it was made for, so the circle gives it its meaning.',
  control: 'Give the circle member keys that no other circle uses, such as per-circle keys derived with nsec-tree, and publish under a key used for this profile only, named in acceptedPublishers.',
}

const publicRingControl = {
  risk: 'The ring is public, so a score from every member shows who took part, and a collector who sees each sender learns who gave each score.',
  control: 'Keep the ring well above the threshold, and collect scores over a channel that does not show the sender.',
}

/**
 * Market moderators or reviewers score one classified listing by its address:
 * a NIP-99 listing (kind 30402) or a NIP-15 product (kind 30018). The listing
 * is addressable, so its seller can change it after the review without
 * changing the address.
 */
export const CLASSIFIED_LISTING_REVIEW_PROFILE = profile({
  id: 'classified-listing-review',
  title: 'Classifieds and single listings',
  group: 'Markets',
  status: 'supported',
  kind: NIP85_KINDS.ADDRESSABLE,
  subjectTag: 'a',
  subjectFormats: ['address'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'Review score for one revision of a listing, under the checklist the circle publishes: whether the listing looks genuine, describes what is offered honestly, and states a price and terms the seller can be held to.',
      direction: 'higher-is-better',
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat the score as a review of the listing revision the circle saw, not of later revisions or of the seller\'s other listings.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted review circle scored the same listing address.',
    ],
    proofLimitations: [
      'It does not show the item or service exists, matches the listing, or will be delivered, or that the seller is honest.',
      'It does not pin a revision: the listing is addressable, so its seller can change the price, the description, or the terms without changing the address.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Use the score to order or flag listings in a market client, and keep escrow, payment after delivery, and the market\'s dispute process in place.',
    ],
    requiredControls: [
      {
        risk: 'The seller changes the listing after the review.',
        control: 'Record the event id of the revision the circle reviewed, fetch the current listing before acting, and treat a changed listing as unreviewed until the circle reviews it again.',
      },
      {
        risk: 'The address format accepts an address of any kind, and a seller can sit in the circle that reviews their listing.',
        control: 'Pin the exact listing address as the expected subject, and keep a listing\'s seller out of the circle that reviews it.',
      },
      {
        risk: 'A circle of one listing\'s buyers publishes who bought, and the seller knows whom it sold to.',
        control: 'Curate reviewers who check many listings, such as market moderators, rather than the buyers of one listing.',
      },
      {
        risk: 'A low score names a seller and their listing.',
        control: 'Keep the evidence behind each score in the market\'s dispute process, give the seller a route to answer it, and publish a new score when the review changes.',
      },
      publicRingControl,
      ownCircleControl,
    ],
  }),
})

/**
 * Freelancers who have worked for a client score it by the key that signs its
 * job posts and bounties. A job post can be a NIP-99 listing for work, and
 * the client is the key that publishes it.
 */
export const JOB_BOUNTY_CLIENT_REPUTATION_PROFILE = profile({
  id: 'job-bounty-client-reputation',
  title: 'Clients who post jobs and bounties',
  group: 'Markets',
  status: 'supported',
  kind: NIP85_KINDS.USER,
  subjectTag: 'p',
  subjectFormats: ['pubkey'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'How the client dealt with members who worked for it, in coarse steps because every contributed value is public: 100 paid in full on the agreed terms, 50 paid late or only after a dispute, 0 did not pay or misdescribed the work.',
      direction: 'higher-is-better',
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat a low score as a reason to ask for payment up front or escrow, not as a finding that the client acted in bad faith.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted freelancer circle scored the same client key, with one signature set aside from the count where the client is a ring member, as it may be the client\'s own.',
    ],
    proofLimitations: [
      'It does not show the client will pay for the next job or bounty, or that each score is fair to the client.',
      'It does not show the members who scored worked for the client: that is the circle\'s collection rule.',
      'It does not hide who scored from the client where few members have worked for it, or a low score from the client at all: it knows whom it hired and how it treated each of them, so it can match a 50 or a 0 to whoever it paid late or did not pay.',
      'It does not hide who scored when every member of the ring scores, less the client where the client is a member, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Use the score to decide whether to take a job or a bounty, or to ask for part payment up front or escrow, and keep written terms for every job.',
    ],
    requiredControls: [
      ...peopleControls,
      {
        risk: 'The client knows which members it hired, so a score from a few of them points at those few.',
        control: 'Publish a client\'s score only once well more members have worked for it than the threshold, and treat every value as visible to the client: coarse steps hide a value only from those who do not know how the client treated each member, and the client can match a 50 or a 0 to whoever it paid late or did not pay.',
      },
      {
        risk: 'The client may be a member of the circle, and could sign about their own key.',
        control: 'Verify through the profile, which sets one signature aside when the subject is in the ring, so a score about a member needs one more signer than the threshold.',
      },
      publicRingControl,
      ownCircleControl,
    ],
  }),
})

/**
 * Members score how a NIP-72 moderated community is run, by the address of its
 * community definition (kind 34550), which lists its moderators. The owner can
 * change the definition, and with it the moderators, without changing the
 * address.
 */
export const MODERATED_COMMUNITY_REVIEW_PROFILE = profile({
  id: 'moderated-community-review',
  title: 'Moderated communities',
  group: 'Governance',
  status: 'supported',
  kind: NIP85_KINDS.ADDRESSABLE,
  subjectTag: 'a',
  subjectFormats: ['address'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'Members\' score of how the community is moderated, for the definition revision they reviewed: whether the moderators it lists apply the community\'s stated rules fairly and consistently.',
      direction: 'higher-is-better',
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat the score as a review of the moderators and rules in the definition revision the circle saw, not of a later revision.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted circle scored the same community definition address.',
    ],
    proofLimitations: [
      'It does not show the moderators act fairly, or that any approval or removal was right.',
      'It does not pin a revision: the definition is addressable, so its owner can change the rules or the moderators without changing the address.',
      'It does not show the members who scored belong to the community: that is the curator\'s admission rule.',
      'It does not hide who is in the circle, as the ring lists every member key, or who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Show the score where people choose a community to join or post in, and show a community whose definition has changed since the review as unreviewed.',
    ],
    requiredControls: [
      {
        risk: 'The owner changes the definition, and with it the rules or the moderators, after the review.',
        control: 'Record the event id of the definition revision the circle reviewed, fetch the current definition before acting, and treat a changed definition as unreviewed until the circle reviews it again.',
      },
      {
        risk: 'The ring lists every member key, so a circle of one community\'s members publishes who belongs to it, to its moderators among others.',
        control: 'Have members enrol per-circle keys, such as keys derived with nsec-tree, so that the ring does not show their main keys, and keep the ring well above the threshold.',
      },
      {
        risk: 'The address format accepts an address of any kind, and the owner or a moderator can sit in the circle and score their own moderation.',
        control: 'Pin the exact 34550 address as the expected subject, and keep the owner and the moderators the definition lists out of the circle.',
      },
      {
        risk: 'A collector who sees each sender learns who gave each score, and a distinctive value can single out its author to the moderators.',
        control: 'Collect scores over a channel that does not show the sender, and score in coarse steps.',
      },
      ownCircleControl,
    ],
  }),
})

/**
 * Subject experts score one NIP-54 wiki entry (kind 30818) by its address.
 * Several authors can publish entries under the same d tag, so each competing
 * fork is a subject of its own.
 */
export const WIKI_ENTRY_FORK_REVIEW_PROFILE = profile({
  id: 'wiki-entry-fork-review',
  title: 'Wiki entries and competing forks',
  group: 'Content',
  status: 'supported',
  kind: NIP85_KINDS.ADDRESSABLE,
  subjectTag: 'a',
  subjectFormats: ['address'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'Review score for one revision of a wiki entry, under the editorial standard the circle publishes: how accurate, well sourced, and complete the entry is.',
      direction: 'higher-is-better',
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat the score as a review of the entry revision the circle saw, and compare competing entries only where the same circle scored each of them.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted expert circle scored the same wiki entry address.',
    ],
    proofLimitations: [
      'It does not show the entry is accurate, neutral, or complete.',
      'It does not pin a revision: the entry is addressable, so its author can rewrite it without changing the address.',
      'It does not cover another author\'s entry under the same d tag: each fork has an address of its own.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Use the scores to order competing entries on a topic, mark entries the circle has not reviewed, and link to the revision it reviewed.',
    ],
    requiredControls: [
      {
        risk: 'The author rewrites the entry after the review.',
        control: 'Record the event id of the revision the circle reviewed, fetch the current entry before acting, and treat a rewritten entry as unreviewed until the circle reviews it again.',
      },
      {
        risk: 'The address format accepts an address of any kind, and an expert who wrote or forked an entry on a topic can score their own entry and its rivals.',
        control: 'Pin the exact 30818 address as the expected subject, and keep the authors of entries on a topic out of the circle that scores entries on it.',
      },
      {
        risk: 'An address must spell the d tag exactly as the entry\'s event does.',
        control: 'Copy the d tag from the entry\'s event. NIP-54 requires lower case and hyphens for whitespace, and asks for punctuation to be removed, and canonicalAddressSubject only trims the d tag, so one typed by hand can name another address.',
      },
      publicRingControl,
      ownCircleControl,
    ],
  }),
})

/**
 * Client and relay developers state whether they would implement a protocol
 * proposal, by the id of the NIP-34 event that carries the revision they read:
 * a patch (kind 1617), a pull request (kind 1618), or a pull request update
 * (kind 1619). Each revision is a new event.
 */
export const PROTOCOL_PROPOSAL_REVIEW_PROFILE = profile({
  id: 'protocol-proposal-review',
  title: 'Protocol proposals',
  group: 'Governance',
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
      meaning: 'Implementer stance on one revision of a proposal, in coarse steps because every contributed value is public: 100 would implement as written, 50 would implement with changes, 0 would not implement.',
      direction: 'higher-is-better',
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the id of the patch, pull request, or pull request update the verifier holds.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted implementer circle stated a stance on the same proposal revision, which the assertion names by the id of the event that carries it.',
    ],
    proofLimitations: [
      'It does not show the proposal is sound, secure, or compatible, or that any member will implement it: the score records stated intent.',
      'It does not cover another revision: a revised patch or a pull request update is a new event, and one patch of a set does not pin the others.',
      'It does not show the members maintain distinct implementations: distinct keys are not distinct projects.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Use the score as one input when deciding whether to revise, merge, or drop a proposal, beside the public discussion and working implementations.',
    ],
    requiredControls: [
      {
        risk: 'A score for one revision can be read as a score for the proposal as it now stands.',
        control: 'Score the event that carries the revision the circle read: a single patch, or a pull request or pull request update, whose c tag names the tip commit. Treat a later revision as unscored.',
      },
      {
        risk: 'One developer can hold several keys in the circle, and a proposal\'s authors can score their own proposal.',
        control: 'Admit one key per implementation, say which implementations the circle covers, and leave a proposal\'s authors out of the ring that scores it.',
      },
      publicRingControl,
      ownCircleControl,
    ],
  }),
})

/**
 * Machines as members: probe nodes, judge models, agent instances, vehicles,
 * sensors, and the detection systems of member organisations. A machine key
 * costs nothing to mint, and one holder can run many keys, so what a count or
 * a median of machine keys means rests on the rule that admits each key.
 */
const machineLimitations = [
  'It does not show the circle resists Sybils: a machine key costs nothing to mint, so that rests on the curator\'s rule for admitting keys.',
  'It does not show the keys belong to distinct machines, models, operators, or sensors, or that they reached their values independently.',
]

const machineKeysControl = {
  risk: 'A machine key costs nothing to mint, so a circle of machines is only as Sybil-resistant as the rule that admits its keys.',
  control: 'Admit keys under a published enrolment rule, such as one key per operator or member organisation, per enrolled vehicle or sensor, or per instance whose hardware attests that it holds its key, and name the curator who applies it.',
}

const distinctKeysControl = {
  risk: 'Distinct keys are not distinct machines, models, operators, or sensors, and whoever holds several keys of the ring can meet the threshold alone.',
  control: 'Publish what one key stands for, such as one probe operator, one instance, one vehicle, or one member organisation, admit one key for each, and do not read the threshold as agreement between independent sources.',
}

const scoreWindowControl = {
  risk: 'Under the profile\'s 300-second window a score goes stale five minutes after the created_at its publisher set, and anyone who republishes the event can leave out its NIP-40 expiration tag.',
  control: 'Raise maxAgeSeconds in the deployment policy where a score should persist, and pin the publisher in acceptedPublishers so that an expiration tag holds.',
}

/**
 * Independent probe nodes check whether a relay answers, and the median of
 * their readings for one hour is published. NIP-66 asks clients not to trust
 * a single monitor: the assertion carries several probes' readings, the
 * number of distinct probes, and a median that one extreme reading does not
 * decide.
 */
export const RELAY_PROBE_COMMITTEES_PROFILE = profile({
  id: 'relay-probe-committees',
  title: 'Relay reachability probe committees',
  group: 'Machines',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // NIP-66's kind for a relay monitor announcement, in which a monitor states
  // the checks it runs on relays and how often it publishes what it finds.
  // Here it is a nostr-veil profile namespace, not a NIP-73 type.
  subjectTagValue: '10166',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'Share of a probe\'s checks in the hour that the relay answered, under the check and timeout the committee publishes, in coarse steps because every reading is public: 100 every check, 75 at least three in four, 50 at least half, 25 at least one, 0 none. The published rank is the median of the readings.',
      direction: 'higher-is-better',
      // Turnout is read from distinctSigners, so every key counted gave a reading
      contribution: { required: true },
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the relay and hour the verifier asked about.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct keys of the accepted probe committee each gave a reading for the same relay and hour, and the published rank is the median of the readings they signed.',
    ],
    proofLimitations: [
      'It does not show the relay answered ordinary clients: a relay that recognises probes by their addresses or their pattern of requests can answer them and fail everyone else.',
      'It does not show the relay could be reached from anywhere the probes were not, or why a check failed.',
      'It does not hide a reading from the relay: a relay that can tell the probes apart knows which checks it failed, and can match a low reading to its probe.',
      'It does not hold a reading to the steps: a probe can sign a value between them, and with an even number of readings the median can fall between two steps.',
      ...machineLimitations,
      'It does not hide who gave a reading when every member of the ring gives one, or from a collector that knows who sent each reading.',
    ],
    recommendedActions: [
      'Use the median to order relays or to choose fallbacks in a client or a relay list, and keep the client\'s own connection checks.',
    ],
    requiredControls: [
      {
        risk: 'The identifier format accepts any string, so a reading for another relay or hour passes the format check.',
        control: 'Build the subject as probe:<UTC hour as YYYY-MM-DDTHH>:<relay subject>, with the relay from canonicalRelaySubject, and pin the one for the relay and hour the verifier asks about as the expected subject.',
      },
      {
        risk: 'The proof does not say which check the probes ran, and a relay\'s operator can run a probe in the committee that measures that relay.',
        control: 'Publish the check, its timeout, and how often it runs, and name them in the circle manifest\'s purpose, before the committee measures. Enrol new probe keys when the check changes and accept only the ring enrolled for the check in force, and admit no probe run by the operator of a relay the committee measures.',
      },
      {
        risk: 'A relay can recognise probes and treat them better than other clients, or match a low reading to the probe it failed.',
        control: 'Check as an ordinary client would, from addresses the committee does not publish and at varied times, and compare the median with what clients report.',
      },
      machineKeysControl,
      distinctKeysControl,
      publicRingControl,
      scoreWindowControl,
      ownCircleControl,
    ],
  }),
})

/**
 * Judge models, each run by a different operator, score one output of a
 * model, an agent, or a data vending machine by the id of the event that
 * carries it, under a rubric the panel publishes. The median is published.
 */
export const EVALUATOR_PANELS_PROFILE = profile({
  id: 'evaluator-panels',
  title: 'Evaluator panels for model outputs',
  group: 'Machines',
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
      meaning: 'Judge score for the output the event carries, under the rubric the panel publishes, in coarse steps because every score is public: 100 meets the rubric, 75 minor faults, 50 major faults, 25 mostly wrong, 0 wrong or unusable. The published rank is the median of the scores.',
      direction: 'higher-is-better',
      // Turnout is read from distinctSigners, so every key counted gave a score
      contribution: { required: true },
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the id of the output event the verifier holds.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct keys of the accepted panel scored the same output event, and the published rank is the median of the scores they signed.',
    ],
    proofLimitations: [
      'It does not show the output is correct, safe, or fit for a use: the score is the judges\' reading of it under the rubric.',
      'It does not say which rubric the judges used, and it does not cover any other output, such as an answer to the same request produced again.',
      'It does not hide a score from a producer that can run the panel\'s models, or that knows how each judge scores: it can estimate each judge\'s score and match it to a value.',
      'It does not hold a score to the steps: a judge can sign a value between them, and with an even number of scores the median can fall between two steps.',
      ...machineLimitations,
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Use the median to rank, route, or pay for outputs and the services that produce them, beside the producer\'s own record, and keep human review for outputs that matter.',
    ],
    requiredControls: [
      {
        risk: 'The proof does not say which rubric the judges used, and a change of rubric changes what a score means.',
        control: 'Publish the rubric before the panel scores and name it in the circle manifest\'s purpose, which a verifier reads from the signed deployment bundle. Enrol new judge keys when the rubric changes, and accept only the ring enrolled for the rubric in force.',
      },
      {
        risk: 'A producer can sit in the panel that scores its own outputs: the subject is an event id, and the proof cannot tell.',
        control: 'Admit no judge run by an operator whose outputs the panel scores.',
      },
      {
        risk: 'A producer that knows which models the panel runs can run them, estimate each judge\'s score, and tune its outputs to one judge.',
        control: 'Say how many operators and model families the panel spans without saying which key runs which model, keep each judge\'s prompt with its operator, and keep the judges\' reasons out of the assertion, as a model\'s wording can show which model wrote it.',
      },
      machineKeysControl,
      distinctKeysControl,
      publicRingControl,
      scoreWindowControl,
      ownCircleControl,
    ],
  }),
})

/**
 * An operator's fleet of agent instances checks events against the rules the
 * operator publishes, and a flag on an event is published only once enough
 * keys of the fleet's ring have raised it. The ring is the operator's, so what
 * the count means to anyone else rests on how the operator holds the keys.
 */
export const AGENT_FLEET_FLAGS_PROFILE = profile({
  id: 'agent-fleet-flags',
  title: 'Agent fleet flags',
  group: 'Machines',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of flags, so the profile pins sum and bounds each flag to exactly 1
  aggregate: 'sum',
  metrics: [
    {
      name: 'reaction_cnt',
      meaning: 'Count of flags on the event: a key of the operator\'s fleet whose instance found that the event breaks the rules the operator publishes contributes exactly 1, and the sum is the number of distinct keys that flagged it. It is a count, not a score, so more is worse.',
      direction: 'count',
      contribution: oneFlag,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat a flag count as a reason to hide the event or queue it for review under the operator\'s rules, not as a finding about its author.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct keys of the accepted fleet ring each flagged the same event, and the published count matches their flags.',
      'Each flag is exactly 1, so the published count equals the number of distinct keys that flagged the event.',
    ],
    proofLimitations: [
      'It does not show the event breaks the rules, or anything about its author.',
      'To anyone outside the operator, it shows no more than the operator\'s own statement: the operator provisions every key of the ring and directs every instance that holds one.',
      ...machineLimitations,
      ...flagLimitations,
    ],
    recommendedActions: [
      'Hide the event or queue it for review in clients and relays that follow the operator\'s flags, and give its author a route to appeal.',
    ],
    requiredControls: [
      {
        risk: 'One instance that is wrong, or misled by what it reads, could otherwise flag events alone.',
        control: 'Give each instance a key of its own that no other instance or the collector holds, so that a flag surfaces only once the threshold of keys have raised it. The quorum guards against one instance\'s fault, not an event that misleads every instance alike: vary the model, the prompt, or what each instance reads.',
      },
      {
        risk: 'A verifier outside the operator cannot tell a quorum of instances from one holder of many keys.',
        control: 'Where each key\'s attestation names a distinct device, attested keys show how many devices hold the ring\'s keys, not that the operator did not direct them, so the count stays the operator\'s statement. Where outsiders rely on attestation, publish it with the circle manifest so they can check it.',
      },
      {
        risk: 'The proof does not say which rules the instances applied, and a change of rules changes what a flag means.',
        control: 'Publish the rules and name them in the circle manifest\'s purpose, which a verifier reads from the signed deployment bundle. When the rules change, enrol new instance keys and accept only the ring enrolled for the rules in force.',
      },
      {
        risk: 'A flag on an event can read as a judgement of its author.',
        control: 'Flag events rather than authors, and give authors a route to appeal that a person decides.',
      },
      machineKeysControl,
      distinctKeysControl,
      ownCircleControl,
      ...flagControls,
    ],
  }),
})

/**
 * Enrolled vehicles or roadside sensors report a hazard in a geohash cell for
 * an hour, and the count surfaces once enough distinct keys have reported it.
 * The subject names the place and the hour, so the ring shows who could have
 * been there.
 */
export const VEHICLE_SENSOR_HAZARD_REPORTS_PROFILE = profile({
  id: 'vehicle-sensor-hazard-reports',
  title: 'Road hazard reports from vehicles and sensors',
  group: 'Machines',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // A nostr-veil profile namespace with no meaning outside this profile, from
  // its block of 40000 upwards. No kind for road reports is in the NIPs
  // registry, and a NIP-73 geo identifier names a geohash, with no room for
  // the category or the hour.
  subjectTagValue: '40003',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of reports, so the profile pins sum and bounds each report to exactly 1
  aggregate: 'sum',
  metrics: [
    {
      name: 'reaction_cnt',
      meaning: 'Count of reports of the hazard in the cell for the hour: an enrolled vehicle or sensor that detected it there contributes exactly 1, and the sum is the number of distinct keys that reported it. It is a count, not a score, so more is worse.',
      direction: 'count',
      contribution: oneFlag,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the cell, category, and hour the verifier asked about.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct keys of the accepted circle each reported the same category of hazard in the same cell for the same hour, and the published count matches their reports.',
      'Each report is exactly 1, so the published count equals the number of distinct keys that reported the hazard.',
    ],
    proofLimitations: [
      'It does not show the hazard is there, where in the cell it is, or that it is still there.',
      'It does not hide that members were in the cell in that hour: the subject names the place and the hour, and the ring lists every member key.',
      ...machineLimitations,
      ...flagLimitations,
    ],
    recommendedActions: [
      'Warn drivers who approach the cell while the count stands, and pass the count to the road authority to check, not to close a road on.',
    ],
    requiredControls: [
      {
        risk: 'The identifier format accepts any string, and reports add up only where every reporter writes the same subject.',
        control: 'Build the subject as road:<geohash of the hazard\'s position at precision 7, in lower case>:<category from the circle\'s published list>:<UTC hour as YYYY-MM-DDTHH>, and pin the one for the cell, category, and hour the verifier asks about as the expected subject.',
      },
      {
        risk: 'A hazard near the edge of a cell or an hour splits its reports, and one vehicle can report it in each cell and each hour.',
        control: 'Read each cell and hour on its own count, and never add counts across cells or hours.',
      },
      {
        risk: 'Sending a report shows where the vehicle was, and whoever holds a vehicle\'s key can find every cell and hour it reported from the key images.',
        control: 'Send reports over a channel that shows neither the network nor the collector who sent them, and keep per-circle keys in the vehicle\'s or sensor\'s own hardware, rotated often.',
      },
      {
        risk: 'A count published the moment it reaches the threshold shows when the last reporter passed the hazard.',
        control: 'Publish counts on a fixed schedule, not the moment the threshold is reached.',
      },
      machineKeysControl,
      distinctKeysControl,
      ownCircleControl,
      ...flagControls,
    ],
  }),
})

/**
 * Member organisations of a sharing group report that a file, named by its
 * SHA-256, turned up in their systems on a day. A sighting is often made by a
 * detection system rather than a person, and it admits that the member was
 * targeted.
 */
export const THREAT_INTEL_SIGHTINGS_PROFILE = profile({
  id: 'threat-intel-sightings',
  title: 'Threat-intelligence sightings',
  group: 'Machines',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // NIP-94's kind for file metadata, which names a file by the SHA-256 in its
  // x tag. Here it is a nostr-veil profile namespace, not a NIP-73 type: NIP-73
  // has no type for a file hash.
  subjectTagValue: '1063',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of sightings, so the profile pins sum and bounds each sighting to exactly 1
  aggregate: 'sum',
  metrics: [
    {
      name: 'reaction_cnt',
      meaning: 'Count of sightings of the file on the day: a member organisation that found the file in its systems contributes exactly 1, and the sum is the number of distinct keys that sighted it. It is a count, not a score, so more is worse.',
      direction: 'count',
      contribution: oneFlag,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the file and day the verifier asked about.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct keys of the accepted sharing group each reported the same file as sighted on the same day, and the published count matches their sightings.',
      'Each sighting is exactly 1, so the published count equals the number of distinct keys that sighted the file.',
    ],
    proofLimitations: [
      'It does not show the file is malicious, who sent it, or that the members who sighted it were harmed.',
      'It does not show the members found the file independently: members whose systems use one vendor\'s detections can each sight a file because that vendor flagged it.',
      'It does not hide who sighted a file from an attacker who knows whom it sent the file to, and a published sighting tells the attacker that its file has been found.',
      'It does not keep a file from naming a victim: a lure built with a member\'s name, a document taken from one member, or a sample prepared for one target names that member to anyone who holds the file or fetches it by its hash. The collector sees every sighting below the threshold, and a lure that reaches several members surfaces with the name it carries.',
      ...machineLimitations,
      ...flagLimitations,
    ],
    recommendedActions: [
      'Raise the priority of the file in members\' own detection and response, and share what members learn about it through the group\'s own channels.',
    ],
    requiredControls: [
      {
        risk: 'The identifier format accepts any string, and sightings add up only where every member writes the same subject.',
        control: 'Build the subject as sighting:<UTC date as YYYY-MM-DD>:sha256:<the SHA-256 of the file exactly as found, in lower-case hex>, and pin the one for the file and day the verifier asks about as the expected subject.',
      },
      {
        risk: 'A domain, an address, or a URL can belong to a victim whose systems were taken over, a file can name or single out one organisation, and a sighting of either can harm the victim.',
        control: 'Sight files by hash only. Before sighting a file, check that it does not name or single out one organisation, such as a lure built with a member\'s name or a document taken from one, and share such a file, and other indicators, through the group\'s own channels.',
      },
      {
        risk: 'A published sighting tells the attacker that its file has been found, and the ring shows who is in the group.',
        control: 'Keep sightings on the group\'s own relay or channel, and publish them more widely only once the file is publicly known.',
      },
      {
        risk: 'A detection system can sight files without a person deciding, and a faulty or compromised one can sight harmless files.',
        control: 'Hold each member\'s key in its sharing gateway rather than on every sensor, and have an analyst or a written rule decide what the gateway sights.',
      },
      machineKeysControl,
      distinctKeysControl,
      ownCircleControl,
      ...flagControls,
    ],
  }),
})

/**
 * Each signer of a score under this bound gives a rank, a whole number from 0
 * to 100. Without `required` a member who left rank out would still count
 * towards the threshold. With it, the verifier turns away a proof that holds
 * such a signature, so publishers aggregate with the same bound, which
 * refuses the contribution before anything is published. The bound checks the
 * range, not the coarse steps: the collector refuses any rank off the
 * profile's own steps, such as any rank but 0, 50, or 100 for the people in
 * roles profiles.
 */
const roleScore: ContributionBound = { min: 0, max: 100, integer: true, required: true }

/**
 * The person or organisation a people-in-roles profile scores usually knows
 * who dealt with it, and how it treated each of them.
 */
const roleRetaliationControl = {
  risk: 'The subject usually knows who dealt with it and how it treated each of them, so a score from a few of them points at those few, and it can match a low value to whoever it treated badly.',
  control: 'Publish a score only once well more members have dealt with the subject than the threshold, and treat every value as visible to the subject: coarse steps hide a value only from those who do not know the facts behind it.',
}

/** The own-circle control for the people profiles, without a derived-key example: their ring keys must be fresh and random. */
const rolesOwnCircleControl = {
  risk: 'A proof does not say which profile it was made for, so the circle gives it its meaning.',
  control: 'Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in acceptedPublishers.',
}

/**
 * A ring key is a receipt, which a party with power over the members can
 * demand to see. Nobody can check that a key was destroyed, and a key derived
 * from one the member keeps can be derived again.
 */
const roleKeyDemandControl = {
  risk: 'A ring key is a receipt: it shows whether its holder scored and what they gave, so a subject with power over the members can press each of them to show theirs. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
  control: 'Have each member score with a fresh random key for each round, not one derived from a key they keep, and destroy it once the scores are collected. Destroying keys protects those who scored only while those who did not destroy theirs too, as a member who keeps one can clear themselves and narrow down the rest. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a ring key as retaliation.',
}

/** A score names its subject, and about a person it is personal data. */
const roleOpinionControl = {
  risk: 'A score names a person or an organisation and can read as an accusation, and a score about an identifiable person is personal data.',
  control: 'Present the score as the circle\'s opinion, not a finding. Keep the evidence behind it and any appeal in a governed process, publish on public relays only where that process decides to, and give the subject a route to respond.',
}

/** Every contributed value is public, and the profile's bound checks only the range. */
const roleMetricControl = {
  risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or a rank between the steps such as 37, can single out its author, and shows a subject that told a member which value to give whether they gave it.',
  control: 'Refuse a contribution that carries any metric but rank, or any rank but 0, 50, or 100, when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
}

/** The circle signs neither the time nor an expiration. */
const roleFreshnessControl = {
  risk: 'Under the profile\'s 300-second window a score goes stale five minutes after its created_at, and a NIP-40 expiration bounds its life only while the publisher is pinned, as the circle does not sign the tag.',
  control: 'Raise maxAgeSeconds in the deployment policy to how long a score should stand, and name the publisher in acceptedPublishers so that an expiration it sets holds.',
}

/** A ring formed for one subject: its staff, its tenants, a course's cohort, or an audience. */
const subjectRingControl = {
  risk: 'A ring formed for one subject is the list of members who dealt with it, so it shows how many there are, and a key it shares with another ring links the two.',
  control: 'Accept only the circle formed for the subject in hand, in a deployment policy for that subject, and have members enrol keys used in that ring only.',
}

/**
 * Members of a community score how one of its moderators or admins applied
 * the community's rules, by the moderator's pubkey: a key that a NIP-72
 * community definition lists with the role moderator, or that a NIP-29 group's
 * admin list (kind 39001) names. The moderator can act against members, and
 * knows whose posts, reports, and appeals it handled.
 */
export const COMMUNITY_MODERATOR_REVIEW_PROFILE = profile({
  id: 'community-moderator-review',
  title: 'Community moderators and admins',
  group: 'People in roles',
  status: 'supported',
  kind: NIP85_KINDS.USER,
  subjectTag: 'p',
  subjectFormats: ['pubkey'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'How the moderator applied the community\'s published rules to what it handled for the member, such as a post, a report, or an appeal, in coarse steps because every contributed value is public: 100 fairly and consistently, 50 inconsistently or only after an appeal, 0 outside the rules.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat a low score as a reason for the community to review the moderator\'s actions and hear the moderator, not as a finding that the moderator abused the role.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted community circle scored the same moderator key, with one signature set aside from the count where that key is a ring member, as it may be the moderator\'s own.',
    ],
    proofLimitations: [
      'It does not show the moderator acted fairly or unfairly, or that any action it took was right: the score is the circle\'s opinion.',
      'It does not show the members who scored had anything handled by the moderator: that is the circle\'s collection rule.',
      'It does not hide who scored from the moderator where few members have had something handled by it, or a low score from it at all: it knows whose posts, reports, and appeals it handled and how it ruled on each.',
      'It does not set a signature aside for a moderator who scores with a fresh random key: the verifier looks for the moderator\'s own key in the ring, and cannot tell which fresh key is whose.',
      'It does not hide who scored when every member of the ring scores, less the moderator where the moderator is a member, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Use the score in the community\'s own review of its moderators, beside its record of moderation, and hear the moderator before acting on it.',
    ],
    requiredControls: [
      roleOpinionControl,
      roleRetaliationControl,
      roleKeyDemandControl,
      {
        risk: 'A moderator is usually a member of the community too, and could score their own key. Where members score with fresh random keys, as the key control asks, the verifier cannot tell which ring key is the moderator\'s.',
        control: 'Keep the moderators and admins out of the circle that scores them: with fresh random keys only the curator can. A ring of members\' own keys cannot follow the key control, as an own key cannot be destroyed and stays a receipt; where a curator admits own keys anyway and the moderator\'s is among them, verify through the profile, which sets one signature aside, so a score needs one signer more than the threshold and the ring at least three members more than the threshold.',
      },
      {
        risk: 'A moderator can serve several communities, and a score from one community\'s circle says nothing about the others.',
        control: 'Accept only the circle formed for the community the moderator serves, in a deployment policy that names the moderator\'s key as the expected subject.',
      },
      roleMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Staff score an employer, an organisation named by the domain it trades
 * under, from a ring formed for that employer's staff. The employer knows its
 * staff, and how it treated each of them. A manager is a person, and is not a
 * subject of this profile.
 */
export const EMPLOYER_STAFF_REVIEW_PROFILE = profile({
  id: 'employer-staff-review',
  title: 'Employers',
  group: 'People in roles',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // A domain subject, as for NIP-05 and domain trust, so employers get a
  // namespace of their own
  subjectTagValue: '40004',
  subjectFormats: ['domain'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'Whether the member, from their own time on the employer\'s staff, would recommend working for it, in coarse steps because every contributed value is public: 100 would recommend it, 50 would with reservations, 0 would not.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat the score as whether the staff in the circle would recommend the employer, not as a finding about how it treats anyone, or about any manager.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the ring formed for the employer\'s staff scored the same employer domain, under the profile\'s k namespace.',
    ],
    proofLimitations: [
      'It does not show how the employer treats its staff, or anything about a manager: the score is the circle\'s opinion of the employer.',
      'It does not show the members who scored work or worked for the employer: that rests on the curator who admitted their keys.',
      'It does not hide who scored from the employer where few of its staff are in the ring, or a low score from it at all: it knows its staff and how it treated each of them.',
      'It does not set a signature aside for the employer\'s owners or managers: the subject is a domain, so the verifier cannot tell when one of them holds a ring key.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Show the score where people decide whether to apply to the employer, beside the employer\'s answer to it, and not as a rating of any person.',
    ],
    requiredControls: [
      roleOpinionControl,
      roleRetaliationControl,
      roleKeyDemandControl,
      subjectRingControl,
      {
        risk: 'The subject is a domain, so the verifier cannot tell when a ring key belongs to the employer\'s owners or to staff who decide pay, hiring, or discipline, and sets no signature aside.',
        control: 'Have a curator the staff trust, not the employer, admit keys to the ring, and keep owners and staff who decide pay, hiring, or discipline out of it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'A small employer\'s domain can stand for one person, and a score of any employer can be read as a score of its managers.',
        control: 'Name no manager or other person in the subject, the scale, or the assertion, and treat a score of an employer run by one person as a score of that person.',
      },
      {
        risk: 'A domain can change hands, an employer can trade under several, and canonicalDomainSubject keeps a www. prefix.',
        control: 'Pass canonicalDomainSubject the bare host the employer uses for its website and staff email, check over HTTPS that the domain is still the employer\'s before acting, and score each domain it trades under as a subject of its own.',
      },
      roleMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Tenants score a business that lets or repairs their homes, by the domain it
 * trades under: a letting agent, a landlord that lets as a business, or a
 * contractor that does repairs for them. A private landlord is a person, and
 * is not a subject of this profile, and nothing here names a property.
 */
export const LETTING_AGENT_CONTRACTOR_REVIEW_PROFILE = profile({
  id: 'letting-agent-contractor-review',
  title: 'Letting agents, landlord businesses, and contractors',
  group: 'People in roles',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // A domain subject, as for NIP-05 and domain trust and for employers, so
  // these businesses get a namespace of their own
  subjectTagValue: '40005',
  subjectFormats: ['domain'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'How the business kept to what the tenancy or the job required of it, such as repairs, deposits, notice, and access, in coarse steps because every contributed value is public: 100 kept to it, 50 kept to it late or only after a complaint, 0 did not keep to it.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat a low score as a reason to check a tenancy or a quote more closely, not as a finding that the business broke the law or an agreement.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the ring formed for the business\'s tenants scored the same business domain, under the profile\'s k namespace.',
    ],
    proofLimitations: [
      'It does not show the business broke a tenancy, a contract, or the law: the score is the circle\'s opinion.',
      'It does not show the members who scored rent from the business or had work done by it: that rests on the curator who admitted their keys.',
      'It does not hide who scored from the business where few of its tenants are in the ring, or a low score from it at all: it knows its tenants and how it treated each of them.',
      'It does not set a signature aside for the business\'s owners or staff: the subject is a domain, so the verifier cannot tell when one of them holds a ring key.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Show the score where people decide whether to rent through an agent or hire a contractor, beside the business\'s answer to it, and keep deposit protection and the tenancy\'s complaint routes in place.',
    ],
    requiredControls: [
      roleOpinionControl,
      roleRetaliationControl,
      roleKeyDemandControl,
      subjectRingControl,
      {
        risk: 'A private landlord is a person, and a name or a property address in a subject or an assertion would locate them and their tenants.',
        control: 'Score only a business, by the domain it trades under, and put no name or property address in the subject, the content, or the tags.',
      },
      {
        risk: 'The subject is a domain, so the verifier cannot tell when a ring key belongs to the business\'s owners or staff, and sets no signature aside.',
        control: 'Have a curator the tenants trust, such as a tenants\' union, admit keys to the ring, and keep the business\'s owners and staff out of it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'A domain can change hands, a business can trade under several, and canonicalDomainSubject keeps a www. prefix.',
        control: 'Pass canonicalDomainSubject the bare host the business uses for its website and email, check over HTTPS that the domain is still the business\'s before acting, and score each domain it trades under as a subject of its own.',
      },
      roleMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * The cohort of one run of a course scores how it was taught and marked, by
 * the address of the NIP-52 calendar (kind 31924) that the teacher or school
 * publishes for that run. No NIP defines a course record. The teacher marks
 * the cohort and writes its references, and knows how it treated each member.
 */
export const COURSE_RUN_REVIEW_PROFILE = profile({
  id: 'course-run-review',
  title: 'Courses and teachers',
  group: 'People in roles',
  status: 'supported',
  kind: NIP85_KINDS.ADDRESSABLE,
  subjectTag: 'a',
  subjectFormats: ['address'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'How one run of the course was taught and marked, against what its calendar describes, in coarse steps because every contributed value is public: 100 taught as described and marked consistently, 50 fell short in its teaching or its marking, 0 not taught as described or not marked consistently.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat the score as the cohort\'s opinion of one run, not of a later run, of another course, or of the teacher as a person.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the ring formed for the run\'s cohort scored the same course calendar address.',
    ],
    proofLimitations: [
      'It does not show how well the course was taught or marked: the score is the cohort\'s opinion.',
      'It does not pin a revision: the calendar is addressable, so its publisher can change it without changing the address, and a revision pins the calendar\'s list of sessions, not the session events it lists.',
      'It does not show the members who scored were enrolled on the run: that rests on the curator who admitted their keys.',
      'It does not hide who scored from the teacher where the cohort is small, or a low score from the teacher at all: the teacher knows the cohort and how it taught and marked each member.',
      'It does not set a signature aside for the teacher or a marker: the verifier does not look for the calendar\'s publisher among the ring keys, and cannot tell when a ring key belongs to a marker.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Show the score where people choose a course, beside the teacher\'s or the school\'s answer to it, and link to the calendar revision the cohort scored.',
    ],
    requiredControls: [
      roleOpinionControl,
      roleRetaliationControl,
      roleKeyDemandControl,
      subjectRingControl,
      {
        risk: 'The teacher marks the cohort and writes its references, and can act against a member it believes scored it low.',
        control: 'Collect scores only once the run\'s marks are final, and leave out one-to-one supervision and any cohort too small for its ring to stay well above the threshold.',
      },
      {
        risk: 'The verifier sets no signature aside for an address subject. It does not look for the calendar\'s publisher among the ring keys, though the builders let that publisher score their own calendar, and it cannot tell when a ring key belongs to a marker or a teaching assistant.',
        control: 'Have a curator the cohort trusts, such as its elected representatives, admit keys to the ring, and keep everyone who teaches or marks the run out of it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'The calendar is addressable, so its publisher can change it after the run is scored, a revision pins its list of sessions but not the session events it lists, and the address format accepts an address of any kind.',
        control: 'Pin the run\'s exact 31924 address as the expected subject, record the event id of the calendar revision the cohort scored, keep a copy of that revision, ask more than one relay for the current one, and treat a later revision as unscored.',
      },
      roleMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Ticket holders score how an event was run, by the address of the NIP-52
 * calendar event (kind 31922 or 31923) its organiser publishes, or how a talk
 * was given, by a calendar event its speaker publishes. The organiser knows
 * who bought tickets, and a speaker can know a small audience.
 */
export const EVENT_TALK_REVIEW_PROFILE = profile({
  id: 'event-talk-review',
  title: 'Events and talks',
  group: 'People in roles',
  status: 'supported',
  kind: NIP85_KINDS.ADDRESSABLE,
  subjectTag: 'a',
  subjectFormats: ['address'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'How the event was run, or the talk given, against what its calendar event describes, in coarse steps because every contributed value is public: 100 as described, 50 fell short in places, 0 not as described.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat the score as the attendees\' opinion of one event or talk, not of the organiser\'s or the speaker\'s other events, or of either as a person.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the ring formed for the event\'s or the talk\'s ticket holders scored the same calendar event address.',
    ],
    proofLimitations: [
      'It does not show how the event was run or the talk given: the score is the attendees\' opinion.',
      'It does not pin a revision: the calendar event is addressable, so its publisher can change the time, the place, or the programme without changing the address.',
      'It does not show the members who scored attended: that rests on the curator who admitted their keys.',
      'It does not hide who scored from the organiser or the speaker where few attended, or a low score from them at all: an organiser knows who bought tickets and whom it dealt with, and a speaker can know a small audience.',
      'It does not set a signature aside for the organiser or the speaker: the verifier does not look for the calendar event\'s publisher among the ring keys, and cannot tell when a ring key belongs to anyone else who ran the event.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Show the score where people decide whether to go to the organiser\'s or the speaker\'s next event, beside their answer to it, and link to the revision the attendees scored.',
    ],
    requiredControls: [
      roleOpinionControl,
      roleRetaliationControl,
      roleKeyDemandControl,
      subjectRingControl,
      {
        risk: 'A talk\'s score names its speaker, and a session record the organiser publishes is not an identifier the speaker published.',
        control: 'Score a talk only by a calendar event its speaker publishes, never by the organiser\'s record of the session.',
      },
      {
        risk: 'The verifier sets no signature aside for an address subject. It does not look for the calendar event\'s publisher, the organiser of an event or the speaker of a talk, among the ring keys, though the builders let that publisher score their own calendar event, and it cannot tell when a ring key belongs to anyone else who ran the event, such as the organiser\'s crew.',
        control: 'Have a curator other than the organiser check tickets and admit keys to the ring, and keep the organiser, its crew, and a talk\'s speaker out of the ring that scores it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'The calendar event is addressable, so its publisher can change it after it is scored, and the address format accepts an address of any kind.',
        control: 'Pin the exact 31922 or 31923 address as the expected subject, record the event id of the revision the attendees scored, keep a copy of that revision, ask more than one relay for the current one, and treat a later revision as unscored.',
      },
      roleMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/** A score of an organisation, a venue, or a paper names whoever runs or wrote it. */
const subjectOpinionControl = {
  risk: 'A score names an organisation, a venue, or a paper, can read as an accusation against whoever runs or wrote it, and is personal data where that is an identifiable person, such as a sole trader or an author.',
  control: 'Present the score as the circle\'s opinion, not a finding. Keep the evidence behind it and any appeal in a governed process, publish on public relays only where that process decides to, and give whoever runs or wrote the subject a route to respond.',
}

/**
 * A ring formed from those who dealt with one subject lists them, so these
 * profiles take one ring from a wider group that scores many subjects.
 */
const widerRingControl = {
  risk: 'A ring formed from those who dealt with one subject shows that each of its members did: that they trade on a platform, use a provider, applied to a funder, go to a venue, or read a paper.',
  control: 'Form the ring from a wider group that scores many subjects, such as a whole guild, panel, association, or society, say what membership of that group shows, and have each member score only the subjects they dealt with.',
}

/**
 * A ring key is a receipt, which whoever is scored, or anyone else with power
 * over a member, can demand to see. Nobody can check that a key was destroyed,
 * and a key derived from one the member keeps can be derived again.
 */
const scorerKeyControl = {
  risk: 'A ring key is a receipt: it shows whether its holder scored and what they gave, so whoever is scored, or anyone else with power over the members, can press each of them to show theirs. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
  control: 'Have each member score with a fresh random key for each round, not one derived from a key they keep, and destroy it once the scores are collected. Destroying keys protects those who scored only while those who did not destroy theirs too, as a member who keeps one can clear themselves and narrow down the rest. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a ring key as retaliation.',
}

/**
 * Every contributed value is public, and the profile's bound checks only the
 * range. The profile verifier refuses an assertion that holds a signed metric
 * the profile does not list, unless the deployment policy names it in
 * metricPolicies.
 */
const stepsMetricControl = {
  risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or a rank between the steps such as 37, can single out its author, and shows whoever told a member which value to give whether they gave it.',
  control: 'Refuse a contribution that carries any metric but rank, or any rank but 0, 50, or 100, when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
}

/**
 * A traders' guild scores an exchange, a custodian, or a trading platform, an
 * organisation named by the domain it trades under, from one ring formed for
 * the whole guild. The platform knows its customers, and how it dealt with
 * each of them.
 */
export const EXCHANGE_CUSTODIAN_REVIEW_PROFILE = profile({
  id: 'exchange-custodian-review',
  title: 'Exchanges, custodians, and trading platforms',
  group: 'Providers, places, and papers',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // A domain subject, as for NIP-05 and domain trust, employers, and letting
  // businesses, so these platforms get a namespace of their own. No kind in
  // the NIPs registry names an exchange or a custodian: kind 38383 is one
  // peer-to-peer order.
  subjectTagValue: '40006',
  subjectFormats: ['domain'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'How the platform kept to what it told the member about their funds and trades, such as deposits, withdrawals, and orders, from the member\'s own dealings with it, in coarse steps because every contributed value is public: 100 kept to it, 50 kept to it late or only after a complaint, 0 did not keep to it.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat a low score as a reason to check how the platform holds funds and pays out, not as a finding that it is insolvent or broke the law.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted guild circle scored the same platform domain, under the profile\'s k namespace.',
    ],
    proofLimitations: [
      'It does not show the platform holds the funds it owes, or that it broke a promise or the law: the score is the circle\'s opinion.',
      'It does not show the members who scored dealt with the platform: that rests on the guild\'s rule that members score only platforms they dealt with.',
      'It does not hide who scored from the platform where few members trade on it, or a low score from it at all: it knows its customers and how it dealt with each of them.',
      'It does not set a signature aside for the platform\'s owners or staff: the subject is a domain, so the verifier cannot tell when one of them holds a ring key.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Show the score where traders choose where to hold funds or trade, beside the platform\'s answer to it, and not as a finding about its solvency.',
    ],
    requiredControls: [
      subjectOpinionControl,
      {
        risk: 'A platform knows its customers and how it dealt with each of them, so a score from the few members who trade on it points at those few, and it can match a low value to whoever it held funds back from.',
        control: 'Publish a score only once well more members have dealt with the platform than the threshold, and treat every value as visible to it: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      scorerKeyControl,
      widerRingControl,
      {
        risk: 'The subject is a domain, so the verifier cannot tell when a ring key belongs to the platform\'s owners or staff, and sets no signature aside.',
        control: 'Keep the owners and staff of a platform out of the ring that scores it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'A domain can change hands, and a platform can trade under several domains, each of which may be a separate business that holds funds under its own terms.',
        control: 'Pass canonicalDomainSubject the bare host the platform uses for its website and customer accounts, in its xn-- form where it is in another script, score each domain it trades under as a subject of its own, and check over HTTPS that the domain is still the platform\'s before acting.',
      },
      stepsMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * A panel of security reviewers scores a provider of hosting, a VPN, or a
 * hardware device, an organisation named by the domain it sells under,
 * against a checklist the panel publishes for that class of product. A
 * reviewer who tested the provider as a customer is one of the customers it
 * knows.
 */
export const HARDWARE_HOSTING_VPN_PROVIDER_REVIEW_PROFILE = profile({
  id: 'hardware-hosting-vpn-provider-review',
  title: 'Hardware, hosting, and VPN providers',
  group: 'Providers, places, and papers',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // A domain subject, as for NIP-05 and domain trust, so these providers get a
  // namespace of their own. No kind in the NIPs registry names a hosting, VPN,
  // or hardware provider.
  subjectTagValue: '40007',
  subjectFormats: ['domain'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'How the provider meets the security checklist the circle publishes for its class of product, such as hosting, a VPN, or a hardware device, from the reviewer\'s own testing or audit, in coarse steps because every contributed value is public: 100 meets it, 50 falls short in places, 0 does not meet it.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat a low score as a reason to check the provider against the checklist, not as a finding that its product is unsafe or that it broke its own terms.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted reviewer circle scored the same provider domain, under the profile\'s k namespace.',
    ],
    proofLimitations: [
      'It does not show the provider is secure, keeps to its own terms, or keeps no more data than it says: the score is the circle\'s opinion against its checklist.',
      'It does not say which checklist or which class of product the circle scored: that rests on the circle manifest\'s purpose and on the publisher the verifier names.',
      'It does not hide who scored from the provider where few reviewers tested it, or a low score from it at all: it knows its customers, and a reviewer who tested it as a customer is one of them.',
      'It does not set a signature aside for the provider\'s owners, staff, or anyone it pays: the subject is a domain, so the verifier cannot tell when one of them holds a ring key.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Show the score where people choose a provider, beside the checklist it was scored against and the provider\'s answer to it.',
    ],
    requiredControls: [
      subjectOpinionControl,
      {
        risk: 'A provider knows its customers, and a reviewer who tested it as a customer is one of them, so a score from the few reviewers who tested it points at those few, and it can match a low value to whichever of them reported a fault to it.',
        control: 'Publish a score only once well more reviewers have tested the provider than the threshold, and treat every value as visible to it: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      scorerKeyControl,
      widerRingControl,
      {
        risk: 'One publisher\'s score of a domain replaces its last one on relays, the proof does not say which checklist the circle used, and one ring that scores a domain twice gives each member the same key image in both, which ties their two scores together.',
        control: 'Name the class of product and the checklist in the circle manifest\'s purpose before anyone scores, score each class from a ring of its own, with keys used in that ring only, and publish its scores under a publisher key of its own, named in acceptedPublishers.',
      },
      {
        risk: 'The subject is a domain, so the verifier cannot tell when a ring key belongs to the provider\'s owners or staff, or to anyone it pays, and sets no signature aside.',
        control: 'Keep the owners and staff of a provider, and anyone it pays, out of the ring that scores it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'A domain can change hands, and a provider can sell under several brands, each with a domain of its own.',
        control: 'Pass canonicalDomainSubject the bare host the provider sells under, in its xn-- form where it is in another script, score each brand\'s domain as a subject of its own, and check over HTTPS that the domain is still the provider\'s before acting.',
      },
      stepsMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Applicants score how an investor, a funder, or a grant programme handled
 * their applications, by the domain it runs its programmes from, from one
 * ring formed for an association of applicants. The funder knows who applied
 * to it, and can turn a member's next application down.
 */
export const FUNDER_GRANT_PROGRAMME_REVIEW_PROFILE = profile({
  id: 'funder-grant-programme-review',
  title: 'Investors, funders, and grant programmes',
  group: 'Providers, places, and papers',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // A domain subject, as for NIP-05 and domain trust, so funders get a
  // namespace of their own. No kind in the NIPs registry names a funder: kind
  // 9041 is a goal set by whoever is raising money.
  subjectTagValue: '40008',
  subjectFormats: ['domain'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'How the funder handled the member\'s application against what it publishes about its criteria, its timing, and its terms, from the member\'s own application, in coarse steps because every contributed value is public: 100 as published, 50 late or in part, 0 not as published.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat the score as how the funder ran its process, not as a finding about any decision it made, or about anyone who works for it.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted applicants\' circle scored the same funder domain, under the profile\'s k namespace.',
    ],
    proofLimitations: [
      'It does not show the funder decided any application wrongly or broke its terms: the score is the circle\'s opinion of how it ran its process.',
      'It does not show the members who scored applied to the funder: that rests on the circle\'s rule that members score only funders they applied to.',
      'It does not tell apart programmes run from one domain: a score of the domain covers every programme the members applied to there.',
      'It does not hide who scored from the funder where few members applied, or a low score from it at all: it knows who applied, whom it turned down, and how it dealt with each of them.',
      'It does not set a signature aside for the funder\'s staff or assessors: the subject is a domain, so the verifier cannot tell when one of them holds a ring key.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Show the score where people decide whether to apply, beside the funder\'s answer to it and the programmes the members applied to.',
    ],
    requiredControls: [
      subjectOpinionControl,
      {
        risk: 'A funder knows who applied to it, whom it turned down, and how it dealt with each of them, and can turn a member\'s next application down, so a score from the few members who applied points at those few, and it can match a low value to an applicant it refused.',
        control: 'Collect a member\'s score only once the funder has decided the member\'s application, publish a score only once well more members have applied than the threshold, and treat every value as visible to the funder: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      scorerKeyControl,
      widerRingControl,
      {
        risk: 'One domain can run several programmes with their own criteria and terms, and a score of the domain reads as a score of all of them.',
        control: 'Score a programme on its own only where it runs on a host of its own, such as a subdomain; otherwise score the funder by the domain it runs its programmes from, and name the programmes the members applied to beside the score.',
      },
      {
        risk: 'The subject is a domain, so the verifier cannot tell when a ring key belongs to the funder\'s staff or assessors, and sets no signature aside.',
        control: 'Keep the funder\'s staff and assessors out of the ring that scores it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'A domain can change hands, and a funder can run programmes under several domains.',
        control: 'Pass canonicalDomainSubject the bare host the funder runs its programmes from, in its xn-- form where it is in another script, score each domain as a subject of its own, and check over HTTPS that the domain is still the funder\'s before acting.',
      },
      stepsMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * A local community group scores a venue open to the public against a
 * checklist it publishes, such as for safety or for access, by the NIP-73
 * geohash of the cell that holds the venue's main public entrance. A geohash
 * names a cell, not a venue, and a score shows that the group's members know
 * the place.
 */
export const VENUE_SAFETY_ACCESS_REVIEW_PROFILE = profile({
  id: 'venue-safety-access-review',
  title: 'Venues and places',
  group: 'Providers, places, and papers',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // The NIP-73 type for a geohash, which is what the subject is. No kind in
  // the NIPs registry names a venue. NIP-73 also names OpenStreetMap objects,
  // which name a mapped venue rather than a cell, but anyone can edit, merge,
  // or delete one, and many venues have none, so this profile scores the cell
  // from the circle's published list.
  subjectTagValue: 'geo',
  subjectFormats: ['geo'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'How the venue meets the checklist the circle publishes for it, such as for safety at night or for step-free access, from the member\'s own visits, in coarse steps because every contributed value is public: 100 meets it, 50 meets it in part, 0 does not meet it.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat a low score as a reason to check the venue against the checklist, not as a finding that it is unsafe or breaks the law.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted local circle scored the same geohash cell, under the NIP-73 geo type.',
    ],
    proofLimitations: [
      'It does not show the venue meets or fails the checklist: the score is the circle\'s opinion.',
      'It does not name a venue: a geohash names a cell, which can hold more than one venue and stays the same when the venue in it changes.',
      'It does not say which checklist the circle scored against: that rests on the circle manifest\'s purpose and on the publisher the verifier names.',
      'It does not hide that the circle\'s members know the place: a score from a local group shows that its members go there.',
      'It does not hide who scored from the venue where few members go there, or a low score from it at all: its staff can know its regulars and what each of them found.',
      'It does not set a signature aside for the venue\'s owners or staff: the subject is a cell, so the verifier cannot tell when one of them holds a ring key.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Show the score where people plan a visit, beside the checklist it was scored against, the venue the circle\'s list names for the cell, and the venue\'s answer to it.',
    ],
    requiredControls: [
      subjectOpinionControl,
      {
        risk: 'A geohash locates whatever is in its cell, so a score of a private home, or of a place whose location is kept from the public, such as a refuge, would locate the people there.',
        control: 'Score only a venue open to the public whose location is already public. Never score a private home, a place whose location is kept from the public, or anywhere else a score would locate a private person.',
      },
      {
        risk: 'A score from a local group shows that its members know the place, and a venue\'s staff can know its regulars and what each of them found, so a score from the few members who go there points at those few.',
        control: 'Score only venues where being known to go there puts no member at risk, publish a score only once well more members have visited the venue than the threshold, and treat every value as visible to the venue.',
      },
      scorerKeyControl,
      widerRingControl,
      {
        risk: 'A geohash names a cell, not a venue: two venues can share a cell, and members who work out a cell from where they stand can write different ones.',
        control: 'Publish, before anyone scores, the list of venues the circle scores, each with the precision 8 cell that holds its main public entrance. Give two listed venues that share a cell the precision 9 cells that hold their entrances, and score neither by cell where precision 9 does not separate them. Members take each subject from the list, never from their own position, and the verifier pins it as the expected subject.',
      },
      {
        risk: 'One publisher\'s score of a cell replaces its last one on relays, the proof does not say which checklist the circle used, and one ring that scores a cell twice gives each member the same key image in both, which ties their two scores together.',
        control: 'Name the checklist in the circle manifest\'s purpose before anyone scores, score each checklist from a ring of its own, with keys used in that ring only, and publish its scores under a publisher key of its own, named in acceptedPublishers.',
      },
      {
        risk: 'The subject is a cell, so the verifier cannot tell when a ring key belongs to the venue\'s owners or staff, and sets no signature aside.',
        control: 'Keep the owners and staff of a venue out of the ring that scores it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'A cell stays the same when the venue in it closes, moves, or changes hands, so an old score can be read as a score of whatever is there now.',
        control: 'Name the venue beside its cell in the circle\'s list, raise maxAgeSeconds only as far as the venue is likely to stay as it was scored, and score a new venue in the cell in a new round.',
      },
      stepsMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Members of a learned society, or an editorial board, score one version of a
 * research paper by its NIP-73 DOI. A DOI can name every version of a work or
 * one version, and the verifier cannot tell which. The authors can know who
 * in their field read the paper and who objects to it.
 */
export const RESEARCH_PAPER_REVIEW_PROFILE = profile({
  id: 'research-paper-review',
  title: 'Research papers',
  group: 'Providers, places, and papers',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // The NIP-73 type for a DOI, which is what the subject is. No kind in the
  // NIPs registry names a paper published outside Nostr.
  subjectTagValue: 'doi',
  subjectFormats: ['doi'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'How well one version of the paper supports its conclusions with its methods and evidence, under the review criteria the circle publishes, from the member\'s own reading, in coarse steps because every contributed value is public: 100 supports them, 50 supports them in part, 0 does not support them.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat the score as the circle\'s opinion of one version, not of another version, of its authors, or of where it was published, and not as a finding of misconduct.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted circle scored the same DOI, under the NIP-73 doi type.',
    ],
    proofLimitations: [
      'It does not show the paper is right or wrong, or that its authors did anything wrong: the score is the circle\'s opinion under its criteria.',
      'It does not show the DOI names one version: a DOI can name every version of a work, and the verifier cannot tell which kind it has.',
      'It does not follow a retraction, a correction, or a new version: the score stays a score of the version the members read.',
      'It does not hide who scored from an author where few members work in the paper\'s field, or a low score from an author who knows who in the field objects to the paper.',
      'It does not set a signature aside for an author: the subject is a DOI, so the verifier cannot tell when an author or anyone else with a conflict holds a ring key.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Show the score beside the version it is for, the circle\'s criteria, the version\'s current status with its registration agency, and the authors\' answer to it.',
    ],
    requiredControls: [
      subjectOpinionControl,
      {
        risk: 'A society knows its members and an editorial board is named, and the authors of a paper can know who in their field read it and who objects to it, so a score from the few members in its field points at those few, and a senior author can act against a junior one.',
        control: 'Publish a score only once well more members have read the paper than the threshold, and treat every value as visible to the authors: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      scorerKeyControl,
      widerRingControl,
      {
        risk: 'A DOI can name every version of a work, resolving to the latest, or one version, and the verifier cannot tell which, so a score of a DOI that names every version carries to versions the members never read.',
        control: 'Score only a DOI that names one version, such as the version DOI a repository registers beside a DOI for every version, and pin it as the expected subject.',
      },
      {
        risk: 'A paper can be retracted, corrected, or replaced by a new version after it is scored, and the score does not change; one ring that scores the same DOI again gives each member the same key image both times, which ties their two scores together.',
        control: 'Check the version\'s current status with its registration agency before showing a score, show a retraction or a correction in place of the score, treat a new version as a new subject that stays unscored until the circle scores it, and score a version again only in a new round, from a new ring.',
      },
      {
        risk: 'The subject is a DOI, so the verifier cannot tell when a ring key belongs to an author or to anyone else with a conflict, and sets no signature aside.',
        control: 'Form the ring for each round from members who declare no conflict with the papers scored in it, leaving the authors out. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      stepsMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * A ring key is a receipt, which anyone with power over the members of a
 * team, a panel, or a roster can demand to see. Nobody can check that a key
 * was destroyed, and a key derived from one the member keeps can be derived
 * again.
 */
const measurementKeyControl = {
  risk: 'A ring key is a receipt: it shows whether its holder took part and what they gave, so anyone with power over the members, such as whoever leads the team or runs the panel, can press each of them to show theirs. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
  control: 'Have each member take part with a fresh random key for each ring, not one derived from a key they keep, and destroy it once the values are collected. Destroying keys protects those who took part only while those who did not destroy theirs too, as a member who keeps one can clear themselves and narrow down the rest. Form a new ring for each pulse, round, session, or survey, name its circle in the deployment policy, and treat a demand to show a ring key as retaliation.',
}

/**
 * Answers signed together in one contribution are linked, so a pulse or a
 * survey gives each question a subject of its own. Kind 30385 carries one
 * score metric in any case.
 */
const oneQuestionControl = {
  risk: 'Answers signed together in one contribution are linked, and a set of answers is far more distinctive than one, so in a small ring it can single out its author.',
  control: 'Give each question a subject of its own, so that each answer is signed apart, under a key image that does not link it to the member\'s other answers, and collect each answer apart from the member\'s others.',
}

/**
 * One ring of a forecasting panel or an estimation session gives values for
 * several questions or items, each a subject of its own, so key images do not
 * link a member's values, but a collector that receives them together can.
 */
const separateValuesControl = {
  risk: 'One ring gives values for several questions or items, and a collector that receives a member\'s values together can link them, though their key images do not: a set of values is far more distinctive than one, so in a small ring it can single out its author.',
  control: 'Collect each value apart from the member\'s others, over a channel that does not show the sender or tie one value to the next.',
}

/**
 * A team answers the same few statements each month, such as on its morale,
 * on whether its members could raise a safety concern without fear, or on how
 * satisfied they are with their work, and the median of each statement's
 * answers is published. The team's lead knows its members, and often how
 * each of them feels.
 */
export const TEAM_PULSES_PROFILE = profile({
  id: 'team-pulses',
  title: 'Morale, safety-culture, and satisfaction pulses',
  group: 'Measurement and pulses',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // NIP-88's kind for a poll: a pulse puts the same statements to a team each
  // month. Here it is a nostr-veil profile namespace, not a NIP-73 type: NIP-73
  // has no type for a team's question and month.
  subjectTagValue: '1068',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'The member\'s agreement with one statement of the pulse the circle publishes, phrased so that agreeing is the better answer, such as that they could raise a safety concern without fear, in coarse steps because every contributed value is public: 100 agree, 50 neither agree nor disagree, 0 disagree. The published rank is the median of the answers.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the team, statement, and month the verifier asked about, and treat a low median as a reason to act on what the statement asks about, not to look for who answered low.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted team ring answered the same statement for the same month, and the published rank is the median of the answers they signed.',
    ],
    proofLimitations: [
      'It does not show how the team feels, or that the answers are candid: the median is the answers of the members who chose to answer.',
      'It does not hide who answered from the team\'s lead where few members answered, or a low answer from a lead who knows who is unhappy: coarse steps hide a value only from those who do not know the facts behind it.',
      'It does not link one member\'s answers across statements or months, so it cannot show whether the same members answered each month.',
      'It does not hide who answered when every member of the ring answers, or from a collector that knows who sent each answer.',
    ],
    recommendedActions: [
      'Show each statement\'s median beside its number of answers and the ring\'s size, read it as a trend from month to month, and act on what a low median points to, such as a safety concern, rather than on who might have given it.',
    ],
    requiredControls: [
      {
        risk: 'The identifier format accepts any string, so an answer for another team, statement, or month passes the format check, and members who work the month out from their own clocks can write different ones.',
        control: 'Build the subject as pulse:<team id>:<statement id>:<YYYY-MM>, with the month in UTC in which the pulse opens, publish each pulse\'s exact subjects before it opens for members to copy, and pin the one for the team, statement, and month the verifier asks about as the expected subject.',
      },
      oneQuestionControl,
      {
        risk: 'A low median reads as a concern only where agreeing is the better answer, and a statement reworded between pulses no longer asks the same thing.',
        control: 'Phrase each statement so that agreeing is the better answer, keep its wording, its id, and its steps the same from month to month, and give a reworded statement a new id.',
      },
      {
        risk: 'A team is small, and its lead knows each member and often how each of them feels, so a median over a few answers can be matched to their authors, and the lead can match a 0 to whoever it knows is unhappy.',
        control: 'Form the ring from the team\'s members without its lead, keep the lead out of the collector role, publish only once well more members have answered than the threshold, and treat every value as visible to the lead: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      {
        risk: 'A low median, such as on whether members could raise a safety concern, can lead to a hunt for whoever answered low, and the subject names the team.',
        control: 'Act on what a low median points to, not on who might have given it, keep the assertion on the organisation\'s own relay or hand it to the team, and publish it more widely only where the team decides to.',
      },
      measurementKeyControl,
      stepsMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * A panel of experts gives the probability that a question the panel
 * publishes resolves yes, in one or more rounds, and the median of each
 * round's probabilities is published. In a Delphi panel the experts see each
 * round's values before the next, and the method rests on their not knowing
 * whose value is whose.
 */
export const FORECASTING_DELPHI_PANELS_PROFILE = profile({
  id: 'forecasting-delphi-panels',
  title: 'Forecasting and Delphi panels',
  group: 'Measurement and pulses',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // No kind in the NIPs registry names a forecast, and NIP-73 has no type for
  // a question put to a panel by round, so the profile takes the next number
  // in nostr-veil's block from 40000.
  subjectTagValue: '40009',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'The expert\'s probability, in per cent, that the question resolves yes under the criteria the panel publishes with it, in coarse steps because every contributed value is public: 0 to 100 in steps of 10. The published rank is the median of the probabilities.',
      direction: 'application-defined',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the panel, question, and round the verifier asked about, and treat the median as the panel\'s judgement in that round, not as the chance that the event happens.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted panel ring gave a probability for the same question in the same round, and the published rank is the median of the probabilities they signed.',
    ],
    proofLimitations: [
      'It does not show how the question will resolve, or that the experts know: the median is the panel\'s judgement in that round.',
      'It does not show the experts reached their values independently: in a Delphi panel each expert has seen the last round\'s values, and experts can confer.',
      'It does not show whose probability was whose, so it cannot score one expert\'s record: only the panel\'s median can be checked against the outcome.',
      'It does not hide who answered from a convenor or a panel that knows how each expert sees the question, where few experts answered: coarse steps hide a value only from those who do not know the facts behind it.',
      'It does not hide who answered when every member of the ring answers, or from a collector that knows who sent each value.',
    ],
    recommendedActions: [
      'Show the median beside the question, its resolution criteria, the round, and the number of experts who answered, and check it against the outcome once the question resolves.',
    ],
    requiredControls: [
      {
        risk: 'The identifier format accepts any string, so a probability for another panel, question, or round passes the format check.',
        control: 'Build the subject as forecast:<panel id>:<question id>:r<round>, with the round counted from 1, publish each round\'s exact subjects before it opens for experts to copy, and pin the one for the panel, question, and round the verifier asks about as the expected subject.',
      },
      {
        risk: 'The proof does not say what a question asks or how it resolves, and a question reworded between rounds no longer asks the same thing.',
        control: 'Publish each question with its resolution criteria and its date before the first round, keep its wording and its id the same through every round, and give a reworded question a new id.',
      },
      {
        risk: 'In a Delphi panel the experts see the last round\'s values before they revise, and every value is public, so a value that moves between rounds can point to whoever is known to have changed their view, and the last round\'s median can draw values towards it.',
        control: 'Give each round a subject and a ring of its own, with keys used in that ring only, show experts the last round\'s values and median and nothing that ties a value to an expert, and read values that come together over the rounds as agreement within the panel, not as evidence that the median is right.',
      },
      {
        risk: 'Delphi panels often ask for reasons with each value, and an expert\'s wording, or a source only they would cite, can show who wrote it.',
        control: 'Keep reasons out of the assertion. Where the panel shares reasons between rounds, collect them apart from the values, take out what can name their author, and share them without the values they came with.',
      },
      {
        risk: 'A panel is small and usually named, and its convenor and its members can know how each expert sees a question, so a probability from the few who answered can be matched to its author.',
        control: 'Publish a round only once well more experts have answered than the threshold, and treat every value as visible to the convenor and to the panel: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      separateValuesControl,
      {
        risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or a probability between the steps such as 37, can single out its author, and shows whoever told an expert which value to give whether they gave it.',
        control: 'Refuse a contribution that carries any metric but rank, or any rank that is not a multiple of 10, when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
      },
      measurementKeyControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * A team estimates the size of an item of work, every member at once so that
 * no estimate anchors the others, and the median of each round's estimates is
 * published without the proof showing who gave which. The team's lead and its
 * members can know how each of them tends to estimate.
 */
export const ESTIMATION_ROUNDS_PROFILE = profile({
  id: 'estimation-rounds',
  title: 'Estimation rounds',
  group: 'Measurement and pulses',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // NIP-34's kind for an issue, an item of work as the subject is. Here it is
  // a nostr-veil profile namespace, not a NIP-73 type: NIP-73 has no type for
  // an item on a team's backlog.
  subjectTagValue: '1621',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'The member\'s estimate of the item\'s size in points, on the deck the profile fixes, in coarse steps because every contributed value is public: 0, 1, 2, 3, 5, 8, 13, 20, 40, or 100. The published rank is the median of the estimates.',
      direction: 'application-defined',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the team, item, and round the verifier asked about, and treat the median as the team\'s estimate in that round, not as a commitment or a measure of anyone\'s work.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted team ring estimated the same item in the same round, and the published rank is the median of the estimates they signed.',
    ],
    proofLimitations: [
      'It does not show the item is the size the median says, or that the estimates were made before anyone saw another: holding them back until the round closes is the collector\'s promise.',
      'It does not let the team ask whoever gave the highest or the lowest estimate why, unless they choose to say.',
      'It does not hide who estimated from a lead or a team that knows how each member tends to estimate, where few members estimated: coarse steps hide a value only from those who do not know the facts behind it.',
      'It does not hide who estimated when every member of the ring estimates, or from a collector that knows who sent each estimate.',
    ],
    recommendedActions: [
      'Use the median to plan the work, beside the spread of the round\'s estimates, and estimate again in a new round where they spread widely.',
    ],
    requiredControls: [
      {
        risk: 'The identifier format accepts any string, so an estimate for another team, item, or round passes the format check.',
        control: 'Build the subject as estimate:<team id>:<item id>:r<round>, with the item\'s id in lower case and the round counted from 1, publish each round\'s exact subjects before it opens for members to copy, and pin the one for the team, item, and round the verifier asks about as the expected subject.',
      },
      {
        risk: 'Estimates are meant to be given before anyone sees another, and the collector sees each one as it arrives, so holding them back until the round closes is the collector\'s promise, not the proof\'s.',
        control: 'Choose a collector the team trusts, show no estimate before the round closes, and publish the round\'s estimates together once it does.',
      },
      {
        risk: 'The proof does not show who gave the highest or the lowest estimate, so the team cannot ask them to explain it unless they choose to, and a round whose estimates spread widely is where that matters most.',
        control: 'Discuss a wide spread as a team, let anyone who wants to explain an estimate do so, and estimate again in a new round, under a new subject, rather than ask who gave which value.',
      },
      {
        risk: 'A team is small, and its lead and its members can know how each of them tends to estimate, so an estimate from the few who gave one can be matched to its author.',
        control: 'Publish a round only once well more members have estimated than the threshold, and treat every value as visible to the lead and the team: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      separateValuesControl,
      {
        risk: 'An estimate can be read as a commitment, or used to judge whoever does the work, and the subject names the team and the item.',
        control: 'Use the median to plan, not to set deadlines or to judge members, and keep the assertion on the team\'s own relay.',
      },
      {
        risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or an estimate off the deck such as 6, can single out its author, and shows whoever told a member which value to give whether they gave it.',
        control: 'Refuse a contribution that carries any metric but rank, or any rank but 0, 1, 2, 3, 5, 8, 13, 20, 40, or 100, when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
      },
      measurementKeyControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Teammates score how each of the others contributed to the team's work in a
 * bonus round, by the fresh key each teammate enrolled in the round's ring, so
 * the teammate scored is a member of the ring that scores them. A score is one
 * input to whoever decides bonuses, and personal data about the teammate.
 */
export const PEER_BONUS_SCORES_PROFILE = profile({
  id: 'peer-bonus-scores',
  title: 'Peer bonus scores',
  group: 'Measurement and pulses',
  status: 'supported',
  kind: NIP85_KINDS.USER,
  subjectTag: 'p',
  subjectFormats: ['pubkey'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'How the teammate contributed to the team\'s work in the bonus round, from the member\'s own work with them, in coarse steps because every contributed value is public: 100 well beyond their part, 50 their part, 0 short of their part.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat a score as the team\'s opinion of how a teammate contributed in the round, one input to a bonus decision that hears the teammate, not a finding about their work.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted team ring scored the same teammate\'s round key, with one signature set aside from the count where that key is a ring member, as it may be the teammate\'s own.',
    ],
    proofLimitations: [
      'It does not show how the teammate worked: the score is the opinion of the members who scored them.',
      'It does not require the round key to be in the ring: the profile reports whether it is, and passes a score about a key outside the ring with nothing set aside.',
      'It does not work with `rejectSubjectInRing` on a bare `verifyProof`: the teammate is a ring member by design, so that option turns away every peer bonus score.',
      'It does not keep a score the teammate gave themselves out of the median: the set-aside keeps such a signature out of the count only, and the builders refuse one only in a client that has not been modified.',
      'It does not limit how a member spreads scores across teammates: a key image stops a second score of one teammate in a round, not a member giving every friend 100 and every rival 0.',
      'It does not tie the round key to a person: that rests on the curator\'s list of which key is whose.',
      'It does not hide who scored from a teammate who knows how each member worked with them, where few members scored them, or from a collector that receives a member\'s scores together.',
      'It does not hide who scored when every member of the ring but the teammate scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Read the score beside the team\'s own record of the round, in a bonus process that hears the teammate, and never decide a bonus on the score alone.',
    ],
    requiredControls: [
      roleOpinionControl,
      {
        risk: 'Each teammate is scored by the round key they enrolled in the ring, so the teammate is a ring member and may sign about themselves: the builders refuse that, but a modified client can make such a signature. The profile reports whether the subject is a ring member, and passes a score about a key outside the ring with nothing set aside.',
        control: 'Check that proof.subjectInRing is true, and verify through the profile, which then sets one signature aside, so a score needs one signer more than the threshold, and the ring at least three members more than the threshold, so that one member besides the teammate has not scored. The set-aside keeps such a signature out of the count, not out of the median.',
      },
      {
        risk: 'A key image stops a member scoring one teammate twice in a round, not giving every friend 100 and every rival 0: nothing limits how a member spreads scores across teammates, and members can agree to lift one another.',
        control: 'Publish a teammate\'s score only once well more teammates than the threshold have scored them, so that a few cannot set the median, and decide bonuses in a process that reads each score beside the team\'s own record of the round, never on the score alone.',
      },
      {
        risk: 'The proof names a teammate only by the round key they enrolled: it does not tie the key to a person, and a list that does, if it leaks, ties every score to a person.',
        control: 'Have a curator the team trusts admit one fresh round key for each teammate and keep the list of which key is whose, shared only with the team, so that members can score the right key, and with whoever decides bonuses. Name a teammate by their round key only, never by a name or a key they use elsewhere.',
      },
      {
        risk: 'A member never scores their own round key, so a batch of one member\'s scores narrows its sender to the keys it leaves out, and one that covers every key but one names them.',
        control: 'Collect each score on its own, over a channel that does not show the sender or tie one score to the next, and keep no record of which scores arrived together.',
      },
      {
        risk: 'Teammates know how they worked with one another, so a score from the few who worked with a teammate points at those few, and the teammate can match a low value to whoever it knows was unhappy with its work.',
        control: 'Have members score only the teammates they worked with in the round, publish a score only once well more teammates have scored than the threshold, and treat every value as visible to the teammate and to the team\'s lead.',
      },
      measurementKeyControl,
      stepsMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Members of a roster, such as an association, a union branch, or a society,
 * respond to a survey the circle publishes, and the median of each question's
 * responses is published with the number of responses. Each question is a
 * subject of its own, so the key image keeps one response per member to each
 * question. Whoever keeps the roster knows its members.
 */
export const MEMBER_SURVEYS_PROFILE = profile({
  id: 'member-surveys',
  title: 'Member surveys',
  group: 'Measurement and pulses',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // NIP-73 has no type for a question of a survey. NIP-88's poll kind is the
  // team pulse profile's namespace, whose subjects overlap these, and its poll
  // response kind names a response rather than a question, so the profile
  // takes the next number in nostr-veil's block from 40000.
  subjectTagValue: '40010',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'The member\'s response to one question of the survey, on the five-step scale the circle publishes with the question, such as from strongly agree to strongly disagree, in coarse steps because every contributed value is public: 100, 75, 50, 25, or 0. The published rank is the median of the responses.',
      direction: 'application-defined',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the roster, survey, and question the verifier asked about, and treat the median as the roster\'s response to one question, not as a decision or a vote.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted roster ring responded to the same question of the same survey, each once, and the published rank is the median of the responses they signed.',
    ],
    proofLimitations: [
      'It does not show what the roster thinks: the median is the responses of the members who chose to respond, and a member who did not respond is not counted either way.',
      'It does not keep one response per member across a survey: each question is a subject of its own, so the key image keeps one response per member to each question, and a member can respond to some questions and not others.',
      'It does not relate one member\'s responses to each other, so the survey cannot be broken down by any other response.',
      'It does not hide who responded from whoever keeps the roster, where few members responded to a question: coarse steps hide a value only from those who do not know the facts behind it.',
      'It does not hide who responded when every member of the ring responds, or from a collector that knows who sent each response.',
    ],
    recommendedActions: [
      'Show each question\'s median beside its number of responses out of the ring\'s size, with the question and its scale as published.',
    ],
    requiredControls: [
      {
        risk: 'The identifier format accepts any string, so a response for another roster, survey, or question passes the format check.',
        control: 'Build the subject as survey:<roster id>:<survey id>:<question id>, give each survey an id of its own, publish the survey\'s exact subjects before it opens for members to copy, and pin the one for the roster, survey, and question the verifier asks about as the expected subject.',
      },
      oneQuestionControl,
      {
        risk: 'A member can send a second response to a question, which the key image shows the collector came from the member who sent the first, though not who that is, and a contribution signs no time, so a response sent again can arrive after a later one.',
        control: 'Keep the first response for each key image and refuse any later one, so that a response sent again cannot replace another: aggregation refuses two contributions with one key image, so one must go. A member cannot change a response once the collector holds it.',
      },
      {
        risk: 'Each question\'s number of responses is public, and whoever keeps the roster knows its members and often how each of them sees a question, so a response to a question few members answered can be matched to its author.',
        control: 'Show each question\'s responses out of the ring\'s size, publish a question\'s median only once well more members have responded to it than the threshold, and treat every value as visible to whoever keeps the roster: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      {
        risk: 'The event grows with the roster\'s size times the responses, and relays cap event size, so a large roster that responds in full cannot publish one event.',
        control: 'Size the roster to the event limit of the relays in use, and do not promise a count that one event cannot carry.',
      },
      {
        risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or a rank between the steps such as 37, can single out its author, and shows whoever told a member which value to give whether they gave it.',
        control: 'Refuse a contribution that carries any metric but rank, or any rank but 0, 25, 50, 75, or 100, when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
      },
      measurementKeyControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * The liveness and canary profiles count, for each period or each call, the
 * members of a ring who signed its subject. An attestation, a check-in, a
 * renewal, or a call can only say yes, so each signer contributes exactly 1
 * and the published sum equals the count of distinct signers. A contribution
 * signs no time, so a periodic subject ends with a value published only once
 * the period opens.
 */
const openingValueControl = {
  risk: 'Where a period\'s subject is known in advance, a member, or a script holding their key, can sign a later period\'s subject ahead of time: a contribution signs no time, so the count would not show that its signers signed during the period.',
  control: 'End each period\'s subject with an opening value: 32 lower-case hex characters the curator draws at random and publishes, signed by its key, only once the period opens, where anyone can read it. Members copy the whole subject from that announcement and cannot sign it before the curator releases the value, so a count shows that its signers signed after the period opened only as far as the curator kept the value back. A verifier pins the subject with the value from the curator\'s announcement for that period.',
}

/**
 * A ring key is a receipt of which periods its holder signed, and of which
 * they did not. Who needs cover differs between the profiles: on a canary or
 * a renewal it is the member who stayed silent. So the control names neither.
 */
const periodKeyControl = {
  risk: 'A ring key is a receipt: whoever holds a member\'s key can tell from the key images which periods its holder signed and which they did not, and a member who keeps one can show either. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
  control: 'Have each member enrol, before a run of periods opens, a fresh random key for each period, not one derived from a key they keep, so that, within the run, enrolling is not itself a check-in. Publish each period\'s ring before the run opens, accept only the ring formed for the period in hand, and have members destroy each key once its period\'s count is published. Destroying keys protects members only while every member destroys theirs, as a member who keeps one can show whether they signed, which narrows down the rest. Where a member\'s key is seized or leaks, form a new run of rings, as the member holds the rest of the run\'s keys.',
}

/** The period in the subject, the window, and the pinned publisher decide together what a count means. */
const periodFreshnessControl = {
  risk: 'Under the profile\'s 300-second window a count goes stale five minutes after the created_at its publisher sets, and a NIP-40 expiration bounds its life only while the publisher is pinned, as the circle does not sign the tag.',
  control: 'Publish in the schedule when each period\'s count is due, a time after it is published, and pin the subject of the latest period whose count is due, so that an earlier period\'s count never stands for this one. Raise maxAgeSeconds in the deployment policy to how long a period\'s count should stand, until the next one is due, set its NIP-40 expiration to that time, and name the publisher in acceptedPublishers, so that no other key can publish the count again with a new created_at, without its expiration, or with signatures left out. Read a stale count as no count.',
}

/** What a collector of check-ins must not keep. */
const periodCollectionControl = {
  risk: 'A collector that sees who sends each signature knows who signed and when, a signature sent from a member\'s own network, or at the time they always sign, can show who sent it, and whoever sees who fetches the opening value sees who is taking part.',
  control: 'Collect signatures over a channel that does not show the sender, have members fetch the opening value over one that does not show the reader, keep no record of senders, network addresses, or arrival times, have members sign at varied times while the period is open, and publish the period\'s count once, after signing closes, not as each signature arrives.',
}

/** Every signature carries one response per ring member, so a ring and its signers must fit one event. */
const countSizeControl = {
  risk: 'Every signature carries one response per ring member, so the event grows with the size of the ring times the signers, and relays cap event size.',
  control: 'Size the ring to the event limit of the relays in use, and do not promise a count that one event cannot carry.',
}

/** Each periodic count is exactly 1 per signer, and the profiles list no other metric. */
const periodMetricControl = {
  risk: 'Every contributed value is public, so a second metric in a contribution can single out its author.',
  control: 'Refuse a contribution that carries any metric but rank when collecting. The profile bounds rank to exactly 1 and requires it of every signer, and the profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
}

/**
 * Staff who would know of an order of the kind a canary names, such as a
 * demand for users' data that comes with a bar on saying so, each attest each
 * month that they know of none, and the count is published. A verifier reads
 * the canary as alive while the latest month's count meets the deployment's
 * threshold, and as tripped otherwise. Whoever serves an order knows whom it
 * served.
 */
export const THRESHOLD_WARRANT_CANARIES_PROFILE = profile({
  id: 'threshold-warrant-canaries',
  title: 'Threshold warrant canaries',
  group: 'Liveness and canaries',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // No kind in the NIPs registry names a warrant canary, and NIP-73 has no
  // type for an organisation's attestations by month, so the profile takes the
  // next number in nostr-veil's block from 40000.
  subjectTagValue: '40011',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of attestations, so the profile pins sum and bounds each attestation to exactly 1
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Count of attestations for the month: a member who would know of an order of the kind the canary names, and knows of none, contributes exactly 1, and the sum is the number of distinct members who attested. A member who knows of one, or is away, does not sign. Bounded to 0-100 by rank validation, so suited to small rings.',
      direction: 'count',
      contribution: yesOnly,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Read the canary as tripped when the count for the latest month whose count is due falls short of the deployment\'s threshold, is stale, or is missing, and treat a tripped canary as a reason to ask, not as evidence that an order was served.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted ring attested for the same organisation and month, and the published count matches their attestations.',
      'Each attestation is exactly 1, so the published count equals the number of distinct members who attested.',
    ],
    proofLimitations: [
      'It does not show that no order was served: it shows only what members signed, and whoever serves an order can make a member attest anyway, or watch them attest.',
      'It does not trip when one member stops attesting unless the deployment\'s threshold equals the size of the ring.',
      'It does not show which member stopped attesting, but a count below the size of the ring shows that someone did, and anyone who knows who was away can point at them.',
      'It does not show that a person attested: anyone or anything holding a member\'s key can sign with it.',
      'It does not hide who stopped attesting from a collector that knows who sent each attestation, or from whoever holds a member\'s key.',
      'It does not speak for the days after its attestations closed: an order served then first shows when the next month\'s count is due.',
    ],
    recommendedActions: [
      'Show the canary as alive only while the latest month\'s count meets the threshold recorded for that month, say when the next count is due, and treat a short, stale, or missing count, or a changed ring, as a reason to ask the organisation, not as a finding.',
    ],
    requiredControls: [
      {
        risk: 'The identifier format accepts any string, so an attestation for another organisation or month passes the format check.',
        control: 'Build the subject as canary:<organisation id>:<YYYY-MM>:<opening value>, with the UTC month in which members attest, and pin the one for the organisation and month the verifier asks about as the expected subject.',
      },
      {
        risk: 'A canary that one member\'s silence cannot trip is not a canary for that member: under a threshold below the size of the ring, a member who stops attesting leaves the count above it.',
        control: 'Set minDistinctSigners in the deployment policy to the size of the ring, so that any one member who stops attesting trips the canary. A member who is away, ill, or has lost their key then trips it too, so read a trip as a reason to ask. A threshold below the size of the ring trips only once enough members stop to take the count below it, so it is a canary only for an order that many of them learn of.',
      },
      {
        risk: 'Whoever serves an order knows whom it served, and can make a member keep attesting, or watch them attest: a ring signature hides which member signed, not whether a member was made to sign.',
        control: 'Read a live canary as what members signed, not as evidence that no order was served, and do not rely on it where members can be made to sign or to show their keys. Whether a canary may lawfully be kept up, or let lapse, once an order is served depends on the law that applies to the organisation and its staff.',
      },
      {
        risk: 'The ring lists every member\'s key, and a month\'s ring or threshold can change after the run\'s schedule is published.',
        control: 'Form the ring from the staff who would know of an order of the kind the canary names, publish who curates it rather than who is on it, and publish each month\'s ring and threshold before the run of months opens. Record each month\'s circle id and threshold from that schedule when it is published, and read any change to them as a trip to ask about, whatever reason is given, a new run of rings included.',
      },
      {
        risk: 'A count shows how many members attested, not who, but a count below the size of the ring shows that some did not, and in a small ring, or to anyone who knows who was away, a shortfall points at a member.',
        control: 'Use as many of the staff who would know as can attest each month: a member who stops attesting hides only among the ring. Publish a short count only where the circle accepts that it shows how many stopped; publishing nothing below the threshold trips the canary just the same.',
      },
      openingValueControl,
      periodKeyControl,
      periodFreshnessControl,
      periodCollectionControl,
      periodMetricControl,
      countSizeControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Trustees of an arrangement that needs a number of them to act, such as the
 * holders of shares of a key or of a sealed archive, each confirm every week
 * that they can still be reached, and the count is published. The arrangement
 * trips when the count falls below the number it needs, and whoever it names
 * then acts.
 */
export const DEAD_MAN_QUORUMS_PROFILE = profile({
  id: 'dead-man-quorums',
  title: 'Dead-man quorums',
  group: 'Liveness and canaries',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // No kind in the NIPs registry names a check-in by the trustees of an
  // arrangement, and NIP-73 has no type for one by week, so the profile takes
  // the next number in nostr-veil's block from 40000.
  subjectTagValue: '40012',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of check-ins, so the profile pins sum and bounds each check-in to exactly 1
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Count of check-ins for the week: a trustee who confirms they can still be reached contributes exactly 1, and the sum is the number of distinct trustees who checked in. A trustee who does not check in is not counted. Bounded to 0-100 by rank validation, so suited to small sets of trustees.',
      direction: 'count',
      contribution: yesOnly,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Read the arrangement as tripped when the count for the latest week whose count is due falls below the deployment\'s threshold, is stale, or is missing, and check with the trustees by another route before acting on a trip.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted trustee ring checked in for the same arrangement and week, and the published count matches their check-ins.',
      'Each check-in is exactly 1, so the published count equals the number of distinct trustees who checked in.',
    ],
    proofLimitations: [
      'It does not show that the trustees are free to act: whoever holds a trustee can make them check in, or stop them.',
      'It does not show that a person checked in: anyone or anything holding a trustee\'s key, such as a script, can sign with it.',
      'It does not show which trustees checked in, so whoever acts on a trip must reach every trustee to find who can still act.',
      'It does not hide who checked in from a collector that knows who sent each check-in, or once trustees come forward to act.',
    ],
    recommendedActions: [
      'Have whoever the arrangement names watch each week\'s count, check with the trustees when it falls below the threshold, and act under the arrangement\'s own rules, such as by sharing a key again among the trustees who can still be reached.',
    ],
    requiredControls: [
      {
        risk: 'The identifier format accepts any string, so a check-in for another arrangement or week passes the format check.',
        control: 'Build the subject as deadman:<arrangement id>:<YYYY-Www>:<opening value>, with the ISO week in UTC, and pin the one for the arrangement and week the verifier asks about as the expected subject.',
      },
      {
        risk: 'At the bare number of trustees the arrangement needs to act, it trips only once fewer than that can be reached, when it may already be unable to act, and at the number of trustees it has, any one trustee who is away trips it.',
        control: 'Set minDistinctSigners in the deployment policy to one more than the number of trustees the arrangement needs to act, and keep it below the number of trustees, so that one trustee who is away does not trip it. It then trips while those who can still be reached can act, as long as no more than one trustee is lost between two counts; set it higher for warning of more.',
      },
      {
        risk: 'Whoever holds a trustee can make them check in, keeping the arrangement from tripping, or stop them, tripping it: a ring signature hides which trustee signed, not whether they were made to sign.',
        control: 'Read a count as what trustees signed, not as evidence that they are free, and check with the trustees by another route before acting on a trip.',
      },
      {
        risk: 'A trustee who leaves their key with a script, or with a device that signs on its own, keeps checking in after they can no longer be reached.',
        control: 'Have each trustee sign by hand, from a device that asks them each time, and treat a key left to sign on its own as a breach of the arrangement.',
      },
      {
        risk: 'Trustees who act on a trip must come forward, and the count does not show which of them can.',
        control: 'Name in the arrangement who acts on a trip, how the trustees are reached, and what acting shows about them.',
      },
      {
        risk: 'A count below the number of trustees shows that some did not check in, and to anyone who knows who was away, or unwell, a shortfall points at them, while a count equal to it shows that every trustee did.',
        control: 'Keep more trustees than the arrangement needs, and read the count as trustees out of the size of the ring, never trustee by trustee.',
      },
      openingValueControl,
      periodKeyControl,
      periodFreshnessControl,
      periodCollectionControl,
      periodMetricControl,
      countSizeControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Members of a roster, such as the members of a circle a curator runs, check
 * in each month, and the count shows how many of the members enrolled for the
 * run are still active, without a log of who checked in. The ring is formed
 * for liveness only, so the count says nothing about the keys members hold in
 * any other circle.
 */
export const CIRCLE_LIVENESS_PROFILE = profile({
  id: 'circle-liveness',
  title: 'Circle liveness',
  group: 'Liveness and canaries',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // No kind in the NIPs registry names a roster's check-ins. The roster is a
  // nostr-veil circle, not a NIP-29 group or a NIP-43 relay membership, whose
  // member lists name who belongs, not who is active. NIP-73 has no type for
  // check-ins by month, so the profile takes the next number in nostr-veil's
  // block from 40000.
  subjectTagValue: '40013',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of check-ins, so the profile pins sum and bounds each check-in to exactly 1
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Count of check-ins for the month: a member enrolled in the run who signs the month\'s subject contributes exactly 1, and the sum is the number of distinct members who checked in. A member who is away, has lost their key, or has left does not sign. Bounded to 0-100 by rank validation, so suited to small rosters.',
      direction: 'count',
      contribution: yesOnly,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Read the count as how many of the members enrolled for the run checked in for the month, not as what they did, and a month with no count as unknown, not as one with nobody active.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted ring checked in for the same roster and month, and the published count matches their check-ins.',
      'Each check-in is exactly 1, so the published count equals the number of distinct members who checked in.',
    ],
    proofLimitations: [
      'It does not show what members did, only that their keys signed the month\'s subject: anyone or anything holding a member\'s key can sign with it.',
      'It does not show that members still hold their keys in any other circle: the ring is formed for liveness only.',
      'It does not show which members checked in, or link one member\'s check-ins across months.',
      'It does not keep the number of active members from anyone who reads it, and a low count narrows who could have signed the roster\'s other proofs that month.',
      'It does not hide who checked in when every member of the ring does, or from a collector that knows who sent each check-in.',
    ],
    recommendedActions: [
      'Read each month\'s count against the size of the ring, as a trend, and form the roster\'s circles again, or wind them down, when too few members remain active for them to give cover.',
    ],
    requiredControls: [
      {
        risk: 'The identifier format accepts any string, so a check-in for another roster or month passes the format check.',
        control: 'Build the subject as liveness:<roster id>:<YYYY-MM>:<opening value>, with the UTC month in which members check in, and pin the one for the roster and month the verifier asks about as the expected subject.',
      },
      {
        risk: 'A proof does not say which profile it was made for, so the circle gives it its meaning, and a ring drawn each month from those who enrol counts who enrolled, not who is active.',
        control: 'Form the ring for liveness only, from member keys that no other circle uses, which every member of the roster enrols for the run before it opens, so that a member who goes quiet stays in the ring. Name the publisher in acceptedPublishers, and read the count as how many of the members enrolled for the run checked in.',
      },
      {
        risk: 'A low count tells anyone who reads it how few members are active, which narrows who could have signed the roster\'s other proofs that month.',
        control: 'Where the roster\'s other proofs rely on the cover of every member, keep the count within the roster, and publish it more widely only where the roster decides to.',
      },
      {
        risk: 'A count below the size of the ring shows that some members did not check in, and to anyone who knows who was away, a shortfall points at them, while a count equal to the size of the ring shows that every member checked in.',
        control: 'Keep the ring well above the threshold, read the count as members out of the size of the ring, and draw no conclusion about any one member from it.',
      },
      openingValueControl,
      periodKeyControl,
      periodFreshnessControl,
      periodCollectionControl,
      periodMetricControl,
      countSizeControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Members of a body, such as a board, renew each quarter their confidence in
 * a mandate, such as the chair's, and the count is published. Confidence
 * lapses unless enough members renew it. A member who withdraws confidence
 * does not sign, so withdrawal and absence read the same. The body is small,
 * and its members know one another.
 */
export const CONFIDENCE_RENEWALS_PROFILE = profile({
  id: 'confidence-renewals',
  title: 'Confidence renewals',
  group: 'Liveness and canaries',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // NIP-73 has no type for a renewal of a mandate by quarter. NIP-88's poll
  // kind is the namespace of the team pulse profile, whose subjects overlap
  // these, and its poll response kind names a response rather than a mandate,
  // so the profile takes the next number in nostr-veil's block from 40000.
  subjectTagValue: '40014',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of renewals, so the profile pins sum and bounds each renewal to exactly 1
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Count of renewals of the mandate for the quarter: a member of the body who renews their confidence contributes exactly 1, and the sum is the number of distinct members who renewed. A member who withdraws confidence, abstains, or is away does not sign, so the count cannot tell them apart. Bounded to 0-100 by rank validation, so suited to small bodies.',
      direction: 'count',
      contribution: yesOnly,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Read confidence in the mandate as lapsed when the count for the latest quarter whose count is due falls below the body\'s threshold, is stale, or is missing, and follow the body\'s own procedure from there, not the count alone.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted ring renewed their confidence in the same mandate for the same quarter, and the published count matches their renewals.',
      'Each renewal is exactly 1, so the published count equals the number of distinct members who renewed.',
    ],
    proofLimitations: [
      'It does not show how many members withdrew confidence: a member who withdraws it, abstains, or is away does not sign.',
      'It does not hide who did not renew from members of a small body who know one another\'s views, or who was away.',
      'It does not set a signature aside for whoever holds the mandate: the subject is an identifier, so the verifier cannot tell when they hold a ring key.',
      'It is not receipt-free: a member can show whether they renewed, and whoever holds the mandate can press them to.',
      'It does not hide who renewed when every member of the ring does, or from a collector that knows who sent each renewal.',
    ],
    recommendedActions: [
      'Read each quarter\'s count against the body\'s own rule and the size of the ring, and where confidence lapses, follow the body\'s own procedure, such as a recorded vote, rather than act on the count alone.',
    ],
    requiredControls: [
      {
        risk: 'The identifier format accepts any string, so a renewal for another body, mandate, or quarter passes the format check.',
        control: 'Build the subject as confidence:<body id>:<mandate id>:<YYYY-Qn>:<opening value>, with the UTC quarter, name the mandate by its office, never by a person, and pin the one for the body, mandate, and quarter the verifier asks about as the expected subject.',
      },
      {
        risk: 'A count of renewals cannot carry a vote against, so a member who withdraws confidence and one who is away read the same, and the count cannot show how many withdrew.',
        control: 'Use the profile for a mandate that lapses unless enough members renew it. For a vote with ayes and noes, use a tally of ballots of 0 or 1, which works today while its profile is still to come, and which shows how many voted against, so that in a small body it points harder at those who did.',
      },
      {
        risk: 'Under the profile\'s threshold of three, a count far below the body\'s own rule still verifies, and under a threshold equal to the size of the ring, any one member\'s silence ends the mandate.',
        control: 'Set minDistinctSigners in the deployment policy to the body\'s own rule, such as a majority of its members, and keep it below the size of the ring, so that no one member\'s silence ends the mandate.',
      },
      {
        risk: 'A body is small and its members know one another, so a count one short of the body shows that one member did not renew, and members who know who is unhappy, or who was away, can point at them, while a count equal to the size of the ring shows that every member renewed.',
        control: 'Publish the count within the body, or on its own relay, read it against the body\'s rule rather than member by member, and treat every shortfall as visible to whoever holds the mandate.',
      },
      {
        risk: 'Whoever holds the mandate may sit on the body, and the verifier cannot tell when they hold a ring key, so they could renew their own mandate.',
        control: 'Form the ring from the body\'s members without whoever holds the mandate. Where they may hold a ring key, raise minDistinctSigners by one.',
      },
      {
        risk: 'Whoever holds the mandate can press members to renew, or to show their keys, and a ring key shows whether its holder renewed.',
        control: 'Treat a demand to show a ring key, or to say whether one renewed, as pressure under the body\'s own conduct rules, and do not rely on the count where members can be made to show their keys.',
      },
      openingValueControl,
      periodKeyControl,
      periodFreshnessControl,
      periodCollectionControl,
      periodMetricControl,
      countSizeControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Members of a security council call a pause on a named system, and a pause
 * guard that the system's operator runs pauses it once enough distinct
 * members have called. Each call is a subject of its own, named by the system
 * and the minute it opened. Whoever is hurt by a pause may go after whoever
 * called it.
 */
export const EMERGENCY_PAUSE_CALLS_PROFILE = profile({
  id: 'emergency-pause-calls',
  title: 'Emergency pause calls',
  group: 'Liveness and canaries',
  status: 'supported',
  kind: NIP85_KINDS.IDENTIFIER,
  subjectTag: 'k',
  // No kind in the NIPs registry names a call to pause a system, and NIP-73
  // has no type for one, so the profile takes the next number in nostr-veil's
  // block from 40000.
  subjectTagValue: '40015',
  subjectFormats: ['identifier'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of calls, so the profile pins sum and bounds each call to exactly 1
  aggregate: 'sum',
  metrics: [
    {
      name: 'reaction_cnt',
      meaning: 'Count of calls to pause the system: a member of the council who calls the pause contributes exactly 1, and the sum is the number of distinct members who called it. It is a count, not a score. The collector holds the calls and publishes only once the count reaches the threshold.',
      direction: 'count',
      contribution: oneFlag,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Pause only on a call that verifies under the deployment policy and opened within the pause guard\'s window, act on each call once, and have the operator review every pause.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct members of the accepted council ring called a pause on the same system in the same call, and the published count matches their calls.',
      'Each call is exactly 1, so the published count equals the number of distinct members who called the pause.',
    ],
    proofLimitations: [
      'It does not show that the pause is needed: as few members as the threshold can call one in error, or together.',
      'It does not hide which members called from anyone who knows which members could be reached when the call opened: the cover holds only among the members who could have signed.',
      'It does not hide who called from a collector that knows who sent each call, and a count published the moment it reaches the threshold shows when the last of them called.',
      'It does not show that a person called: anyone or anything holding a member\'s key can sign with it, and whoever holds a member can make them call, or stop them.',
      'It does not lift a pause: that is for the operator.',
      'It does not show when the members called: a call can be signed for a later minute ahead of time, and the guard acts on it once that minute is in its window.',
      'It does not hide who opened a call from anyone who reads the council\'s channel, where the opener announces it.',
    ],
    recommendedActions: [
      'Have the pause guard pause the system on a call that passes its checks, tell the operator at once, and lift the pause only after the operator\'s review.',
    ],
    requiredControls: [
      {
        risk: 'The identifier format accepts any string, and calls add up only where every member signs the same subject.',
        control: 'Build the subject as pause:<system id>:<the UTC minute the call opens, as YYYYMMDDTHHMMZ>. The member who opens a call announces its exact subject to the council over the council\'s own channel, and members who agree copy it.',
      },
      {
        risk: 'The pause guard cannot know a call\'s subject before the call opens, and the signatures are public, so an old call can be published again.',
        control: 'Have the guard read the subject from the d tag, check that it names the guard\'s own system and a minute in the guard\'s window, such as the last 30 minutes by its clock, allowing 60 seconds ahead for clocks that differ, and that the minute is written as the UTC minute it names, refuse a call it has already acted on, keeping that record through restarts for the window and 60 seconds more, and only then verify the assertion with that subject pinned as the expected subject, the council\'s circle accepted, and the collector named in acceptedPublishers.',
      },
      {
        risk: 'Under a low threshold, a member who errs, or whoever holds a stolen key, needs few others to pause the system, and under one equal to the size of the council, any one member\'s silence, or one member who cannot be reached, stops every call.',
        control: 'Set minDistinctSigners in the deployment policy above the number of members who could err or be taken together, and below the number who can be reached at short notice, so that one member\'s silence does not stop a call the threshold of others make.',
      },
      {
        risk: 'The created_at the guard reads is the collector\'s, and the ring signatures carry no time.',
        control: 'Keep the profile\'s 300-second window, so that the guard acts only on a call published in the last five minutes, check the call\'s minute against the guard\'s own clock, and name the collector in acceptedPublishers so that no other key can publish a call.',
      },
      {
        risk: 'Whoever is hurt by a pause may go after whoever called it, and the council\'s cover holds only among the members who could have signed when the call opened.',
        control: 'Keep the council well above the threshold, collect calls over a channel that does not show the sender, keep no record of senders, network addresses, or arrival times, and publish nothing until the count reaches the threshold.',
      },
      {
        risk: 'A ring key is a receipt: whoever holds a member\'s key can tell from the key images which calls they made. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
        control: 'Give the council fresh random keys used in its ring only, not derived from keys members keep, form a new ring after each call the guard acts on and whenever a member leaves, and have members destroy the old keys. Destroying keys protects those who called only while those who did not destroy theirs too, as a member who keeps one can clear themselves and narrow down the rest.',
      },
      {
        risk: 'A call made in error, or by members acting together, pauses the system as surely as a sound one.',
        control: 'Make a pause cheap to reverse, have the operator review each pause and lift it when no cause is found, and watch how often calls are made: key images do not link one member\'s calls to one another.',
      },
      {
        risk: 'Every contributed value is public, so a second metric in a contribution can single out its author.',
        control: 'Refuse a contribution that carries any metric but reaction_cnt when collecting. The profile bounds reaction_cnt to exactly 1 and requires it of every signer, and the profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
      },
      countSizeControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * The judging and assessment profiles: judges, markers, reviewers, and
 * referees score or stand behind a piece of work, or a person, from a panel
 * that is small and often known, so whoever knows it, and how each member
 * sees the work, can match a value to its author.
 */
const panelKnownControl = {
  risk: 'A panel of judges, markers, or referees is small and often published, so a median over a few scores can be matched to its authors by anyone who knows the panel.',
  control: 'Publish a score only once well more members have scored than the threshold, and treat every value as visible to whoever knows the panel: coarse steps hide a value only from those who do not know the facts behind it.',
}

/** The ring hides which member scored, so a recusal is a record kept outside the proof. */
const conflictControl = {
  risk: 'The ring hides which member gave which score, a member with a conflict of interest included, so the proof cannot show that a member recused.',
  control: 'Have each member declare their conflicts before scoring opens and score no subject they declared a conflict with, and record each recusal outside the proof. Where a recusal must be shown, form that subject\'s ring without the member, from keys used in that ring only.',
}

/** A score of a piece of work can read as a judgement of whoever made it. */
const workOpinionControl = {
  risk: 'A score of an entry or a submission can read as a judgement of whoever made it, and is personal data where that is an identifiable person.',
  control: 'Present the score as the panel\'s opinion, not a finding. Keep the evidence behind it and any appeal in a governed process, publish on public relays only where that process decides to, and give whoever made the work a route to respond.',
}

/** Five coarse steps, which the collector holds each score to, as the bound checks only the range. */
const fiveStepMetricControl = {
  risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or a rank between the steps such as 37, can single out its author, and shows whoever told a member which value to give whether they gave it.',
  control: 'Refuse a contribution that carries any metric but rank, or any rank but 0, 25, 50, 75, or 100, when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
}

/**
 * The judges of a contest, such as a hackathon, score each entry in a round
 * under the criteria the contest publishes, by the id of an event the
 * organiser publishes for the entry when the round's judging opens, and the
 * median is published. Contests often take a trimmed mean, which drops the
 * highest and lowest scores. That is a custom aggregate each verifier needs
 * as code. The profile pins the median, which depends on the middle scores
 * after sorting. One judge can move it by changing which scores sit in the middle.
 */
export const COMPETITION_HACKATHON_ENTRIES_PROFILE = profile({
  id: 'competition-hackathon-entries',
  title: 'Competition and hackathon entries',
  group: 'Judging and assessment',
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
      meaning: 'The judge\'s score of the entry under the criteria the contest publishes, in coarse steps because every contributed value is public: 100 outstanding, 75 strong, 50 sound, 25 weak, 0 does not meet the criteria. The published rank is the median of the scores.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the round\'s event for the entry the verifier asked about, and treat the median as the panel\'s opinion of the entry in that round, not as a finding about whoever made it.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted judging panel scored the same round event for an entry, and the published rank is the median of the scores they signed.',
    ],
    proofLimitations: [
      'It does not show the entry is good, or the result fair: the median is the opinion of the judges who scored it.',
      'It does not show that a judge with a conflict of interest stayed out: the ring hides which judge gave which score.',
      'It does not show that the judges scored after judging opened, or that they read the entry: a contribution signs no time, so that rests on the organiser keeping the round\'s event back until then.',
      'It does not hide who scored from an entrant who knows the panel and how each judge sees its work, where few judges scored: coarse steps hide a value only from those who do not know the facts behind it.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Rank entries by their medians beside the number of judges who scored each, publish the criteria and the declared conflicts, and settle ties and appeals by the contest\'s own rules.',
    ],
    requiredControls: [
      {
        risk: 'An entry\'s own event id is known from the moment it is posted, and a contribution signs no time, so a judge could sign a score before judging opens.',
        control: 'Have the organiser publish, when a round\'s judging opens, one event for each entry in the round, holding the entry\'s own event id or the hash of its files, which each entrant can check, and a value drawn at random, so that nobody can know the event\'s id before then. Judges score that event. That the organiser kept it back until judging opened is the organiser\'s promise.',
      },
      {
        risk: 'The subject is an event id, so a score of another entry, or of another round\'s event for the same entry, passes the format check.',
        control: 'Pin the id of the round\'s event for the entry the verifier asks about as the expected subject, and judge each round under a new event and a new ring.',
      },
      panelKnownControl,
      conflictControl,
      {
        risk: 'Entrants and sponsors can lobby or retaliate against a judge they can tie to a score, and a judge\'s notes can show who wrote them.',
        control: 'Publish the panel and the criteria, not which judge scored which entry, and keep the judges\' notes out of the assertion.',
      },
      separateValuesControl,
      workOpinionControl,
      scorerKeyControl,
      fiveStepMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Markers mark each submission to an assessment, by the id of an event the
 * school publishes for it, under a candidate number with no name, when a
 * round of marking opens, and the median is published. Double marking has
 * two markers, below the threshold of three, so at least three mark each
 * submission: a staff panel, or a group of a cohort marking other groups'
 * work. A mark is personal data about the student.
 */
export const BLIND_MARKING_PEER_ASSESSMENT_PROFILE = profile({
  id: 'blind-marking-peer-assessment',
  title: 'Blind marking and peer assessment',
  group: 'Judging and assessment',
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
      meaning: 'The band the submission falls in under the marking scheme the course publishes, from the marker\'s own reading, in coarse steps because every contributed value is public: 100 excellent, 75 good, 50 satisfactory, 25 weak, 0 fail. The published rank is the median of the marks.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Reject an assertion whose subject is not the marking event for the submission and round the verifier asked about, and treat the median as the markers\' opinion, one input to the mark the examining board confirms.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the accepted marking ring marked the same marking event, and the published rank is the median of the marks they signed.',
    ],
    proofLimitations: [
      'It does not show the mark is right, or that the markers marked independently: the median is the opinion of the markers who marked.',
      'It does not show which marker gave which mark, so a marker cannot be asked to explain their own mark unless they choose to say.',
      'It does not show that a marker with a conflict of interest stayed out, that no student marked their own work, or that markers did not agree to lift one another\'s friends: that rests on how rings are formed and submissions shared out.',
      'It does not hide who marked from a student or a module leader who knows the markers and how each marks, where few marked: coarse steps hide a value only from those who do not know the facts behind it.',
      'It does not hide who marked when every member of the ring marks, or from a collector that knows who sent each mark.',
    ],
    recommendedActions: [
      'Hand each median and its number of marks to the examining board with the marking scheme, moderate a sample as the course\'s rules require, and confirm marks there, never on the median alone.',
    ],
    requiredControls: [
      {
        risk: 'Double marking has two markers, below the profile\'s threshold of three, and each of two markers can read the other\'s mark from the pair.',
        control: 'Have at least three markers mark each submission, which is half as much marking again as double marking, and settle a wide spread by marking again in a new round, not by asking who gave which mark.',
      },
      {
        risk: 'The subject is an event id, so a mark of another submission, or of another round\'s event for the same submission, passes the format check.',
        control: 'Have the school publish, when a round of marking opens, one event for each submission, holding its candidate number, the hash of the submitted file, and a value drawn at random, so that nobody can know its id before then. Markers mark that event, a verifier pins it as the expected subject, and each round of marking has a new event and a new ring.',
      },
      {
        risk: 'A marker who learns whose submission it is no longer marks blind, and a name in the marking event or the file shows it.',
        control: 'Put only the candidate number in the marking event, keep the list of whose number is whose with the school, out of the markers\' reach, and take names out of the files.',
      },
      {
        risk: 'In peer assessment the markers are the cohort, so a student could mark their own submission, and the verifier cannot tell, as the subject is an event.',
        control: 'Split the cohort into groups, form a ring of fresh keys for each group, and give each group only other groups\' submissions to mark, so that no student is in the ring that marks their own work.',
      },
      {
        risk: 'A key image stops a marker marking one submission twice, not marking every friend\'s submission high, and markers can agree to lift one another.',
        control: 'Share submissions out at random among the markers of a ring, keep the share-out from the students until marks are confirmed, and moderate a sample.',
      },
      panelKnownControl,
      conflictControl,
      separateValuesControl,
      workOpinionControl,
      scorerKeyControl,
      fiveStepMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * A reviewer on a programme committee or an editorial board signs their
 * report on a paper with the ring of the round's reviewer pool, so readers
 * can check that it came from the pool. The proof leaves the signing key
 * anonymous within the pool. The count is the number of pool keys that
 * stand behind the report: one for a
 * report a reviewer writes alone, more for one the paper's reviewers write
 * together.
 */
export const REFEREE_REPORTS_REVIEWER_POOL_PROFILE = profile({
  id: 'referee-reports-reviewer-pool',
  title: 'Referee reports with a proven reviewer pool',
  group: 'Judging and assessment',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of pool keys, so the profile pins sum and bounds each signature to exactly 1
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Count of pool keys that stand behind the report: a reviewer who wrote it, alone or with others, contributes exactly 1, and the sum is the number of distinct pool keys that signed. Bounded to 0-100 by rank validation.',
      direction: 'count',
      contribution: yesOnly,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat the proof as showing that keys of the round\'s reviewer pool signed the report, not who wrote it, that its writers had the paper, or that the report is right.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct keys of the accepted reviewer pool signed the same report event, and the published count matches their signatures.',
      'Each signature is exactly 1, so the published count equals the number of distinct pool keys that signed.',
    ],
    proofLimitations: [
      'It does not show who wrote the report, that its writer had the paper, or that the report is right: any key of the pool can sign any report.',
      'It does not hide the writer from the chair, who assigned the paper and received the report, or from anyone who knows which reviewers had the paper: the ring hides them only among the pool.',
      'It does not show that a reviewer with a conflict of interest stayed out: the ring hides which key signed.',
      'It does not hide a writer whose wording, expertise, or sources point to them, and a reviewer who did not sign a report can prove it.',
      'It does not hide who signed from a collector that knows who sent each signature.',
    ],
    recommendedActions: [
      'Publish each report beside its count and the pool it came from, as its writers\' opinion of the paper, and keep decisions, responses, and appeals in the venue\'s own process.',
    ],
    requiredControls: [
      {
        risk: 'The proof names the report only by its event id, while readers are shown its text.',
        control: 'Fetch the report event, check that its id is the subject and its signature is valid, check that it names the paper and the round, and show readers that event, not a copy or an edited version.',
      },
      {
        risk: 'A report a reviewer writes alone carries one signature, below the profile\'s threshold of three, and one signature is one pool key\'s word.',
        control: 'Set minDistinctSigners to 1 for a report the chair assigned to one reviewer and keep three for joint reports. Choose the threshold before checking the proof and show it beside each report.',
      },
      {
        risk: 'The chair assigns papers and receives reports, so it knows who wrote each one, and anyone who knows which reviewers had a paper can narrow its reports to those few.',
        control: 'Form the ring from the whole pool for the round, not from a paper\'s reviewers, and keep paper assignments within the committee.',
      },
      {
        risk: 'The ring hides which pool key signed, a reviewer with a conflict of interest included, so the proof cannot show that a conflicted reviewer stayed out, and any key of the pool can sign any report.',
        control: 'Take conflict declarations before assigning papers, assign no paper to a reviewer with a declared conflict, and publish only reports the chair received from a paper\'s assigned reviewers, under a key named in acceptedPublishers.',
      },
      {
        risk: 'A report\'s wording, expertise, and sources can point to its writer whatever the ring hides, and a paper\'s authors can retaliate against a writer they identify.',
        control: 'Have reviewers keep names, citations of their own work, and phrases they are known for out of a report, and publish reports only after the venue\'s decision.',
      },
      {
        risk: 'A ring key is a receipt: a reviewer who did not sign a report can prove it, and a key seized later shows which reports it signed, so whoever can press every reviewer in the pool can find who signed. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
        control: 'Have each reviewer enrol a fresh random key for the round\'s pool, not one derived from a key they keep, form a new pool ring for each round, and have reviewers destroy their keys once the round\'s reports are published. Destroying keys protects those who signed only while those who did not destroy theirs too, as a member who keeps one can clear themselves and narrow down the rest. Do not rely on the proof where reviewers can be made to show their keys.',
      },
      {
        risk: 'One ring signs many reports in a round, and a collector that receives a reviewer\'s signatures together, or sees who sends each, can link them.',
        control: 'Collect signatures through the chair, which already knows who wrote each report, over a channel no one else can watch, and keep no record of them outside the review system.',
      },
      {
        risk: 'A report is its writers\' opinion of a paper and can read as a judgement of its authors, who are identifiable people.',
        control: 'Present a report as its writers\' opinion, not a finding, publish it with the venue\'s decision and the authors\' response where the venue takes one, and keep appeals in the venue\'s own process.',
      },
      periodMetricControl,
      countSizeControl,
      {
        risk: 'Under the profile\'s 300-second window a report\'s count goes stale five minutes after its created_at, and a NIP-40 expiration bounds its life only while the publisher is pinned, as the circle does not sign the tag.',
        control: 'Raise maxAgeSeconds in the deployment policy to how long a report should stand, such as while the review is open to readers, and name the chair\'s publishing key in acceptedPublishers.',
      },
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Referees a candidate nominated score the candidate for a prospective
 * employer, by the candidate's own key, from a ring formed for that check of
 * fresh keys the referees enrol, with the candidate's key outside it. The
 * candidate knows every referee in the ring, so the proof hides only which of
 * them gave which value.
 */
export const REFERENCE_CHECKS_PROFILE = profile({
  id: 'reference-checks',
  title: 'Reference checks',
  group: 'Judging and assessment',
  status: 'supported',
  kind: NIP85_KINDS.USER,
  subjectTag: 'p',
  subjectFormats: ['pubkey'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  metrics: [
    {
      name: 'rank',
      meaning: 'Whether the referee, from their own work with the candidate, would recommend the candidate for the role the check names, in coarse steps because every contributed value is public: 100 would recommend, 50 would with reservations, 0 would not. The published rank is the median of the scores.',
      direction: 'higher-is-better',
      contribution: roleScore,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat the median as the opinion of referees the candidate chose, for one role, one input to a hiring decision that hears the candidate, not a finding about them.',
  ],
  ...safety({
    proofClaims: [
      'A threshold of distinct members of the ring formed for the check scored the same candidate key, with one signature set aside from the count where that key is a ring member, as it may be the candidate\'s own.',
    ],
    proofLimitations: [
      'It does not show how the candidate works: the score is the opinion of referees the candidate chose.',
      'It does not show the referees are different people who worked with the candidate: that rests on the employer\'s checks before it took their keys.',
      'It does not hide from the candidate who could have scored: the candidate nominated every referee in the ring, so a value hides only among them, and a candidate who knows which referee had cause to give it can match it.',
      'It does not set a signature aside for a ring key the candidate holds under another name: the verifier looks for the candidate\'s own key in the ring, and cannot tell which fresh key is whose.',
      'It does not hide who scored when every referee scores, or from a collector that knows who sent each score.',
    ],
    recommendedActions: [
      'Read the median beside the number of referees who scored, hear the candidate before acting on a low value, and never decide on the score alone.',
    ],
    requiredControls: [
      roleOpinionControl,
      {
        risk: 'The candidate nominated every referee in the ring, so a value hides only among those it named, the count shows how many of them scored, and a candidate who knows which referee had cause to give a low value can match it.',
        control: 'Ask for at least five referees, as with three each value hides among only three people the candidate chose, and read a score only once at least four have scored.',
      },
      panelKnownControl,
      {
        risk: 'The candidate chooses the referees, so it can nominate friends, or keys it holds itself under other names, and the verifier sets no signature aside for a fresh key the candidate holds.',
        control: 'Have the employer, not the candidate, reach each referee through an organisation where they worked with the candidate, ask how each knows the candidate, check that each is a different person, and take each referee\'s fresh key from the referee.',
      },
      {
        risk: 'The profile reports whether the candidate\'s own key is in the ring, and sets one signature aside where it is, as it may be the candidate\'s own.',
        control: 'Keep the candidate\'s key out of the ring, check that proof.subjectInRing is false, and treat a check whose ring holds the candidate\'s key as formed wrongly.',
      },
      subjectRingControl,
      scorerKeyControl,
      {
        risk: 'A score of a candidate\'s key is personal data that could follow them to every later employer, and a publisher\'s next check of the same candidate replaces its last one on relays.',
        control: 'Hand each check\'s assertion to the employer that asked for it over a private channel rather than a public relay, and keep it with the hiring decision it was for.',
      },
      stepsMetricControl,
      roleFreshnessControl,
      publicRingControl,
      rolesOwnCircleControl,
    ],
  }),
})

/**
 * Entrants to a contest, a blind audition, or a bounty programme stand behind
 * their own submissions with a ring of the entrants' fresh keys, so that each
 * submission is judged without its author's name. The circle carries a scope
 * of the contest's own, so an author who keeps their ring key can later claim
 * a submission with a second signature on the same subject, from a ring of
 * that key and the key they claim under, whose key image matches the first.
 */
export const CLAIMABLE_ANONYMOUS_ENTRIES_PROFILE = profile({
  id: 'claimable-anonymous-entries',
  title: 'Anonymous entries, claimable later',
  group: 'Judging and assessment',
  status: 'supported',
  kind: NIP85_KINDS.EVENT,
  subjectTag: 'e',
  subjectFormats: ['event'],
  proofVersion: 'v2',
  minDistinctSigners: 3,
  maxAgeSeconds: 300,
  // A count of entrant keys, so the profile pins sum and bounds each signature to exactly 1
  aggregate: 'sum',
  metrics: [
    {
      name: 'rank',
      meaning: 'Count of entrant keys that stand behind the submission: each entrant who made it contributes exactly 1, and the sum is the number of distinct entrant keys that signed, one for a solo entry. Bounded to 0-100 by rank validation.',
      direction: 'count',
      contribution: yesOnly,
    },
  ],
  failurePolicy: [
    ...commonFailurePolicy,
    'Treat an entry as signed by keys of the entrants\' ring, not by a named author, and a claim as the holder of one of those keys naming another key, not as proof of who made the work.',
  ],
  ...safety({
    proofClaims: [
      'At least the threshold of distinct keys of the accepted entrants\' ring signed the same submission event, and the published count matches their signatures.',
      'Each signature is exactly 1, so the published count equals the number of distinct entrant keys that signed.',
    ],
    proofLimitations: [
      'It does not show who made the work: a claim shows that a ring key which signed the entry named another key, and an entrant can sign, and claim, work that someone else made.',
      'It does not hold an entrant to one entry: a key image stops one key signing a submission twice, not signing several.',
      'It does not hide the author from anyone who can make the entrants show their keys: the author can be made to claim, and an entrant who did not sign can prove it.',
      'It does not let anyone claim without the ring key: a lost key can never claim, and whoever holds the key can claim in the author\'s place.',
      'Where two claims of the same entry and key image name different keys, the contest resolves the dispute. The publisher sets its claim\'s created_at.',
      'It does not hide the author from a collector that knows who sent the submission or its signature, or from the work\'s own wording, metadata, or timing.',
    ],
    recommendedActions: [
      'Judge each entry without its author\'s name, show it as from the entrants\' ring, and give credit or a prize only on a claim that passes the claim check, under the contest\'s own rules.',
    ],
    requiredControls: [
      {
        risk: 'The proof names the submission only by its event id, while the judges are shown its content.',
        control: 'Post each submission under a throwaway key, fetch the submission event, check that its id is the subject and its signature is valid, and show the judges that event, not a copy.',
      },
      {
        risk: 'A claim can be checked only against an entry signed under the contest\'s scope, and the deployment policy does not check the scope.',
        control: 'Form the entrants\' circle with a scope used for this contest only, aggregate with that circle, which refuses a contribution signed under any other, and check that an entry\'s veil-scope is the contest\'s before accepting it.',
      },
      {
        risk: 'A claim ties an entry to its claimant only where its one signature was made with a ring key that signed the entry, and the claimant published it.',
        control: 'Accept a claim only where it verifies with proof v2, the sum aggregate, and the profile\'s bound, names the entry\'s kind and subject under the contest\'s scope, has a ring of exactly two keys, one from the entry\'s ring and the other the key that published the claim, which is not in the entry\'s ring, and carries one signature, whose key image the entry holds.',
      },
      {
        risk: 'A claim is a choice the author makes, and anyone who can press the author can make them claim, or make an entrant who did not sign prove it, while a lost ring key can never claim.',
        control: 'Never require a claim, do not rely on an entry\'s cover where entrants can be made to show their keys, and tell entrants before they enter that a lost ring key can never claim.',
      },
      {
        risk: 'A ring key is a receipt: whoever holds an entrant\'s key can show which entries it signed, or that it signed none, and an author must keep theirs to claim. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
        control: 'Have each entrant sign with a fresh random key enrolled for the contest only, not one derived from a key they keep. An entrant who will never claim can destroy theirs once judging closes, which protects them only while the others do too, as an entrant who keeps one can clear themselves and narrow down the rest. An author who keeps theirs to claim later keeps a receipt that anyone who seizes it, or can press them, can use, so guard it as a signing key.',
      },
      {
        risk: 'Whoever holds a ring key can claim its entries, so a shared or stolen key can name someone else for the same entry and key image.',
        control: 'Group valid claims by the accepted entry\'s id and the key image. Resolve different named keys in the same group under the contest\'s rules. Co-authors can claim separately with different key images.',
      },
      {
        risk: 'A claim reveals the entry-signing ring key that named the claimant. Claim information can help people with other knowledge identify authors of unclaimed work.',
        control: 'Keep the ring well wider than the expected claims. Publish who entered only where entrants accept that claims can reveal more when combined with other information.',
      },
      {
        risk: 'A solo entry carries one signature, below the profile\'s threshold of three.',
        control: 'Set minDistinctSigners to 1 for submissions eligible to be solo under the contest rules before checking the proof. Show the threshold beside the entry. One signature establishes that one ring key signed.',
      },
      {
        risk: 'A key image stops one key signing a submission twice, not signing several, so nothing in the proof holds an entrant to one entry.',
        control: 'Where the rules allow one entry each, check it outside the proof, such as when prizes are claimed, and do not read the number of entries as the number of entrants.',
      },
      {
        risk: 'A collector that sees who sends a submission or a signature knows who entered it, and the work\'s wording, metadata, or timing can name its author.',
        control: 'Take submissions and signatures over a channel that does not show the sender, keep no record of senders, network addresses, or arrival times, and take names and metadata out of the work.',
      },
      periodMetricControl,
      countSizeControl,
      {
        risk: 'Under the profile\'s 300-second window an entry goes stale five minutes after its created_at, while judging, and any claim, come later.',
        control: 'Raise maxAgeSeconds in the deployment policy to cover judging, name the organiser\'s key in acceptedPublishers, keep a copy of each entry as accepted, and check a later claim against that copy.',
      },
      rolesOwnCircleControl,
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
  MISCONDUCT_REPORTS_THRESHOLD_PROFILE,
  SCAM_PAYEE_FLAGS_PROFILE,
  HAZARD_NEAR_MISS_REPORTS_PROFILE,
  COUNTERFEIT_PRODUCT_SAFETY_REPORTS_PROFILE,
  CENSORSHIP_OUTAGE_SIGHTINGS_PROFILE,
  PETITIONS_OPEN_LETTERS_PROFILE,
  CO_SIGNED_ADVISORIES_STATEMENTS_PROFILE,
  LEAK_AUTHENTICATION_PROFILE,
  MULTI_SOURCE_CONFIRMATION_PROFILE,
  FIELD_INCIDENT_CONFIRMATIONS_PROFILE,
  CLASSIFIED_LISTING_REVIEW_PROFILE,
  JOB_BOUNTY_CLIENT_REPUTATION_PROFILE,
  MODERATED_COMMUNITY_REVIEW_PROFILE,
  WIKI_ENTRY_FORK_REVIEW_PROFILE,
  PROTOCOL_PROPOSAL_REVIEW_PROFILE,
  RELAY_PROBE_COMMITTEES_PROFILE,
  EVALUATOR_PANELS_PROFILE,
  AGENT_FLEET_FLAGS_PROFILE,
  VEHICLE_SENSOR_HAZARD_REPORTS_PROFILE,
  THREAT_INTEL_SIGHTINGS_PROFILE,
  COMMUNITY_MODERATOR_REVIEW_PROFILE,
  EMPLOYER_STAFF_REVIEW_PROFILE,
  LETTING_AGENT_CONTRACTOR_REVIEW_PROFILE,
  COURSE_RUN_REVIEW_PROFILE,
  EVENT_TALK_REVIEW_PROFILE,
  EXCHANGE_CUSTODIAN_REVIEW_PROFILE,
  HARDWARE_HOSTING_VPN_PROVIDER_REVIEW_PROFILE,
  FUNDER_GRANT_PROGRAMME_REVIEW_PROFILE,
  VENUE_SAFETY_ACCESS_REVIEW_PROFILE,
  RESEARCH_PAPER_REVIEW_PROFILE,
  TEAM_PULSES_PROFILE,
  FORECASTING_DELPHI_PANELS_PROFILE,
  ESTIMATION_ROUNDS_PROFILE,
  PEER_BONUS_SCORES_PROFILE,
  MEMBER_SURVEYS_PROFILE,
  THRESHOLD_WARRANT_CANARIES_PROFILE,
  DEAD_MAN_QUORUMS_PROFILE,
  CIRCLE_LIVENESS_PROFILE,
  CONFIDENCE_RENEWALS_PROFILE,
  EMERGENCY_PAUSE_CALLS_PROFILE,
  COMPETITION_HACKATHON_ENTRIES_PROFILE,
  BLIND_MARKING_PEER_ASSESSMENT_PROFILE,
  REFEREE_REPORTS_REVIEWER_POOL_PROFILE,
  REFERENCE_CHECKS_PROFILE,
  CLAIMABLE_ANONYMOUS_ENTRIES_PROFILE,
  COALITION_HEAD_COUNTS_PROFILE,
  SHARDED_COUNTS_PROFILE,
  ROLLING_ROSTERS_PROFILE,
] as const satisfies readonly UseCaseProfile[]

export const USE_CASE_PROFILE_BY_ID = Object.freeze(
  Object.fromEntries(USE_CASE_PROFILES.map(profile => [profile.id, profile])),
) as Readonly<Record<string, UseCaseProfile | undefined>>

export function getUseCaseProfile(id: string): UseCaseProfile | undefined {
  return field(USE_CASE_PROFILE_BY_ID, id) as UseCaseProfile | undefined
}
