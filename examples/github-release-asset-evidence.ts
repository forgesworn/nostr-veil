import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { canonicalPackageDigestSubject } from 'nostr-veil'
import type { CompanionEvidence } from 'nostr-veil'

export const GITHUB_RELEASE_ASSET_EVIDENCE_ID = 'github-release-asset'

export interface GitHubReleaseAssetEvidenceOptions {
  repository: string
  tag: string
  commit: string
  assetName: string
  packageName: string
  packageVersion: string
  sha256: string
  artefact: Uint8Array
  checkedAt?: number
  fetch?: typeof globalThis.fetch
}

function ownField(value: unknown, name: string): unknown {
  if (typeof value !== 'object' || value === null || !Object.hasOwn(value, name)) return undefined
  return (value as Record<string, unknown>)[name]
}

/** Check observed npm artefact bytes against a pinned GitHub release asset and tag commit. */
export async function collectGitHubReleaseAssetEvidence(
  options: GitHubReleaseAssetEvidenceOptions,
): Promise<CompanionEvidence> {
  const { repository, tag, commit, assetName, packageName, packageVersion, artefact, checkedAt } = options
  const repo = /^([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+)$/u.exec(repository)
  if (repo === null || repo[0] !== repository || repo[2] === '.' || repo[2] === '..') throw new Error('Supply a GitHub repository as owner/repo')
  if (tag.length === 0 || tag === '.' || tag === '..') throw new Error('Supply an exact GitHub release tag')
  if (commit.length !== 40 || !/^[0-9a-f]{40}$/u.test(commit)) throw new Error('Supply a full lowercase Git commit SHA')
  if (assetName.length === 0) throw new Error('Supply an exact GitHub release asset name')

  const digest = options.sha256.trim().toLowerCase()
  const subject = canonicalPackageDigestSubject('npm', packageName, packageVersion, 'sha256', digest)
  const receipt = (status: CompanionEvidence['status'], summary: string): CompanionEvidence => ({
    id: GITHUB_RELEASE_ASSET_EVIDENCE_ID,
    subject, status, summary,
    checkedAt: checkedAt ?? Math.floor(Date.now() / 1000),
  })
  const size = artefact.byteLength
  if (bytesToHex(sha256(artefact)) !== digest) return receipt('fail', 'Observed artefact SHA-256 differs from the pinned digest')

  const root = `https://api.github.com/repos/${repo[1]}/${repo[2]}`
  const fetch = options.fetch ?? globalThis.fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  async function metadata(path: string): Promise<unknown> {
    const response = await fetch(`${root}${path}`, {
      headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2026-03-10' },
      redirect: 'error', signal: controller.signal,
    })
    if (!response.ok) throw new Error('GitHub metadata unavailable')
    return response.json()
  }

  try {
    const [release, ref] = await Promise.all([
      metadata(`/releases/tags/${encodeURIComponent(tag)}`),
      metadata(`/commits/${encodeURIComponent(`refs/tags/${tag}`)}`),
    ])
    if (ownField(release, 'tag_name') !== tag || ownField(release, 'draft') !== false) {
      return receipt('fail', 'GitHub did not return the published release for the pinned tag')
    }
    if (ownField(ref, 'sha') !== commit) return receipt('fail', 'GitHub tag commit differs from the pinned commit')

    const assets = ownField(release, 'assets')
    const matches = Array.isArray(assets) ? assets.filter(asset => ownField(asset, 'name') === assetName) : []
    const [asset] = matches
    if (matches.length !== 1 || ownField(asset, 'state') !== 'uploaded'
      || ownField(asset, 'digest') !== `sha256:${digest}` || ownField(asset, 'size') !== size) {
      return receipt('fail', 'Published GitHub release asset does not match the pinned name, size and SHA-256')
    }
    return receipt('pass', 'Observed artefact matches the published GitHub asset and pinned tag commit')
  } catch {
    return receipt('fail', 'GitHub release or tag metadata could not be verified')
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}
