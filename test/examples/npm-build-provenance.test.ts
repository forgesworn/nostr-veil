import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { createNpmBuildProvenanceCheck } from '../../examples/npm-build-provenance.js'
import { collectPackageReleaseCompanionEvidence } from '../../src/index.js'

const artefact = Buffer.from('the compressed bytes reviewed for release')
const sha512 = createHash('sha512').update(artefact).digest()
const sha256 = createHash('sha256').update(artefact).digest('hex')
const packageName = '@forgesworn/example'
const packageVersion = '1.2.3-rc.1'
const source = {
  repository: 'forgesworn/example',
  tag: 'releases/v1.2.3-rc.1',
  workflowPath: '.github/workflows/npm-release.yml',
  commit: 'ab'.repeat(20),
}
const buildSigner = {
  identity: 'https://github.com/forgesworn/anvil/.github/workflows/release.yml@refs/tags/v0',
  commit: 'bc'.repeat(20),
}
const repository = 'https://github.com/forgesworn/example'
const ref = 'refs/tags/releases/v1.2.3-rc.1'
const issuer = 'https://token.actions.githubusercontent.com'
const predicateType = 'https://slsa.dev/provenance/v1'
const registry = 'https://registry.npmjs.org'
const metadataUrl = `${registry}/%40forgesworn%2Fexample`
const attestationUrl = `${registry}/-/npm/v1/attestations/%40forgesworn%2Fexample@1.2.3-rc.1`
const subject = `package-digest:npm:@forgesworn/example@1.2.3-rc.1:sha256:${sha256}`
const metadata = {
  name: packageName,
  version: packageVersion,
  dist: { integrity: `sha512-${sha512.toString('base64')}` },
  provenance: { verified: true },
}

function provenanceBundle(
  releaseName = 'pkg:npm/%40forgesworn/example@1.2.3-rc.1',
  releaseDigest = sha512.toString('hex'),
  workflowRef = ref,
  commit = source.commit,
) {
  return {
    mediaType: 'application/vnd.dev.sigstore.bundle.v0.3+json',
    dsseEnvelope: {
      payloadType: 'application/vnd.in-toto+json',
      payload: Buffer.from(JSON.stringify({
        _type: 'https://in-toto.io/Statement/v1',
        predicateType,
        subject: [{ name: releaseName, digest: { sha512: releaseDigest } }],
        predicate: {
          buildDefinition: {
            buildType: 'https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1',
            externalParameters: { workflow: { repository, ref: workflowRef, path: source.workflowPath } },
            resolvedDependencies: [{ uri: `git+${repository}@${ref}`, digest: { gitCommit: commit } }],
          },
        },
      })).toString('base64'),
    },
  }
}

function fulcioExtension(id: number, text: string) {
  const utf8 = Buffer.from(text)
  return { oid: { id: [1, 3, 6, 1, 4, 1, 57264, 1, id] }, value: Buffer.concat([Buffer.of(12, utf8.length), utf8]) }
}

const verifiedIdentity = {
  subjectAlternativeName: buildSigner.identity,
  extensions: { issuer },
  oids: [
    fulcioExtension(10, buildSigner.commit),
    fulcioExtension(12, repository),
    fulcioExtension(13, source.commit),
    fulcioExtension(14, ref),
    fulcioExtension(18, `${repository}/${source.workflowPath}@${ref}`),
    fulcioExtension(19, source.commit),
  ],
}

function withCertificatePin(id: number, text: string) {
  return {
    ...verifiedIdentity,
    oids: verifiedIdentity.oids.map(extension => extension.oid.id.at(-1) === id ? fulcioExtension(id, text) : extension),
  }
}

function fixture(
  attestationResponse: unknown = { attestations: [{ predicateType, bundle: provenanceBundle() }] },
  receivedMetadata = metadata,
) {
  const fetch = vi.fn(async (url: string | URL | Request, _init?: { redirect?: RequestRedirect; signal?: unknown }): Promise<Response> => {
    if (String(url) === metadataUrl) {
      return Response.json({ versions: { [packageVersion]: receivedMetadata } })
    }
    if (String(url) === attestationUrl) return Response.json(attestationResponse)
    throw new Error('Unexpected registry URL')
  })
  const verifySigstore = vi.fn(async () => ({ identity: verifiedIdentity }))
  return { artefact, buildSigner, fetch, packageName, packageVersion, source, verifySigstore }
}

