import { describe, expect, it } from 'vitest'
import { defaultMembers, memberIndex } from '../../examples/use-cases/_shared.js'
import { assertion as mintAssertion } from '../../examples/use-cases/ecash-mint-reliability.js'
import { assertion as lightningAssertion } from '../../examples/use-cases/lightning-service-providers-wallet-backends.js'
import { assertion as toolAssertion } from '../../examples/use-cases/mcp-agent-tool-skill-review.js'
import {
  ECASH_MINT_RELIABILITY_PROFILE,
  LIGHTNING_SERVICE_PROVIDERS_WALLET_BACKENDS_PROFILE,
  MCP_AGENT_TOOL_SKILL_REVIEW_PROFILE,
  NIP85_KINDS,
  RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE,
  USE_CASE_PROFILES,
  aggregateIdentifierContributions,
  canonicalServiceSubject,
  computeCircleId,
  contributeIdentifierAssertion,
  createCircleManifest,
  createDeploymentPolicy,
  createSignedDeploymentBundle,
  createTrustCircle,
  packageReleaseCompanionEvidenceRequirements,
  resolvePackageReleaseCompanionEvidence,
  signEvent,
  verifyProductionDeployment,
  verifyProof,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { EventTemplate, UseCaseProfile } from '../../src/index.js'

const BUNDLE_PUBLISHER_KEY = '44'.repeat(32)
const RELAY_PUBLISHER_KEY = '55'.repeat(32)

function tagValue(event: EventTemplate, name: string): string {
  const value = event.tags.find(tag => tag[0] === name)?.[1]
  if (value === undefined) throw new Error(`missing ${name} tag`)
  return value
}

function ring(event: EventTemplate): string[] {
  const members = event.tags.find(tag => tag[0] === 'veil-ring')?.slice(1)
  if (members === undefined) throw new Error('missing veil-ring tag')
  return members
}

function keyImages(event: EventTemplate): string[] {
  return event.tags.filter(tag => tag[0] === 'veil-sig').map(tag => tag[2]).sort()
}

/** The example circle's members score a subject under a namespace, as the examples do. */
function scoreIdentifier(subject: string, namespace: string): EventTemplate & { created_at: number } {
  const circle = createTrustCircle(defaultMembers.map(member => member.pub))
  const contributions = defaultMembers.map((member, index) =>
    contributeIdentifierAssertion(
      circle,
      subject,
      namespace,
      { rank: 70 + index },
      member.priv,
      memberIndex(circle, member.pub),
      { proofVersion: 'v2' },
    ),
  )
  const event = aggregateIdentifierContributions(circle, subject, namespace, contributions, { proofVersion: 'v2' })
  return { ...event, created_at: toolAssertion.created_at }
}

function verifyUnder(event: EventTemplate, profile: UseCaseProfile, expectedSubject?: string) {
  return verifyUseCaseProfile(event, profile, {
    acceptedCircleIds: [computeCircleId(ring(event))],
    now: event.created_at ?? 0,
    ...(expectedSubject === undefined ? {} : { expectedSubject }),
  })
}

describe('Nostr service profile namespaces', () => {
  it('gives each new identifier profile a k namespace no other built-in profile uses', () => {
    expect(ECASH_MINT_RELIABILITY_PROFILE.subjectTagValue).toBe('38172')
    expect(LIGHTNING_SERVICE_PROVIDERS_WALLET_BACKENDS_PROFILE.subjectTagValue).toBe('13194')
    expect(MCP_AGENT_TOOL_SKILL_REVIEW_PROFILE.subjectTagValue).toBe('40000')

    const namespaces = USE_CASE_PROFILES
      .filter(profile => profile.kind === NIP85_KINDS.IDENTIFIER)
      .map(profile => profile.subjectTagValue)
    for (const namespace of ['38172', '13194', '40000']) {
      expect(namespaces.filter(value => value === namespace), namespace).toHaveLength(1)
    }
  })

  it('accepts each service example under its own profile and no other identifier profile', () => {
    const identifierProfiles = USE_CASE_PROFILES.filter(profile => profile.kind === NIP85_KINDS.IDENTIFIER)
    const examples = [
      [mintAssertion, ECASH_MINT_RELIABILITY_PROFILE],
      [lightningAssertion, LIGHTNING_SERVICE_PROVIDERS_WALLET_BACKENDS_PROFILE],
      [toolAssertion, MCP_AGENT_TOOL_SKILL_REVIEW_PROFILE],
    ] as const

    for (const [event, own] of examples) {
      for (const profile of identifierProfiles) {
        expect(verifyUnder(event, profile).valid, `${own.id} example under ${profile.id}`).toBe(profile.id === own.id)
      }
    }
  })

  it('keeps release reviews and tool reviews of one package apart', () => {
    const subject = tagValue(toolAssertion, 'd')
    const releaseReview = scoreIdentifier(subject, '0')

    expect(verifyUnder(releaseReview, RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE, subject).valid).toBe(true)
    expect(verifyUnder(releaseReview, MCP_AGENT_TOOL_SKILL_REVIEW_PROFILE, subject).valid).toBe(false)

    // Proof v2 binds k, so a tool review relabelled as a release review is not a sound proof
    const relabelled = { ...toolAssertion, tags: toolAssertion.tags.map(tag => (tag[0] === 'k' ? ['k', '0'] : [...tag])) }
    expect(verifyProof(relabelled, { requireProofVersion: 'v2' }).valid).toBe(false)

    // The same circle scoring the same package under both namespaces gives unrelated key images
    expect(keyImages(releaseReview).some(image => keyImages(toolAssertion).includes(image))).toBe(false)
  })

  it('needs the expected subject pinned, because the service format accepts any class', () => {
    const otherService = scoreIdentifier(canonicalServiceSubject('blossom', 'https://mint.example.com'), '38172')

    expect(verifyUnder(otherService, ECASH_MINT_RELIABILITY_PROFILE).valid).toBe(true)
    expect(verifyUnder(otherService, ECASH_MINT_RELIABILITY_PROFILE, tagValue(mintAssertion, 'd')).valid).toBe(false)
  })

  it('fails closed on missing package companion evidence for an npm tool subject', () => {
    const now = toolAssertion.created_at
    const subject = tagValue(toolAssertion, 'd')
    const manifest = createCircleManifest({
      issuedAt: now,
      expiresAt: now + 900,
      members: ring(toolAssertion),
      name: 'Tool reviewers',
      profileIds: [MCP_AGENT_TOOL_SKILL_REVIEW_PROFILE.id],
      purpose: 'Agent tool review',
    })
    const policy = createDeploymentPolicy(MCP_AGENT_TOOL_SKILL_REVIEW_PROFILE, {
      circleManifests: [manifest],
      companionEvidence: packageReleaseCompanionEvidenceRequirements(subject, { maxAgeSeconds: 300 }),
      expectedSubject: subject,
      now,
      requireNostrSignature: true,
    })
    const bundle = createSignedDeploymentBundle(policy, {
      expiresAt: now + 600,
      id: 'agent-tool-gate',
      issuedAt: now,
      privateKey: BUNDLE_PUBLISHER_KEY,
    })
    const event = signEvent(toolAssertion, RELAY_PUBLISHER_KEY)
    const options = { now, trustedPublishers: [bundle.signer] }

    const missing = verifyProductionDeployment(event, bundle, options)
    expect(missing.valid).toBe(false)
    expect(missing.issues.map(issue => issue.code)).toContain('companion.missing')

    const companionEvidence = resolvePackageReleaseCompanionEvidence({
      checkedAt: now,
      packageVersion: {
        dist: { integrity: 'sha512-test' },
        name: '@example/mcp-server-files',
        provenance: { verified: true },
        version: '1.4.2',
      },
      sbom: { format: 'spdx', packageName: '@example/mcp-server-files', version: '1.4.2' },
      subject,
      vulnerabilityReport: { critical: 0, high: 0, subject },
    })
    const supplied = verifyProductionDeployment(event, bundle, { ...options, companionEvidence })
    expect(supplied.valid, supplied.errors.join('; ')).toBe(true)
  })
})
