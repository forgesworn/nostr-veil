import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { canonicalNpmPackageSubject, fetchOsvVulnerabilityReport } from 'nostr-veil'
import { parseAnvilTarballMetadata } from './anvil-release-attestation.js'
import type { NpmReleaseSbom } from './npm-release-attestation.js'

interface Manifest {
  name: string
  version: string
  dependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

interface LockEntry extends Partial<Manifest> {
  version: string
  dev?: boolean
  resolved?: string
  integrity?: string
}

interface Lockfile {
  name: string
  version: string
  packages: Record<string, LockEntry>
}

interface PrepareEvidenceOptions {
  directory: string
  artefact: Uint8Array
  metadata: string
  sourceManifest: Manifest
  lockfile: Lockfile
  repository: string
  commit: string
  tag: string
  checkedAt: number
  fetch?: typeof globalThis.fetch
}

interface SbomComponent {
  name: string
  version: string
  hashes?: Array<{ alg: string; content: string }>
  externalReferences?: Array<{ type: string; url: string; comment?: string }>
  author?: string
}

interface CycloneDxInventory {
  bomFormat: string
  serialNumber?: string
  metadata: { timestamp?: string; component: SbomComponent }
  components: SbomComponent[]
}

function hash(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function archiveManifest(artefact: Uint8Array): Manifest {
  const entries = execFileSync('tar', ['-tzf', '-'], { input: artefact, encoding: 'utf8' }).trim().split('\n')
  assert.equal(entries.filter(name => name === 'package/package.json').length, 1, 'Expected one manifest in the npm tarball')
  assert.ok(!entries.some(name => name.startsWith('package/node_modules/') || name === 'package/npm-shrinkwrap.json'),
    'This inventory derives registry dependencies from the source lockfile')
  return JSON.parse(execFileSync('tar', ['-xOzf', '-', 'package/package.json'], {
    input: artefact, encoding: 'utf8',
  })) as Manifest
}

async function npmInventory(options: PrepareEvidenceOptions, manifest: Manifest): Promise<CycloneDxInventory> {
  const root = options.lockfile.packages['']
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies'] as const) {
    assert.deepEqual(manifest[field], options.sourceManifest[field], `The source manifest differs at ${field}`)
    assert.deepEqual(manifest[field], root[field], `The lockfile differs at ${field}`)
  }

  const scratch = await mkdtemp(join(options.directory, '.npm-inventory-'))
  try {
    // npm derives the root CycloneDX component name from its working directory.
    const project = join(scratch, manifest.name.split('/').at(-1)!)
    await mkdir(project)
    // npm sbom --omit=dev can omit a runtime package if a development tool
    // also depends on it. Give npm a runtime-only copy of the locked graph.
    // The inventory is still checked against the original lockfile below.
    const packages = Object.fromEntries(Object.entries(options.lockfile.packages)
      .filter(([, entry]) => entry.dev !== true))
    await writeFile(join(project, 'package.json'), JSON.stringify({ ...manifest, devDependencies: undefined }))
    await writeFile(join(project, 'package-lock.json'), JSON.stringify({
      ...options.lockfile,
      version: manifest.version,
      packages: { ...packages, '': { ...root, version: manifest.version, devDependencies: undefined } },
    }))
    const args = ['sbom', '--package-lock-only', '--sbom-format=cyclonedx', '--sbom-type=library']
    const cli = process.env.npm_execpath
    const json = execFileSync(cli ? process.execPath : 'npm', cli ? [cli, ...args] : args, {
      cwd: project, encoding: 'utf8', timeout: 30000,
    })
    return JSON.parse(json) as CycloneDxInventory
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

async function checkAdvisories(subject: string, fetch: typeof globalThis.fetch) {
  const report = await fetchOsvVulnerabilityReport(subject, {
    async fetch(url, init) {
      const response = await fetch(url, init)
      if (!response.ok) return response
      const body = await response.json()
      if (!body || typeof body !== 'object' || Array.isArray(body)
        || Object.keys(body).some(key => key !== 'vulns')
        || (Object.hasOwn(body, 'vulns') && !Array.isArray(body.vulns))) {
        throw new Error(`OSV returned an incomplete or malformed result for ${subject}`)
      }
      return Response.json(body)
    },
  })
  const advisories = report.vulnerabilities?.map(result => {
    assert.ok(result && typeof result === 'object' && 'id' in result && typeof result.id === 'string' && result.id,
      `OSV returned an advisory without an ID for ${subject}`)
    return result.id
  }) ?? []
  return { subject, advisories }
}

/** Prepare the exact tarball's runtime inventory and dated feed evidence for the release signer. */
export async function prepareAnvilReleaseEvidence(options: PrepareEvidenceOptions) {
  const metadata = parseAnvilTarballMetadata(options.metadata)
  assert.ok(options.artefact.byteLength === metadata.size && hash(options.artefact) === metadata.sha256,
    'The tarball differs from the Anvil metadata')
  const manifest = archiveManifest(options.artefact)
  const packageSubject = canonicalNpmPackageSubject(manifest.name, manifest.version)
  assert.equal(packageSubject, `npm:${manifest.name}@${manifest.version}`)
  assert.equal(manifest.name, options.sourceManifest.name)
  assert.equal(manifest.version, options.sourceManifest.version)
  assert.equal(options.tag, `v${manifest.version}`)
  assert.match(options.commit, /^[0-9a-f]{40}$/u)
  assert.match(options.repository, /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/u)
  assert.ok(Number.isSafeInteger(options.checkedAt) && options.checkedAt >= 0)

  const inventory = await npmInventory(options, manifest)
  const root = inventory.metadata.component
  assert.equal(inventory.bomFormat, 'CycloneDX')
  assert.equal(root.version, manifest.version)
  root.name = manifest.name
  root.hashes = [{ alg: 'SHA-256', content: metadata.sha256 }]
  root.externalReferences = [
    ...(root.externalReferences ?? []).filter(ref => ref.type !== 'vcs' && ref.type !== 'distribution'),
    { type: 'vcs', url: `https://github.com/${options.repository}/tree/${options.commit}` },
    {
      type: 'distribution',
      url: `https://registry.npmjs.org/${manifest.name}/-/${manifest.name.split('/').at(-1)}-${manifest.version}.tgz`,
    },
    {
      type: 'build-meta',
      url: `https://raw.githubusercontent.com/${options.repository}/${options.commit}/package-lock.json`,
      comment: 'Runtime versions are from the release lockfile. npm installations resolve the published dependency ranges.',
    },
  ]
  const expected = new Map(Object.entries(options.lockfile.packages)
    .filter(([path, entry]) => path !== '' && entry.dev !== true)
    .map(([path, entry]) => [canonicalNpmPackageSubject(entry.name ?? path.split('node_modules/').at(-1)!, entry.version), entry]))
  const actual = inventory.components.map(component => {
    const subject = canonicalNpmPackageSubject(component.name, component.version)
    const release = expected.get(subject)
    assert.ok(release?.resolved && release.integrity, `SBOM component is missing locked registry evidence for ${subject}`)
    assert.equal(new URL(release.resolved).origin, 'https://registry.npmjs.org')
    assert.ok(component.externalReferences?.some(ref => ref.type === 'distribution' && ref.url === release.resolved))
    const [algorithm, base64] = release.integrity.split('-', 2)
    const hashAlgorithm = algorithm.toUpperCase().replace(/^SHA/u, 'SHA-')
    assert.ok(component.hashes?.some(item => item.alg === hashAlgorithm && item.content === Buffer.from(base64, 'base64').toString('hex')))
    return subject
  })
  assert.deepEqual([...new Set(actual)].sort(), [...expected.keys()].sort())

  // npm emits a fresh UUID and timestamp on every invocation. A rerun over the
  // same tagged inputs must yield identical bytes for the release signature.
  delete inventory.serialNumber
  delete inventory.metadata.timestamp
  for (const component of [root, ...inventory.components]) delete component.author
  const sbom: NpmReleaseSbom = {
    filename: metadata.filename.replace(/\.tgz$/u, '.cdx.json'),
    bytes: Buffer.from(`${JSON.stringify(inventory, null, 2)}\n`),
  }
  const fetch = options.fetch ?? globalThis.fetch
  const scans = await Promise.all([packageSubject, ...new Set(actual)].map(subject => checkAdvisories(subject, fetch)))
  return {
    sbom,
    vulnerabilityReport: {
      checkedAt: options.checkedAt,
      tarballSha256: metadata.sha256,
      sbomSha256: hash(sbom.bytes),
      ok: scans.every(scan => scan.advisories.length === 0),
      scans,
    },
  }
}

async function main() {
  const [anvilDirectory, output, repository, tag, commit] = process.argv.slice(2)
  if (!anvilDirectory || !output || !repository || !tag || !commit) {
    throw new Error('Usage: anvil-release-evidence <anvil-directory> <output-directory> <owner/repo> <tag> <commit>')
  }
  const root = fileURLToPath(new URL('../', import.meta.url))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  assert.equal(git('rev-parse', 'HEAD').trim(), commit)
  const metadata = await readFile(join(anvilDirectory, 'tarball.meta'), 'utf8')
  const { filename } = parseAnvilTarballMetadata(metadata)
  await mkdir(output, { recursive: true })
  const result = await prepareAnvilReleaseEvidence({
    directory: output,
    artefact: await readFile(join(anvilDirectory, filename)),
    metadata,
    sourceManifest: JSON.parse(git('show', `${commit}:package.json`)) as Manifest,
    lockfile: JSON.parse(git('show', `${commit}:package-lock.json`)) as Lockfile,
    repository, commit, tag,
    checkedAt: Math.floor(Date.now() / 1000),
  })
  await writeFile(join(output, result.sbom.filename), result.sbom.bytes, { flag: 'wx' })
  await writeFile(join(output, 'npm-runtime-advisories.json'), `${JSON.stringify(result.vulnerabilityReport, null, 2)}\n`, { flag: 'wx' })
  if (!result.vulnerabilityReport.ok) throw new Error('OSV reported an advisory for a runtime package in this release')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Release evidence preparation failed')
    process.exitCode = 1
  }
}
