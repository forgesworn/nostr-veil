export interface ReleaseSigningNotesOptions {
  repository: string
  tag: string
  commit: string
  publisher: string
  attachments: ReadonlyArray<{ filename: string; sha256: string }>
  githubToken: string
  fetch?: typeof globalThis.fetch
}

interface GitHubRelease {
  id: number
  tag_name: string
  draft: boolean
  body: string | null
  assets: Array<{ name: string; digest: string; state: string }>
}

const SIGNING_HEADING = '## ForgeSworn NIP-VA release signature'

function addSigningSection(body: string, options: ReleaseSigningNotesOptions): string {
  const { repository, commit, publisher } = options
  const section = [
    SIGNING_HEADING,
    '',
    'Nostr publisher public key in hexadecimal',
    '',
    '```',
    publisher,
    '```',
    '',
    `The attached \`npm-release-attestation.json\` binds the npm tarball, CycloneDX inventory and source commit \`${commit}\` to this publisher.`,
    `Supply the public key above as \`trustedPublisher\` when verifying the record against the downloaded files. [Verification instructions](https://github.com/${repository}/blob/${commit}/docs/production-deployment.md#sign-anvil-releases-with-nip-va)`,
  ].join('\n')
  const existing = body.replace(/\r\n/gu, '\n').split(/(?=^#{1,2} )/mu)
    .filter(part => part.split('\n', 1)[0].trimEnd() === SIGNING_HEADING)
  if (existing.length === 1 && existing[0].trimEnd() === section) return body
  if (existing.length > 0) throw new Error('The release notes already contain a different ForgeSworn signing section')
  if (!body) return section + '\n'
  return `${body}${body.endsWith('\n') ? '\n' : '\n\n'}${section}\n`
}

/** Announce the publisher after the release job has verified the hosted files. */
export async function publishReleaseSigningNotes(options: ReleaseSigningNotesOptions): Promise<boolean> {
  const { repository, tag, commit, publisher, attachments, githubToken, fetch = globalThis.fetch } = options
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/u.test(repository) || repository !== repository.trim()
    || commit.length !== 40 || !/^[0-9a-f]{40}$/u.test(commit)
    || publisher.length !== 64 || !/^[0-9a-f]{64}$/u.test(publisher) || !githubToken) {
    throw new Error('Publishing release notes requires a repository, source revision, pinned publisher and GitHub token')
  }

  const base = `https://api.github.com/repos/${repository}/releases`
  const headers = { Accept: 'application/vnd.github+json', Authorization: `Bearer ${githubToken}`, 'Content-Type': 'application/json' }
  async function request(url: string, init: RequestInit = {}): Promise<Response> {
    const response = await fetch(url, { ...init, headers, redirect: 'error', signal: AbortSignal.timeout(30_000) })
    if (!response.ok) throw new Error(`GitHub release notes request failed with HTTP ${response.status}`)
    return response
  }

  async function readRelease(url: string): Promise<GitHubRelease> {
    const release = await (await request(url)).json() as GitHubRelease | null
    if (!release || !Number.isSafeInteger(release.id) || release.id < 1 || release.tag_name !== tag || release.draft !== false
      || (release.body !== null && typeof release.body !== 'string') || !Array.isArray(release.assets)) {
      throw new Error('GitHub did not return the expected published release')
    }
    for (const { filename, sha256 } of attachments) {
      const assets = release.assets.filter(asset => asset.name === filename)
      if (assets.length !== 1 || assets[0].state !== 'uploaded' || assets[0].digest !== `sha256:${sha256}`) {
        throw new Error(`GitHub did not return the verified release attachment ${filename}`)
      }
    }
    return release
  }

  const release = await readRelease(`${base}/tags/${encodeURIComponent(tag)}`)
  const original = release.body ?? ''
  const body = addSigningSection(original, options)
  if (body === original) return false

  const url = `${base}/${release.id}`
  const current = await readRelease(url)
  if (current.id !== release.id || current.body !== release.body) throw new Error('The release notes changed while preparing the signing section')
  await request(url, { method: 'PATCH', body: JSON.stringify({ body }) })

  const readBack = await readRelease(url)
  if (readBack.id !== release.id || readBack.body !== body) throw new Error('GitHub read-back did not match the updated release notes')
  return true
}
