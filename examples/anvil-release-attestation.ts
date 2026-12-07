import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { signEvent } from 'nostr-veil'
import type { SignedEvent, UnsignedEvent } from 'nostr-veil'
import { publishReleaseSigningNotes } from './anvil-release-notes.js'
import { collectGitHubReleaseAssetEvidence } from './github-release-asset-evidence.js'
import { createNpmReleaseAttestation, verifyNpmReleaseAttestation } from './npm-release-attestation.js'
import type { NpmReleaseSbom } from './npm-release-attestation.js'

interface AnvilReleaseAttestationOptions {
  metadata: string
  packageName: string
  packageVersion: string
  repository: string
  tag: string
  commit: string
  createdAt: number
  trustedPublisher: string
  existingAttestation?: unknown
  sbom?: NpmReleaseSbom
  readArtefact(filename: string): Promise<Uint8Array>
  sign(template: UnsignedEvent): SignedEvent | Promise<SignedEvent>
  fetch?: typeof globalThis.fetch
}

/** Read the integrity pins Anvil writes beside its canonical tarball. */
export function parseAnvilTarballMetadata(text: string): { filename: string; size: number; sha256: string } {
  const fields = new Map<string, string>()
  for (const line of text.split(/\r?\n/u)) {
    const separator = line.indexOf('=')
    if (separator < 1) continue
    const name = line.slice(0, separator)
    if (name !== 'filename' && name !== 'size' && name !== 'sha256') continue
    if (fields.has(name)) throw new Error(`Anvil tarball metadata repeats ${name}`)
    fields.set(name, line.slice(separator + 1))
  }

  const filename = fields.get('filename') ?? ''
  if (!/^[A-Za-z0-9][A-Za-z0-9_.+-]*\.tgz$/u.test(filename) || filename.includes('..')) {
    throw new Error('Anvil tarball metadata must name a local .tgz file')
  }
  const rawSize = fields.get('size') ?? ''
  const size = Number(rawSize)
  if (!/^[1-9][0-9]*$/u.test(rawSize) || !Number.isSafeInteger(size)) {
    throw new Error('Anvil tarball metadata must give the file size in bytes')
  }
  const sha256 = fields.get('sha256') ?? ''
  if (sha256.length !== 64 || !/^[0-9a-f]{64}$/u.test(sha256)) {
    throw new Error('Anvil tarball metadata must give a lowercase SHA-256 digest')
  }
  return { filename, size, sha256 }
}

/** Check the published release before signing, or verify an existing record on a rerun. */
export async function attestAnvilRelease(options: AnvilReleaseAttestationOptions): Promise<SignedEvent | undefined> {
  const { repository, tag, commit, packageName, packageVersion, trustedPublisher } = options
  const { filename, size, sha256 } = parseAnvilTarballMetadata(options.metadata)
  const artefact = await options.readArtefact(filename)
  if (artefact.byteLength !== size) throw new Error('Anvil tarball size differs from its metadata')

  const release = { repository, tag, commit, packageName, packageVersion, assetName: filename, sha256, artefact, sbom: options.sbom }
  const published = await collectGitHubReleaseAssetEvidence({ ...release, fetch: options.fetch })
  if (published.status !== 'pass') throw new Error(published.summary)

  const existing = options.existingAttestation
  const signed = existing === undefined ? await options.sign(createNpmReleaseAttestation(release, options.createdAt)) : undefined
  const evidence = verifyNpmReleaseAttestation({ ...release, trustedPublisher, attestation: signed ?? existing })
  if (evidence.status !== 'pass') {
    throw new Error(existing === undefined
      ? `Release attestation rejected: ${evidence.summary}`
      : `Existing release attestation rejected: ${evidence.summary}`)
  }
  return signed
}

