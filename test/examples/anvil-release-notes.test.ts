import { describe, expect, it, vi } from 'vitest'
import { publishReleaseSigningNotes } from '../../examples/anvil-release-notes.js'

const repository = 'forgesworn/example'
const tag = 'v1.2.3'
const commit = 'ab'.repeat(20)
const publisher = 'b1'.repeat(32)
const original = '## Changes\n\n- Preserve the author’s release notes.\n'
const heading = '## ForgeSworn NIP-VA release signature'
const root = `https://api.github.com/repos/${repository}/releases`
const attachments = [
  { filename: 'example-1.2.3.tgz', sha256: '1a'.repeat(32) },
  { filename: 'example-1.2.3.cdx.json', sha256: '2b'.repeat(32) },
  { filename: 'npm-release-attestation.json', sha256: '3c'.repeat(32) },
]

function fixture() {
  const release = {
    id: 123, tag_name: tag, draft: false, body: original,
    assets: attachments.map(({ filename, sha256 }) => ({ name: filename, digest: `sha256:${sha256}`, state: 'uploaded' })),
  }
  const state = { changeBeforeUpdate: false, ignoreUpdate: false }
  const saves: string[] = []
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url === `${root}/tags/${tag}`) return Response.json(release)
    if (url !== `${root}/${release.id}`) throw new Error('Unexpected GitHub API request')
    if (init?.method === 'PATCH') {
      const { body } = JSON.parse(String(init.body)) as { body: string }
      saves.push(body)
      if (!state.ignoreUpdate) release.body = body
      return Response.json(release)
    }
    if (state.changeBeforeUpdate) release.body += '\nThe maintainer added a note.\n'
    return Response.json(release)
  })
  return {
    release, state, saves,
    options: { repository, tag, commit, publisher, attachments, githubToken: 'fixture-token', fetch },
  }
}

describe('publishing the verified release key', () => {
  it('preserves release notes and adds the publisher pin once across retries', async () => {
    const { release, saves, options } = fixture()
    await publishReleaseSigningNotes(options)

    expect(release.body.startsWith(original)).toBe(true)
    expect(release.body).toContain(`\n${heading}\n`)
    expect(release.body).toContain(`\`\`\`\n${publisher}\n\`\`\``)
    expect(release.body).toContain(commit)
    expect(release.body).toContain('CycloneDX inventory')
    expect(saves).toEqual([release.body])

    await publishReleaseSigningNotes(options)
    expect(saves).toEqual([release.body])
  })

  it('leaves a conflicting release signing section for the maintainer', async () => {
    const { release, saves, options } = fixture()
    release.body += `\n${heading}\nAn earlier publisher policy.\n`
    await expect(publishReleaseSigningNotes(options)).rejects.toThrow(/different ForgeSworn signing section/)
    expect(saves).toEqual([])
  })

  it('refuses to advertise a release whose inventory digest changed', async () => {
    const { release, saves, options } = fixture()
    release.assets[1].digest = `sha256:${'ff'.repeat(32)}`
    await expect(publishReleaseSigningNotes(options)).rejects.toThrow(/verified release attachment example-1\.2\.3\.cdx\.json/)
    expect(saves).toEqual([])
  })

  it('does not overwrite an edit made while the note was being prepared', async () => {
    const { state, saves, options } = fixture()
    state.changeBeforeUpdate = true
    await expect(publishReleaseSigningNotes(options)).rejects.toThrow(/release notes changed/i)
    expect(saves).toEqual([])
  })

  it('requires the public read-back to contain the note', async () => {
    const { state, saves, options } = fixture()
    state.ignoreUpdate = true
    await expect(publishReleaseSigningNotes(options)).rejects.toThrow(/read-back.*release notes/i)
    expect(saves).toHaveLength(1)
  })
})
