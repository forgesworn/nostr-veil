import { createHash } from 'node:crypto'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { describe, expect, it, vi } from 'vitest'
import { collectGitHubReleaseAssetEvidence, GITHUB_RELEASE_ASSET_EVIDENCE_ID } from '../../examples/github-release-asset-evidence.js'
import {
  RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE,
  aggregateIdentifierContributions,
  canonicalPackageDigestSubject,
  contributeIdentifierAssertion,
  createDeploymentPolicy,
  createSignedDeploymentBundle,
  createTrustCircle,
  signEvent,
  verifyProductionDeployment,
} from '../../src/index.js'

const artefact = new TextEncoder().encode('the tarball the verifier will use')
const sha256 = createHash('sha256').update(artefact).digest('hex')
const checkedAt = 1_778_000_000
const packageName = 'nostr-veil'
const packageVersion = '0.66.0'
const repository = 'forgesworn/nostr-veil'
const tag = 'release/v0.66.0'
const commit = 'ab'.repeat(20)
const assetName = 'nostr-veil-0.66.0.tgz'
const subject = canonicalPackageDigestSubject('npm', packageName, packageVersion, 'sha256', sha256)
const api = `https://api.github.com/repos/${repository}`
const releaseUrl = `${api}/releases/tags/release%2Fv0.66.0`
const commitUrl = `${api}/commits/refs%2Ftags%2Frelease%2Fv0.66.0`
const options = { artefact, sha256, checkedAt, packageName, packageVersion, repository, tag, commit, assetName }

const asset = {
  name: assetName, digest: `sha256:${sha256}`, size: artefact.length, state: 'uploaded',
  browser_download_url: 'https://example.com/artefact',
}
const release = { draft: false, tag_name: tag, target_commitish: commit, assets: [asset] }

function fixtureFetch(releaseResponse: unknown = release, commitResponse: unknown = { sha: commit }) {
  return vi.fn(async (input: string | URL | Request, _init?: RequestInit): Promise<Response> => {
    const url = String(input)
    if (url === releaseUrl) return Response.json(releaseResponse)
    if (url === commitUrl) return Response.json(commitResponse)
    throw new Error('Unexpected GitHub request')
  })
}

describe('GitHub release asset companion evidence', () => {
  it('matches the pinned digest subject, named asset and tag commit without fetching asset URLs', async () => {
    const fetch = fixtureFetch()
    const evidence = await collectGitHubReleaseAssetEvidence({ ...options, fetch })

    expect(evidence).toMatchObject({ id: 'github-release-asset', status: 'pass', subject, checkedAt })
    expect(fetch.mock.calls.map(([url]) => String(url)).sort()).toEqual([commitUrl, releaseUrl].sort())
    expect(fetch.mock.calls.every(([, init]) => init?.redirect === 'error')).toBe(true)
  })

  it('fails changed bytes before contacting GitHub', async () => {
    const fetch = fixtureFetch()
    const changed = new Uint8Array(artefact)
    changed[0] ^= 1

    expect(await collectGitHubReleaseAssetEvidence({ ...options, artefact: changed, fetch })).toMatchObject({
      subject, status: 'fail', summary: expect.stringMatching(/artefact SHA-256/i),
    })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('fails a retargeted tag even when the release still names the expected commit', async () => {
    const fetch = fixtureFetch(release, { sha: 'cd'.repeat(20) })
    expect(await collectGitHubReleaseAssetEvidence({ ...options, fetch })).toMatchObject({
      subject, status: 'fail', summary: expect.stringMatching(/tag commit/i),
    })
  })

  it.each([
    ['draft', { ...release, draft: true }],
    ['wrong tag', { ...release, tag_name: 'v0.65.0' }],
    ['missing asset digest', { ...release, assets: [{ ...asset, digest: null }] }],
    ['wrong digest', { ...release, assets: [{ ...asset, digest: `sha256:${'ef'.repeat(32)}` }] }],
    ['wrong size', { ...release, assets: [{ ...asset, size: artefact.length + 1 }] }],
    ['incomplete upload', { ...release, assets: [{ ...asset, state: 'starter' }] }],
    ['duplicate asset name', { ...release, assets: [asset, asset] }],
    ['malformed metadata', null],
  ])('fails closed on %s', async (_case, response) => {
    expect(await collectGitHubReleaseAssetEvidence({ ...options, fetch: fixtureFetch(response) })).toMatchObject({
      subject, status: 'fail',
    })
  })

  it('fails closed when GitHub metadata is unavailable', async () => {
    const fetch = vi.fn(async () => new Response('unavailable', { status: 503 }))
    expect(await collectGitHubReleaseAssetEvidence({ ...options, fetch })).toMatchObject({
      subject, status: 'fail',
    })
  })

  it('can enforce published-asset agreement in a signed digest-bound deployment policy', async () => {
    const keys = ['11', '22', '33'].map(byte => byte.repeat(32))
    const members = keys.map(key => bytesToHex(schnorr.getPublicKey(hexToBytes(key))))
    const circle = createTrustCircle(members)
    const contributions = keys.map((key, index) => contributeIdentifierAssertion(
      circle, subject, '0', { rank: 95 }, key, circle.members.indexOf(members[index]), { proofVersion: 'v2' },
    ))
    const assertion = signEvent({
      ...aggregateIdentifierContributions(circle, subject, '0', contributions, { proofVersion: 'v2' }),
      created_at: checkedAt,
    }, '41'.repeat(32))
    const policy = createDeploymentPolicy(RELEASE_PACKAGE_MAINTAINER_REPUTATION_PROFILE, {
      acceptedCircleIds: [circle.circleId], acceptedPublishers: [assertion.pubkey], expectedSubject: subject,
      companionEvidence: [{ id: GITHUB_RELEASE_ASSET_EVIDENCE_ID, expectedSubject: subject, maxAgeSeconds: 300 }],
    })
    const bundle = createSignedDeploymentBundle(policy, {
      id: 'github-release-asset-pilot', issuedAt: checkedAt, expiresAt: checkedAt + 600, privateKey: '42'.repeat(32),
    })
    const verify = (observed: Awaited<ReturnType<typeof collectGitHubReleaseAssetEvidence>>[]) =>
      verifyProductionDeployment(assertion, bundle, { companionEvidence: observed, now: checkedAt, trustedPublishers: [bundle.signer] })
    const passing = await collectGitHubReleaseAssetEvidence({ ...options, fetch: fixtureFetch() })
    const failing = await collectGitHubReleaseAssetEvidence({ ...options, fetch: fixtureFetch(release, { sha: 'cd'.repeat(20) }) })

    const accepted = verify([passing])
    expect(accepted.valid, accepted.errors.join('\n')).toBe(true)
    expect(verify([failing]).issues.map(issue => issue.code)).toContain('companion.failed')
    expect(verify([]).issues.map(issue => issue.code)).toContain('companion.missing')
    const wrongVersion = { ...passing, subject: canonicalPackageDigestSubject('npm', packageName, '0.66.1', 'sha256', sha256) }
    expect(verify([wrongVersion]).issues.map(issue => issue.code)).toContain('companion.subject_mismatch')
    const stale = { ...passing, checkedAt: checkedAt - 301 }
    expect(verify([stale]).issues.map(issue => issue.code)).toContain('companion.stale')
  })
})