async function main() {
  const publishNotes = process.argv[2] === '--publish-release-notes'
  const [anvilDirectory, eventPath, repository, tag, commit, sbomPath] = process.argv.slice(publishNotes ? 3 : 2)
  if (!anvilDirectory || !eventPath || !repository || !tag || !commit) {
    throw new Error('Usage: anvil-release-attestation [--publish-release-notes] <anvil-directory> <event-path> <owner/repo> <tag> <commit> [sbom-path]')
  }
  const trustedPublisher = process.env.NOSTR_RELEASE_PUBKEY ?? ''
  if (trustedPublisher.length !== 64 || !/^[0-9a-f]{64}$/u.test(trustedPublisher)) {
    throw new Error('NOSTR_RELEASE_PUBKEY must be the pinned 64-character lowercase hex public key')
  }

  const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { name: string; version: string }
  const existing = await readFile(eventPath, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  const metadata = await readFile(join(anvilDirectory, 'tarball.meta'), 'utf8')
  const sbom = sbomPath === undefined ? undefined : { filename: basename(sbomPath), bytes: await readFile(sbomPath) }
  let attachments: Array<{ filename: string; sha256: string }> | undefined
  if (publishNotes) {
    if (existing === undefined || sbom === undefined) throw new Error('Read back the signed release record and inventory before publishing the release key')
    attachments = [
      parseAnvilTarballMetadata(metadata),
      { filename: 'npm-release-attestation.json', sha256: createHash('sha256').update(existing).digest('hex') },
      { filename: sbom.filename, sha256: createHash('sha256').update(sbom.bytes).digest('hex') },
    ]
  }
  const signed = await attestAnvilRelease({
    repository, tag, commit, createdAt: Math.floor(Date.now() / 1000),
    packageName: manifest.name, packageVersion: manifest.version, trustedPublisher,
    metadata,
    readArtefact: filename => readFile(join(anvilDirectory, filename)),
    sbom,
    existingAttestation: existing === undefined ? undefined : JSON.parse(existing),
    sign(template) {
      const service = process.env.NOSTR_RELEASE_KEYCHAIN_SERVICE
      const key = process.env.NOSTR_RELEASE_SIGNING_KEY ?? ''
      if (service !== undefined) {
        if (process.platform !== 'darwin' || !service || key) {
          throw new Error('Use one release signer and run the Keychain signer on macOS')
        }
        const reader = fileURLToPath(new URL('./read-release-keychain-item.swift', import.meta.url))
        const lookup = spawnSync('/usr/bin/swift', [reader, service, repository], {
          timeout: 60000, maxBuffer: 32768, stdio: ['ignore', 'pipe', 'pipe'],
        })
        const bytes = lookup.stdout
        try {
          if (lookup.status !== 0 || bytes?.length !== 32) {
            throw new Error('Could not read the configured release signing key from the Mac Keychain')
          }
          return signEvent(template, bytes.toString('hex'))
        } finally {
          bytes?.fill(0)
        }
      }
      if (key.length !== 64 || !/^[0-9a-f]{64}$/u.test(key)) {
        throw new Error('NOSTR_RELEASE_SIGNING_KEY must be a 64-character lowercase hex signing key')
      }
      try {
        return signEvent(template, key)
      } catch {
        throw new Error('The configured release key could not sign the attestation')
      }
    },
  })
  if (signed === undefined) {
    console.log('Verified the existing NIP-VA release attestation')
    if (attachments !== undefined) {
      const updated = await publishReleaseSigningNotes({
        repository, tag, commit, attachments, publisher: trustedPublisher, githubToken: process.env.GH_TOKEN ?? '',
      })
      console.log(updated ? 'Published the release key in the GitHub notes' : 'Verified the release key in the GitHub notes')
    }
    return
  }
  await writeFile(eventPath, `${JSON.stringify(signed)}\n`, { flag: 'wx' })
  console.log(`Signed NIP-VA release attestation ${signed.id}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Release attestation failed')
    process.exitCode = 1
  }
}
