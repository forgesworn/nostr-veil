import { createHash } from 'node:crypto'
import { schnorr } from '@noble/curves/secp256k1.js'
import { parseAttestation, TYPES } from 'nostr-attestations'
import { describe, expect, it } from 'vitest'
import {
  createNpmReleaseAttestation,
  NIP_VA_RELEASE_PROVENANCE_ID,
  verifyNpmReleaseAttestation,
} from '../../examples/npm-release-attestation.js'
import {
  aggregateIdentifierContributions,
  canonicalPackageDigestSubject,
  contributeIdentifierAssertion,
  createDeploymentPolicy,
  createSignedDeploymentBundle,
  createTrustCircle,
  RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE,
  signEvent,
  verifyProductionDeployment,
  verifySignedEvent,
} from '../../src/index.js'

const key = '41'.repeat(32)
const now = 1_780_000_000
const artefact = Buffer.from('the exact compressed tarball bytes that Anvil published')
const sha256 = createHash('sha256').update(artefact).digest('hex')
const release = {
  repository: 'forgesworn/example',
  tag: 'v1.2.3',
  commit: 'ab'.repeat(20),
  assetName: 'forgesworn-example-1.2.3.tgz',
  packageName: '@forgesworn/example',
  packageVersion: '1.2.3',
  sha256,
  artefact,
}
const subject = canonicalPackageDigestSubject('npm', release.packageName, release.packageVersion, 'sha256', sha256)

function signedRelease() {
  const template = createNpmReleaseAttestation(release, now)
  const attestation = signEvent(template, key)
  return { template, attestation, trustedPublisher: attestation.pubkey }
}

