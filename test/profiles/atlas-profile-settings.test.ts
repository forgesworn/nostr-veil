import { describe, expect, it } from 'vitest'
import { NIP85_KINDS, USE_CASE_PROFILES, getUseCaseProfile } from '../../src/index.js'

const EXACTLY_ONE = { min: 1, max: 1, integer: true, required: true }
const SCORE = [{ name: 'rank', direction: 'higher-is-better' }]

// What a verifier relies on, for each profile added with the Nostr services
// and software supply chain use cases. Changing any of these changes what a
// published proof means to the profile, so it should fail here first.
const SETTINGS = [
  { id: 'ecash-mint-reliability', kind: 30385, subjectTag: 'k', subjectTagValue: '38172', subjectFormats: ['service'], aggregate: 'median', metrics: SCORE },
  { id: 'lightning-service-providers-wallet-backends', kind: 30385, subjectTag: 'k', subjectTagValue: '13194', subjectFormats: ['service'], aggregate: 'median', metrics: SCORE },
  { id: 'dvm-paid-api-reputation', kind: 30382, subjectTag: 'p', subjectFormats: ['pubkey'], aggregate: 'median', metrics: SCORE },
  { id: 'client-app-nip89-handler-review', kind: 30384, subjectTag: 'a', subjectFormats: ['address'], aggregate: 'median', metrics: SCORE },
  { id: 'mcp-agent-tool-skill-review', kind: 30385, subjectTag: 'k', subjectTagValue: '40000', subjectFormats: ['package', 'package-digest', 'git', 'service'], aggregate: 'median', metrics: SCORE },
  { id: 'reproducible-build-confirmations', kind: 30385, subjectTag: 'k', subjectTagValue: '40001', subjectFormats: ['package-digest'], aggregate: 'sum', metrics: [{ name: 'rank', direction: 'count', contribution: EXACTLY_ONE }] },
  { id: 'vulnerability-confirmation-before-disclosure', kind: 30383, subjectTag: 'e', subjectFormats: ['event'], aggregate: 'median', metrics: SCORE },
  { id: 'release-merge-signoff-quorums', kind: 30385, subjectTag: 'k', subjectTagValue: '40002', subjectFormats: ['git'], aggregate: 'sum', metrics: [{ name: 'rank', direction: 'count', contribution: EXACTLY_ONE }] },
  { id: 'model-dataset-firmware-review', kind: 30383, subjectTag: 'e', subjectFormats: ['event'], aggregate: 'median', metrics: SCORE },
  { id: 'maintainer-key-concerns', kind: 30382, subjectTag: 'p', subjectFormats: ['pubkey'], aggregate: 'sum', metrics: [{ name: 'reports_cnt_recd', direction: 'count', contribution: EXACTLY_ONE }] },
]

// The built-in profiles from before the k rule (0.48.0). Their published proofs
// keep the namespaces they were made under.
const PROFILES_BEFORE_THE_RULE = new Set([
  'user-reputation-abuse-reporting', 'privacy-preserving-onboarding', 'ai-agent-trust', 'source-corroboration',
  'event-claim-verification', 'article-research-review', 'relay-service-reputation', 'nip05-domain-service-provider-trust',
  'verifier-issuer-legitimacy', 'list-labeler-moderation-list-reputation', 'release-package-maintainer-reputation',
  'vendor-marketplace-signals', 'federated-moderation', 'grant-funding-proposal-review',
  'anonymous-credential-attestation-cosigning', 'relay-community-admission', 'anonymous-group-decisions',
])

describe('atlas profile settings', () => {
  it.each(SETTINGS)('$id keeps its kind, subject, aggregate and metrics', expected => {
    const profile = getUseCaseProfile(expected.id)
    if (profile === undefined) throw new Error(`no profile ${expected.id}`)
    expect({
      id: profile.id,
      kind: profile.kind,
      subjectTag: profile.subjectTag,
      subjectTagValue: profile.subjectTagValue ?? null,
      subjectFormats: profile.subjectFormats,
      aggregate: profile.aggregate,
      metrics: profile.metrics.map(({ name, direction, contribution }) =>
        contribution === undefined ? { name, direction } : { name, direction, contribution }),
    }).toStrictEqual({ ...expected, subjectTagValue: expected.subjectTagValue ?? null })
  })

  it('gives each newer identifier profile a k of its own where its subject formats overlap another\'s', () => {
    const identifier = USE_CASE_PROFILES.filter(profile => profile.kind === NIP85_KINDS.IDENTIFIER)
    const shared: string[] = []
    identifier.forEach((first, index) => {
      for (const second of identifier.slice(index + 1)) {
        if (PROFILES_BEFORE_THE_RULE.has(first.id) && PROFILES_BEFORE_THE_RULE.has(second.id)) continue
        // An identifier subject can be anything, so it overlaps every format
        const overlap = first.subjectFormats.some(format => format === 'identifier' || second.subjectFormats.includes(format))
          || second.subjectFormats.includes('identifier')
        if (overlap && first.subjectTagValue === second.subjectTagValue) shared.push(`${first.id} ${second.id}`)
      }
    })
    expect(shared).toStrictEqual([])
  })

  it.each(SETTINGS)('$id asks for proof v2, three signers and a 300-second window', ({ id }) => {
    const profile = getUseCaseProfile(id)
    expect([profile?.proofVersion, profile?.minDistinctSigners, profile?.maxAgeSeconds]).toStrictEqual(['v2', 3, 300])
  })
})
