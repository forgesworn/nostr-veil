import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { schnorr } from '@noble/curves/secp256k1.js'
import { parseAttestation, TYPES } from 'nostr-attestations'
import { describe, expect, it } from 'vitest'
import {
  collectNpmReleaseAttestationEvidence,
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

function packageEvidenceFixture(provenanceVersion: 1 | 2) {
  const inventory = {
    filename: 'forgesworn-example-1.2.3.cdx.json',
    bytes: Buffer.from(JSON.stringify({
      bomFormat: 'CycloneDX',
      metadata: {
        component: {
          name: release.packageName, version: release.packageVersion,
          hashes: [{ alg: 'SHA-256', content: sha256 }],
        },
      },
    })),
  }
  const template = createNpmReleaseAttestation({
    ...release,
    ...(provenanceVersion === 2 ? { sbom: inventory } : {}),
  }, now)
  const attestation = signEvent(template, key)
  return {
    ...release, inventory, provenanceVersion, attestation, trustedPublisher: attestation.pubkey, checkedAt: now,
    inventorySha256: provenanceVersion === 1
      ? createHash('sha256').update(inventory.bytes).digest('hex')
      : undefined,
  }
}

function packageEvidenceFetch(integrity = `sha512-${createHash('sha512').update(artefact).digest('base64')}`) {
  return async (input: string | URL) => {
    const url = new URL(input)
    if (url.hostname === 'registry.npmjs.org') {
      return Response.json({ versions: { [release.packageVersion]: {
        name: release.packageName, version: release.packageVersion, dist: { integrity },
      } } })
    }
    if (url.href === 'https://api.osv.dev/v1/query') return Response.json({ vulns: [] })
    throw new Error(`Unexpected companion evidence URL ${url}`)
  }
}

describe('first-party release companion evidence', () => {
  it.each([1, 2] as const)('collects the exact release evidence for attestation v%i', async version => {
    const evidence = await collectNpmReleaseAttestationEvidence({
      ...packageEvidenceFixture(version), fetch: packageEvidenceFetch(),
    })
    expect(evidence.map(item => [item.id, item.subject, item.status])).toEqual([
      [NIP_VA_RELEASE_PROVENANCE_ID, subject, 'pass'],
      ['npm-provenance', subject, 'pass'],
      ['sbom', subject, 'pass'],
      ['vulnerability-feed', subject, 'pass'],
    ])
  })

  it('requires the registry digest to identify the same bytes as the signed release', async () => {
    const evidence = await collectNpmReleaseAttestationEvidence({
      ...packageEvidenceFixture(1), fetch: packageEvidenceFetch('sha512-different'),
    })
    expect(evidence.find(item => item.id === NIP_VA_RELEASE_PROVENANCE_ID)?.status).toBe('pass')
    expect(evidence.find(item => item.id === 'npm-provenance')?.status).toBe('fail')
  })

  it('requires a signed release even when the registry digest matches', async () => {
    const evidence = await collectNpmReleaseAttestationEvidence({
      ...packageEvidenceFixture(1), attestation: undefined, fetch: packageEvidenceFetch(),
    })
    expect(evidence.find(item => item.id === NIP_VA_RELEASE_PROVENANCE_ID)?.status).toBe('fail')
    expect(evidence.find(item => item.id === 'npm-provenance')?.status).toBe('fail')
  })

  it('needs an independent inventory digest pin for a v1 release', async () => {
    const evidence = await collectNpmReleaseAttestationEvidence({
      ...packageEvidenceFixture(1), inventorySha256: undefined, fetch: packageEvidenceFetch(),
    })
    expect(evidence.find(item => item.id === 'sbom')?.status).toBe('fail')
  })

  it.each([1, 2] as const)('refuses a changed inventory for attestation v%i', async version => {
    const fixture = packageEvidenceFixture(version)
    const evidence = await collectNpmReleaseAttestationEvidence({
      ...fixture,
      inventory: { ...fixture.inventory, bytes: Buffer.concat([fixture.inventory.bytes, Buffer.from('\n')]) },
      fetch: packageEvidenceFetch(),
    })
    expect(evidence.find(item => item.id === 'sbom')?.status).toBe('fail')
    expect(evidence.find(item => item.id === NIP_VA_RELEASE_PROVENANCE_ID)?.status)
      .toBe(version === 1 ? 'pass' : 'fail')
  })

  it('passes the package-only live command when every control succeeds', { timeout: 20_000 }, async () => {
    const fixture = packageEvidenceFixture(1)
    const registry = await (await packageEvidenceFetch()('https://registry.npmjs.org/')).json()
    const directory = mkdtempSync(join(process.cwd(), '.release-companion-'))
    try {
      const pinsPath = join(directory, 'pins.json')
      writeFileSync(pinsPath, JSON.stringify({
        archiveSha256: release.sha256,
        filename: release.assetName,
        inventorySha256: fixture.inventorySha256,
        name: release.packageName,
        packageVersion: release.packageVersion,
        provenanceVersion: fixture.provenanceVersion,
        publisher: fixture.trustedPublisher,
        source: { repository: release.repository, tag: release.tag, commit: release.commit },
      }))
      writeFileSync(join(directory, release.assetName), release.artefact)
      writeFileSync(join(directory, fixture.inventory.filename), fixture.inventory.bytes)
      writeFileSync(join(directory, 'npm-release-attestation.json'), JSON.stringify(fixture.attestation))

      const fetchFixture = join(directory, 'fetch.mjs')
      writeFileSync(fetchFixture, `
globalThis.fetch = async url => {
  if (new URL(url).hostname === 'registry.npmjs.org') return Response.json(${JSON.stringify(registry)})
  if (url === 'https://api.osv.dev/v1/query') return Response.json({ vulns: [] })
  throw new Error('Unexpected fetch: ' + url)
}
globalThis.WebSocket = class {
  constructor() { throw new Error('Unexpected relay connection') }
}
`)

      const output = execFileSync(process.execPath, [
        '--import', 'tsx', '--import', pathToFileURL(fetchFixture).href,
        'examples/companion-evidence-live.ts', '--live', '--signed-release', pinsPath,
      ], { encoding: 'utf8', timeout: 15_000 })
      expect(output).toContain('nip-va-release-provenance:pass,npm-provenance:pass,sbom:pass,vulnerability-feed:pass')
      expect(output).toContain('summary: 1/1 companion evidence checks passed (live)')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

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