describe('first-party NIP-VA release attestation', () => {
  it('signs the exact npm tarball and Git revision as a digest-bound NIP-VA provenance record', () => {
    const { attestation, trustedPublisher } = signedRelease()
    expect(verifySignedEvent(attestation)).toBe(true)
    expect(parseAttestation(attestation)).toMatchObject({
      kind: 31000, type: TYPES.PROVENANCE, identifier: subject, pubkey: trustedPublisher,
    })
    expect(JSON.parse(attestation.content)).toMatchObject({
      version: 1,
      artefact: { registry: 'npm', name: release.packageName, version: release.packageVersion, sha256, size: artefact.length },
      source: { repository: release.repository, tag: release.tag, commit: release.commit },
    })
    expect(verifyNpmReleaseAttestation({ ...release, attestation, trustedPublisher, checkedAt: now })).toMatchObject({
      id: NIP_VA_RELEASE_PROVENANCE_ID, subject, status: 'pass', checkedAt: now,
    })
  })

  it('refuses to sign a tarball whose bytes disagree with the release checksum', () => {
    expect(() => createNpmReleaseAttestation({ ...release, artefact: Buffer.from('different bytes') }, now))
      .toThrow(/SHA-256/)
  })

  it('binds the exact CycloneDX SBOM bytes to the signed release and requires them on readback', () => {
    const inventory = {
      bomFormat: 'CycloneDX',
      specVersion: '1.5',
      metadata: {
        component: {
          name: release.packageName,
          version: release.packageVersion,
          hashes: [{ alg: 'SHA-256', content: sha256 }],
        },
      },
      components: [],
    }
    const sbom = {
      filename: 'forgesworn-example-1.2.3.cdx.json',
      bytes: Buffer.from(JSON.stringify(inventory)),
    }
    const attestation = signEvent(createNpmReleaseAttestation({ ...release, sbom }, now), key)
    const pins = { ...release, attestation, trustedPublisher: attestation.pubkey, checkedAt: now }
    expect(JSON.parse(attestation.content)).toMatchObject({
      version: 2,
      sbom: { filename: sbom.filename, sha256: createHash('sha256').update(sbom.bytes).digest('hex'), size: sbom.bytes.length },
    })
    expect(verifyNpmReleaseAttestation({ ...pins, sbom }).status).toBe('pass')
    expect(verifyNpmReleaseAttestation(pins).status).toBe('fail')

    const altered = { ...sbom, bytes: Buffer.from(JSON.stringify({ ...inventory, components: [{ name: 'other' }] })) }
    expect(verifyNpmReleaseAttestation({ ...pins, sbom: altered }).status).toBe('fail')
    expect(verifyNpmReleaseAttestation({ ...pins, sbom: { ...sbom, filename: 'unrelated.cdx.json' } }).status).toBe('fail')
    expect(verifyNpmReleaseAttestation({ ...pins, attestation: signedRelease().attestation, sbom }).status).toBe('fail')

    inventory.metadata.component.hashes[0].content = '00'.repeat(32)
    const mismatched = { ...sbom, bytes: Buffer.from(JSON.stringify(inventory)) }
    expect(() => createNpmReleaseAttestation({ ...release, sbom: mismatched }, now)).toThrow(/tarball digest/)
  })

  it.each([
    ['wrong version', { packageVersion: '1.2.4' }],
    ['wrong repository', { repository: 'forgesworn/other' }],
    ['wrong commit', { commit: 'cd'.repeat(20) }],
    ['wrong tag', { tag: 'v1.2.4' }],
    ['wrong asset', { assetName: 'different.tgz' }],
    ['different tarball', { artefact: Buffer.from('different bytes') }],
  ])('rejects the %s even with a valid signature', (_case, change) => {
    const { attestation, trustedPublisher } = signedRelease()
    expect(verifyNpmReleaseAttestation({ ...release, ...change, attestation, trustedPublisher, checkedAt: now }).status)
      .toBe('fail')
  })

  it('requires the pinned publisher and verifies the signature over the event', () => {
    const { template, attestation, trustedPublisher } = signedRelease()
    const changed = { ...attestation, content: '{}' }
    const otherSigner = signEvent(template, '42'.repeat(32))
    const invalid = [undefined, {}, changed, otherSigner, { ...attestation, sig: '00'.repeat(64) }]
    for (const candidate of invalid) {
      expect(verifyNpmReleaseAttestation({ ...release, attestation: candidate, trustedPublisher, checkedAt: now }).status)
        .toBe('fail')
    }
  })

  it('fails ambiguous, revoked and future-dated events even from the pinned publisher', () => {
    const { template, trustedPublisher } = signedRelease()
    const invalid = [
      { ...template, tags: [...template.tags, ['d', `provenance:${subject}`]] },
      { ...template, tags: [...template.tags, ['status', 'revoked']] },
      { ...template, tags: [...template.tags, ['expiration', String(now)]] },
      { ...template, tags: [...template.tags, ['valid_from', 'invalid']] },
      { ...template, created_at: now + 1 },
    ]
    for (const candidate of invalid) {
      expect(verifyNpmReleaseAttestation({
        ...release, attestation: signEvent(candidate, key), trustedPublisher, checkedAt: now,
      }).status).toBe('fail')
    }
  })

  it('enforces first-party release provenance in a signed deployment policy', () => {
    const { attestation, trustedPublisher } = signedRelease()
    const keys = ['11', '22', '33'].map(byte => byte.repeat(32))
    const members = keys.map(privateKey => Buffer.from(schnorr.getPublicKey(Buffer.from(privateKey, 'hex'))).toString('hex'))
    const circle = createTrustCircle(members)
    const contributions = keys.map((privateKey, i) => contributeIdentifierAssertion(
      circle, subject, '0', { rank: 95 }, privateKey, circle.members.indexOf(members[i]), { proofVersion: 'v2' },
    ))
    const assertion = signEvent({
      ...aggregateIdentifierContributions(circle, subject, '0', contributions, { proofVersion: 'v2' }),
      created_at: now,
    }, '43'.repeat(32))
    const policy = createDeploymentPolicy(RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE, {
      acceptedCircleIds: [circle.circleId], acceptedPublishers: [assertion.pubkey], expectedSubject: subject,
      companionEvidence: [{ id: NIP_VA_RELEASE_PROVENANCE_ID, expectedSubject: subject, maxAgeSeconds: 300 }],
    })
    const bundle = createSignedDeploymentBundle(policy, {
      id: 'first-party-release-gate', issuedAt: now, expiresAt: now + 600, privateKey: '44'.repeat(32),
    })
    const evidence = verifyNpmReleaseAttestation({ ...release, attestation, trustedPublisher, checkedAt: now })
    const options = { now, trustedPublishers: [bundle.signer] }
    const accepted = verifyProductionDeployment(assertion, bundle, { ...options, companionEvidence: [evidence] })
    expect(accepted.valid, accepted.errors.join('\n')).toBe(true)

    const changed = verifyNpmReleaseAttestation({
      ...release, commit: 'cd'.repeat(20), attestation, trustedPublisher, checkedAt: now,
    })
    const rejected = verifyProductionDeployment(assertion, bundle, { ...options, companionEvidence: [changed] })
    expect(rejected.issues.map(issue => issue.code)).toContain('companion.failed')
  })
})
