import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { attestAnvilRelease, parseAnvilTarballMetadata } from '../../examples/anvil-release-attestation.js'
import { signEvent } from '../../src/index.js'
import type { UnsignedEvent } from '../../src/index.js'

const key = '71'.repeat(32)
const now = 1_778_000_000
const repository = 'forgesworn/example'
const tag = 'v1.2.3'
const commit = 'ab'.repeat(20)
const filename = 'example-1.2.3.tgz'
const artefact = Buffer.from('Anvil canonical tarball')
const sha256 = createHash('sha256').update(artefact).digest('hex')
const metadata = `filename=${filename}\npath=/runner/unavailable/${filename}\nsize=${artefact.length}\nsha256=${sha256}\n`
const trustedPublisher = signEvent({ kind: 1, content: '', tags: [], created_at: now }, key).pubkey

function fixture(releaseDigest = `sha256:${sha256}`) {
  const fetch = vi.fn(async (input: string | URL | Request): Promise<Response> => {
    const url = String(input)
    const root = `https://api.github.com/repos/${repository}`
    if (url === `${root}/releases/tags/${tag}`) {
      return Response.json({
        tag_name: tag, draft: false,
        assets: [{ name: filename, state: 'uploaded', size: artefact.length, digest: releaseDigest }],
      })
    }
    if (url === `${root}/commits/refs%2Ftags%2F${tag}`) return Response.json({ sha: commit })
    throw new Error('Unexpected release request')
  })
  const sign = vi.fn((template: UnsignedEvent) => signEvent(template, key))
  const readArtefact = vi.fn(async () => artefact)
  return {
    packageName: 'example', packageVersion: '1.2.3', repository, tag, commit,
    createdAt: now, metadata, trustedPublisher, readArtefact, sign, fetch,
  }
}

describe('Anvil release attestation', () => {
  it('reads the artefact beside Anvil metadata and signs once after checking the published release', async () => {
    const options = fixture()
    const signed = await attestAnvilRelease(options)

    expect(signed).toMatchObject({ kind: 31000, pubkey: trustedPublisher, created_at: now })
    expect(options.readArtefact).toHaveBeenCalledExactlyOnceWith(filename)
    expect(options.fetch).toHaveBeenCalledTimes(2)
    expect(options.sign).toHaveBeenCalledOnce()
  })

  it('verifies and keeps the existing record when a release job is rerun', async () => {
    const signed = await attestAnvilRelease(fixture())
    const options = fixture()

    await expect(attestAnvilRelease({ ...options, existingAttestation: signed })).resolves.toBeUndefined()
    expect(options.sign).not.toHaveBeenCalled()
    await expect(attestAnvilRelease({ ...options, existingAttestation: { ...signed, sig: '00'.repeat(64) } }))
      .rejects.toThrow(/Existing.*attestation/)
    expect(options.sign).not.toHaveBeenCalled()
  })

  it('fails closed if the published release differs from the Anvil artefact', async () => {
    const options = fixture(`sha256:${'ff'.repeat(32)}`)
    await expect(attestAnvilRelease(options)).rejects.toThrow(/Published GitHub release asset/)
    expect(options.sign).not.toHaveBeenCalled()
  })

  it('rejects an event signed by a different release key', async () => {
    const options = fixture()
    options.sign.mockImplementation(template => signEvent(template, '72'.repeat(32)))
    await expect(attestAnvilRelease(options)).rejects.toThrow(/publisher/)
  })

  it.each([
    metadata.replace(filename, '../untrusted.tgz'),
    metadata.replace(filename, '/outside.tgz'),
    metadata.replace(filename, 'untrusted\\outside.tgz'),
    metadata + `sha256=${sha256}\n`,
    metadata.replace(`size=${artefact.length}`, 'size=1e2'),
    metadata.replace(`sha256=${sha256}`, 'sha256=bad'),
  ])('rejects unsafe or ambiguous Anvil metadata', malformed => {
    expect(() => parseAnvilTarballMetadata(malformed)).toThrow()
  })
})
