import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { prepareAnvilReleaseEvidence } from '../../examples/anvil-release-evidence.js'

const manifest = {
  name: 'veil-inventory-fixture',
  version: '1.2.3',
  license: 'MIT',
  dependencies: { example: '^2.0.0' },
  devDependencies: { 'dev-example': '^3.0.0' },
}
const integrity = `sha512-${Buffer.alloc(64, 1).toString('base64')}`
const lockfile = {
  name: manifest.name,
  version: '1.0.0',
  lockfileVersion: 3,
  requires: true,
  packages: {
    '': { ...manifest, version: '1.0.0' },
    'node_modules/example': {
      version: '2.3.4', license: 'MIT', integrity,
      resolved: 'https://registry.npmjs.org/example/-/example-2.3.4.tgz',
    },
    'node_modules/dev-example': {
      version: '3.0.1', license: 'MIT', integrity, dev: true,
      // A development tool also uses the library's runtime dependency.
      dependencies: { example: '^2.0.0' },
      resolved: 'https://registry.npmjs.org/dev-example/-/dev-example-3.0.1.tgz',
    },
  },
}

async function withArtefact(
  run: (dir: string, artefact: Buffer, metadata: string, sha256: string) => Promise<void>,
  packaged: { name: string; version: string } = manifest,
) {
  const dir = await mkdtemp(join(process.cwd(), '.anvil-evidence-'))
  try {
    await mkdir(join(dir, 'package'))
    await writeFile(join(dir, 'package/package.json'), JSON.stringify(packaged))
    const artefact = execFileSync('tar', ['-czf', '-', '-C', dir, 'package'])
    const sha256 = createHash('sha256').update(artefact).digest('hex')
    const metadata = `filename=${packaged.name}-${packaged.version}.tgz\nsize=${artefact.length}\nsha256=${sha256}\n`
    await run(dir, artefact, metadata, sha256)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

describe('Anvil runtime release evidence', () => {
  it('can inventory the current release lockfile before publication', async () => {
    const source = JSON.parse(await readFile('package.json', 'utf8'))
    const locked = JSON.parse(await readFile('package-lock.json', 'utf8'))
    await withArtefact(async (directory, artefact, metadata) => {
      const { vulnerabilityReport } = await prepareAnvilReleaseEvidence({
        directory, artefact, metadata, sourceManifest: source, lockfile: locked,
        repository: 'forgesworn/nostr-veil', commit: 'ab'.repeat(20), tag: `v${source.version}`,
        checkedAt: 1_780_000_000, fetch: async () => new Response('{}'),
      })
      const subjects = vulnerabilityReport.scans.map(scan => scan.subject)
      for (const name of Object.keys(source.dependencies)) {
        expect(subjects).toContain(`npm:${name}@${locked.packages['node_modules/' + name].version}`)
      }
    }, source)
  })

  it('keeps a runtime package shared with a development tool in the SBOM and OSV queries', async () => {
    await withArtefact(async (directory, artefact, metadata, sha256) => {
      const fetch = vi.fn(async () => new Response('{}'))
      const options = {
        directory, artefact, metadata, sourceManifest: manifest, lockfile,
        repository: 'forgesworn/fixture', commit: 'ab'.repeat(20), tag: 'v1.2.3', checkedAt: 1_780_000_000, fetch,
      }
      const first = await prepareAnvilReleaseEvidence(options)
      const second = await prepareAnvilReleaseEvidence(options)
      expect(second.sbom.bytes).toEqual(first.sbom.bytes)
      expect(first.sbom.filename).toBe('veil-inventory-fixture-1.2.3.cdx.json')
      const bom = JSON.parse(Buffer.from(first.sbom.bytes).toString('utf8'))
      expect(bom.metadata.component).toMatchObject({
        name: manifest.name, version: manifest.version, hashes: [{ alg: 'SHA-256', content: sha256 }],
      })
      expect(bom.components).toMatchObject([{ name: 'example', version: '2.3.4' }])
      expect(bom.components).toHaveLength(1)
      expect(first.vulnerabilityReport).toMatchObject({
        checkedAt: options.checkedAt, tarballSha256: sha256, ok: true,
        scans: [
          { subject: 'npm:veil-inventory-fixture@1.2.3', advisories: [] },
          { subject: 'npm:example@2.3.4', advisories: [] },
        ],
      })
      expect(fetch.mock.calls).toHaveLength(4)
    })
  })

  it('refuses unverified archive bytes, changed dependency declarations and an incomplete vulnerability feed', async () => {
    await withArtefact(async (directory, artefact, metadata) => {
      const fetch = vi.fn(async () => new Response(JSON.stringify({ next_page_token: 'pending' })))
      const options = {
        directory, artefact, metadata, sourceManifest: manifest, lockfile,
        repository: 'forgesworn/fixture', commit: 'ab'.repeat(20), tag: 'v1.2.3', checkedAt: 1_780_000_000, fetch,
      }
      await expect(prepareAnvilReleaseEvidence({ ...options, artefact: Buffer.from('different') })).rejects.toThrow(/tarball/i)
      await expect(prepareAnvilReleaseEvidence({
        ...options, sourceManifest: { ...manifest, dependencies: { example: '^3.0.0' } },
      })).rejects.toThrow(/dependencies/)
      expect(fetch).not.toHaveBeenCalled()
      await expect(prepareAnvilReleaseEvidence(options)).rejects.toThrow(/incomplete/i)
    })
  })
})