describe('npm build provenance companion evidence', () => {
  it('binds the verified build certificate and SLSA statement to the tarball under review', async () => {
    const options = fixture({
      attestations: [
        { predicateType: 'https://github.com/npm/attestation/tree/main/specs/publish/v0.1', bundle: {} },
        { predicateType, bundle: provenanceBundle() },
      ],
    })
    const check = createNpmBuildProvenanceCheck(options)
    const evidence = await collectPackageReleaseCompanionEvidence({ ...check, fetch: options.fetch, checkedAt: 100 })

    expect(check).toMatchObject({ subject, artefactDigest: { algorithm: 'sha256', digest: sha256 } })
    expect(evidence).toContainEqual(expect.objectContaining({ id: 'npm-provenance', status: 'pass', subject, checkedAt: 100 }))
    expect(options.fetch.mock.calls.map(([url]) => String(url))).toEqual([metadataUrl, attestationUrl])
    expect(options.fetch.mock.calls[1]?.[1]?.redirect).toBe('error')
    expect(options.verifySigstore).toHaveBeenCalledExactlyOnceWith(provenanceBundle(), expect.objectContaining({
      ctLogThreshold: 1, tlogThreshold: 1,
    }))
  })

  it('fails differing registry integrity even if metadata advertises verified provenance', async () => {
    const options = fixture(undefined, { ...metadata, dist: { integrity: 'sha512-different' } })
    const evidence = await collectPackageReleaseCompanionEvidence({
      ...createNpmBuildProvenanceCheck(options), fetch: options.fetch,
    })

    expect(evidence.find(item => item.id === 'npm-provenance')?.status).toBe('fail')
    expect(options.fetch.mock.calls.map(([url]) => String(url))).toEqual([metadataUrl])
    expect(options.verifySigstore).not.toHaveBeenCalled()
  })

  it('keeps a verified statement from being reused for different bytes or a version-only subject', async () => {
    const options = fixture()
    const check = createNpmBuildProvenanceCheck(options)
    const context = { packageVersion: metadata, subject: `npm:${packageName}@${packageVersion}` }

    expect(await check.verifyProvenance(metadata, context)).toBe(false)
    expect(options.fetch).not.toHaveBeenCalled()

    const changed = Buffer.from('different bytes')
    const changedMetadata = { ...metadata, dist: { integrity: `sha512-${createHash('sha512').update(changed).digest('base64')}` } }
    const changedCheck = createNpmBuildProvenanceCheck({ ...options, artefact: changed })
    expect(await changedCheck.verifyProvenance(changedMetadata, { packageVersion: changedMetadata, subject: changedCheck.subject }))
      .toBe(false)
  })

  it.each([
    ['wrong package release', provenanceBundle('pkg:npm/%40forgesworn/example@9.9.9')],
    ['wrong tarball digest', provenanceBundle(undefined, 'ff'.repeat(64))],
    ['wrong source ref', provenanceBundle(undefined, undefined, 'refs/heads/main')],
    ['wrong source commit', provenanceBundle(undefined, undefined, undefined, 'ce'.repeat(20))],
  ])('fails an otherwise authenticated statement for the %s', async (_case, bundle) => {
    const options = fixture({ attestations: [{ predicateType, bundle }] })
    const check = createNpmBuildProvenanceCheck(options)

    expect(await check.verifyProvenance(metadata, { packageVersion: metadata, subject })).toBe(false)
  })

  it.each([
    ['wrong issuer', { ...verifiedIdentity, extensions: { issuer: 'https://different.example' } }],
    ['wrong workflow', { ...verifiedIdentity, subjectAlternativeName: buildSigner.identity.replace('github.com', 'githubXcom') }],
    ['wrong signer commit', withCertificatePin(10, source.commit)],
    ['wrong source repository', withCertificatePin(12, 'https://github.com/example/other')],
    ['missing source digest', { ...verifiedIdentity, oids: verifiedIdentity.oids.filter(extension => extension.oid.id.at(-1) !== 13) }],
    ['wrong caller workflow', withCertificatePin(18, `${repository}/.github/workflows/other.yml@${ref}`)],
  ])('fails the %s in the verified certificate', async (_case, identity) => {
    const options = fixture()
    options.verifySigstore.mockResolvedValue({ identity })
    const check = createNpmBuildProvenanceCheck(options)

    expect(await check.verifyProvenance(metadata, { packageVersion: metadata, subject })).toBe(false)
  })

  it('rejects unsigned metadata, duplicate build statements and failed signature verification', async () => {
    const item = { predicateType, bundle: provenanceBundle() }
    const fixtures = [fixture({ attestations: [] }), fixture({ attestations: [item, item] }), fixture()]
    fixtures[2].verifySigstore.mockRejectedValue(new Error('invalid Sigstore signature'))

    for (const options of fixtures) {
      const check = createNpmBuildProvenanceCheck(options)
      expect(await check.verifyProvenance(metadata, { packageVersion: metadata, subject })).toBe(false)
    }
  })

  it('rejects bundles containing a DSSE envelope and a message signature', async () => {
    const bundle = { ...provenanceBundle(), messageSignature: {} }
    const options = fixture({ attestations: [{ predicateType, bundle }] })
    const check = createNpmBuildProvenanceCheck(options)

    expect(await check.verifyProvenance(metadata, { packageVersion: metadata, subject })).toBe(false)
    expect(options.verifySigstore).not.toHaveBeenCalled()
  })
})
