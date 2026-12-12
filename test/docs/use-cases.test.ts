import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = process.cwd()
const docsDir = join(root, 'docs/use-case-pages')
const exampleDir = join(root, 'examples/use-cases')
const relayChecksPath = join(root, 'docs/use-case-relay-checks.json')
const admissionRelayChecksPath = join(root, 'docs/admission-gate-relay-check.json')
const companionEvidenceChecksPath = join(root, 'docs/companion-evidence-checks.json')
const publicUseCasesDir = join(root, 'demo/public/use-cases')

const readText = (path: string) => readFileSync(path, 'utf8')
const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const stripTokenSpans = (value: string) =>
  value.replace(/<span class="tok-[^"]+">([^<]*)<\/span>/g, '$1')

const slugs = readdirSync(docsDir)
  .filter(file => file.endsWith('.md'))
  .map(file => basename(file, '.md'))
  .sort()

const detailPagePaths = slugs.map(slug => join(publicUseCasesDir, slug, 'index.html'))
/** The tests that run every worked example take longer as the atlas grows. */
const EVERY_EXAMPLE_TIMEOUT = Math.max(60_000, slugs.length * 3_000)
const publicPagePaths = [join(publicUseCasesDir, 'index.html'), ...detailPagePaths]
const requiredImplementationSections = [
  'Subject design',
  'What to publish',
  'What to verify',
  'What not to claim',
  'Failure handling',
]

describe('public use-case pages', () => {
  it('publishes a generated detail page for every use-case source', () => {
    expect(slugs).toHaveLength(75)

    for (const pagePath of detailPagePaths) {
      expect(existsSync(pagePath), pagePath).toBe(true)
    }
  })

  it('links the atlas to local worked examples instead of local Markdown sources', () => {
    const atlas = readText(join(publicUseCasesDir, 'index.html'))

    for (const slug of slugs) {
      expect(atlas).toContain(`href="./${slug}/"`)
      expect(atlas).toContain(`href="../#example/${slug}"`)
      expect(readText(join(publicUseCasesDir, slug, 'index.html'))).toContain(`href="../../#example/${slug}"`)
    }

    for (const pagePath of publicPagePaths) {
      expect(readText(pagePath), pagePath).not.toMatch(/href="(?!https:\/\/)[^"]+\.md"/)
    }
  })

  it('shows the number of worked examples in the atlas header', () => {
    const atlas = readText(join(publicUseCasesDir, 'index.html'))
    const count = /<strong>(\d+)<\/strong>\s*<span>worked use cases<\/span>/.exec(atlas)?.[1]

    expect(count).toBe(String(slugs.length))
  })

  it('shows private admission among the supported People workflows', () => {
    const atlas = readText(join(publicUseCasesDir, 'index.html'))
    const people = atlas.slice(atlas.indexOf('id="people"'), atlas.indexOf('id="roles"'))
    const page = readText(join(publicUseCasesDir, 'relay-community-admission', 'index.html'))

    expect(people).toContain('href="./relay-community-admission/"')
    expect(people).toContain('private session with staged, rate-limited and revocable writes')
    expect(page).toContain('<h2>Private membership gate</h2>')
    expect(page).toContain('href="https://github.com/forgesworn/nostr-veil/blob/main/examples/anonymous-admission-community.ts"')
    expect(page).toContain('The private membership gate runs in the local HTTP integration.')
  })

  it('keeps internal positioning notes out of public pages', () => {
    const internalTerms = /\b(?:PAS|PRINCE|Recall|recall\.trotters|sales|storytelling|positioning)\b/i

    for (const pagePath of publicPagePaths) {
      expect(readText(pagePath), pagePath).not.toMatch(internalTerms)
    }
  })

  it('keeps generated detail pages usable with sticky headers and mobile layouts', () => {
    for (const pagePath of detailPagePaths) {
      const page = readText(pagePath)

      expect(page).toContain('scroll-margin-top: 88px;')
      expect(page).toContain('html, body { overflow-x: hidden; }')
      expect(page).toContain('article { order: 1; padding: 22px; }')
      expect(page).toContain('.side-nav { order: 2; }')
    }
  })

  it('publishes implementation sections on every generated detail page', () => {
    for (const pagePath of detailPagePaths) {
      const page = readText(pagePath)

      for (const section of requiredImplementationSections) {
        expect(page, `${pagePath} is missing ${section}`).toContain(`<h2>${section}</h2>`)
      }
    }
  })

  it('renders worked examples from the executable example files', () => {
    for (const slug of slugs) {
      const page = readText(join(publicUseCasesDir, slug, 'index.html'))
      const example = readText(join(exampleDir, `${slug}.ts`))
      const resultLine = example.split('\n').find(line => line.startsWith('export const result'))

      expect(page).not.toContain('use-case-example:')
      expect(resultLine, `${slug} executable example has no exported result`).toBeDefined()
      expect(stripTokenSpans(page), `${slug} page does not render the executable example`).toContain(
        escapeHtml(resultLine!),
      )
    }
  })

  it('syntax highlights executable TypeScript examples', () => {
    for (const pagePath of detailPagePaths) {
      const page = readText(pagePath)

      expect(page, pagePath).toContain('class="language-ts"')
      expect(page, pagePath).toContain('<span class="tok-keyword">import</span>')
      expect(page, pagePath).toContain('<span class="tok-keyword">export</span>')
      expect(page, pagePath).toContain('class="tok-string"')
      expect(page, pagePath).toContain('class="tok-fn"')
    }
  })

  it('links worked examples to their canonical runnable source', () => {
    for (const slug of slugs) {
      const page = readText(join(publicUseCasesDir, slug, 'index.html'))

      expect(page, slug).toContain(`data-example-slug="${slug}"`)
      expect(page, slug).toContain(
        `href="https://github.com/forgesworn/nostr-veil/blob/main/examples/use-cases/${slug}.ts"`,
      )
      expect(page, slug).toContain(
        'href="https://github.com/forgesworn/nostr-veil/blob/main/examples/use-cases/_shared.ts"',
      )
      expect(page, slug).toContain('data-copy-code')
    }
  })

  it('publishes live relay evidence for every worked example', () => {
    const report = JSON.parse(readText(relayChecksPath)) as {
      relay: string
      checkedAt: string
      summary: { useCases: number, passed: number }
      useCases: Array<{ slug: string, status: string, eventIds: string[], checks: { profile: boolean } }>
    }

    expect(report.relay).toBe('wss://relay.primal.net')
    expect(report.summary.useCases).toBe(slugs.length)
    expect(report.summary.passed).toBe(slugs.length)
    expect(Number.isNaN(Date.parse(report.checkedAt))).toBe(false)

    for (const slug of slugs) {
      const check = report.useCases.find(useCase => useCase.slug === slug)
      const page = readText(join(publicUseCasesDir, slug, 'index.html'))

      expect(check, `${slug} is missing live relay evidence`).toBeDefined()
      expect(check?.status, slug).toBe('pass')
      expect(check?.checks.profile, slug).toBe(true)
      expect(check?.eventIds.every(id => /^[0-9a-f]{64}$/.test(id)), slug).toBe(true)
      expect(page, slug).toContain('<h2>Live relay test</h2>')
      expect(page, slug).toContain('wss://relay.primal.net')
      expect(page, slug).toContain('Deployment profile verifier passes')
      expect(page, slug).toContain(check!.eventIds[0].slice(0, 12))
    }
  })

  it('publishes live relay evidence for the admission gate handshake', () => {
    const report = JSON.parse(readText(admissionRelayChecksPath)) as {
      relay: string
      checkedAt: string
      status: string
      events: { bundleEventId: string, bundleEventKind: number, vouchEventId: string, vouchKind: number }
      checks: {
        admissionVerification: boolean
        bundleFetched: boolean
        bundleSignature: boolean
        bundleTransportSignature: boolean
        localAdmission: boolean
        presentationVerification: boolean
        vouchFetched: boolean
        vouchKind30382: boolean
        vouchNostrSignature: boolean
        vouchTagsUnchanged: boolean
      }
      result: { decision: string, valid: boolean }
    }
    const page = readText(join(publicUseCasesDir, 'relay-community-admission', 'index.html'))

    expect(report.relay).toBe('wss://relay.primal.net')
    expect(report.status).toBe('pass')
    expect(Number.isNaN(Date.parse(report.checkedAt))).toBe(false)
    expect(report.events.vouchKind).toBe(30382)
    expect(report.events.bundleEventKind).toBe(30078)
    expect(report.events.vouchEventId).toMatch(/^[0-9a-f]{64}$/)
    expect(report.events.bundleEventId).toMatch(/^[0-9a-f]{64}$/)
    expect(report.result.valid).toBe(true)
    expect(report.result.decision).toBe('admit')
    expect(Object.values(report.checks).every(Boolean)).toBe(true)
    expect(page).toContain('<h2>Live admission gate test</h2>')
    expect(page).toContain('NIP-85 kind 30382 vouch')
    expect(page).toContain('NIP-78 kind 30078 carrier')
    expect(page).toContain('verifyAdmissionRequest() admits the fetched material')
    expect(page).toContain(report.events.vouchEventId.slice(0, 12))
    expect(page).toContain(report.events.bundleEventId.slice(0, 12))
  })

  it.each(['anonymous-credential-attestation-cosigning', 'anonymous-group-decisions'])('records %s as one public assertion with three signers from a six-member circle', slug => {
    const report = JSON.parse(readText(relayChecksPath)) as { useCases: Array<{ slug: string }> }
    const check = report.useCases.find(useCase => useCase.slug === slug)

    expect(check).toMatchObject({
      status: 'pass',
      events: 1,
      accepted: 1,
      fetched: 1,
      proof: { valid: true, distinctSigners: 3, circleSize: 6 },
    })
  })

  it('publishes the adversarial safety matrix on every worked example', () => {
    const requiredChecks = [
      'Tampered metric',
      'Wrong subject',
      'Proof downgrade',
      'Duplicate signer',
      'Aggregate swap',
      'Unknown circle',
      'Unsigned policy',
      'Relay mutation',
      'verifyProductionDeployment()',
    ]

    for (const slug of slugs) {
      const page = readText(join(publicUseCasesDir, slug, 'index.html'))

      expect(page, slug).toContain('<h2>Safety checks</h2>')
      expect(page, slug).toContain('validateUseCaseProfileDefinition()')
      expect(page, slug).toContain('proofClaims')
      expect(page, slug).toContain('proofLimitations')
      expect(page, slug).toContain('requiredControls')
      expect(page, slug).toContain('recommendedActions')
      for (const check of requiredChecks) {
        expect(page, `${slug} is missing ${check}`).toContain(check)
      }
    }
  })

  it('publishes the NIP-85 kind reference on every worked example', () => {
    for (const slug of slugs) {
      const page = readText(join(publicUseCasesDir, slug, 'index.html'))

      expect(page, slug).toContain('<h2>NIP-85 kind reference</h2>')
      expect(page, slug).toContain('30382')
      expect(page, slug).toContain('User assertion')
      expect(page, slug).toContain('30385')
      expect(page, slug).toContain('NIP-73/external identifier assertion')
      expect(page, slug).toContain('https://nips.nostr.com/85')
    }
  })

  it('shows companion evidence controls for off-chain supported profiles', () => {
    const expectations = [
      [
        'release-package-maintainer-reputation',
        ['npm-provenance', 'sbom', 'vulnerability-feed'],
        'resolvePackageReleaseCompanionEvidence',
        'collectPackageReleaseCompanionEvidence',
      ],
      [
        'nip05-domain-service-provider-trust',
        ['nip05-resolution', 'https-probe', 'dns-owner-check'],
        'resolveNip05DomainCompanionEvidence',
        'collectNip05DomainCompanionEvidence',
      ],
      [
        'list-labeler-moderation-list-reputation',
        ['list-revision-fetch', 'sample-review', 'correction-channel'],
        'resolveListLabelerCompanionEvidence',
        'collectListLabelerCompanionEvidence',
      ],
    ] as const

    for (const [slug, evidenceIds, resolverName, collectorName] of expectations) {
      const source = readText(join(docsDir, `${slug}.md`))
      const page = readText(join(publicUseCasesDir, slug, 'index.html'))

      expect(source, slug).toContain('## Companion evidence')
      expect(page, slug).toContain('<h2>Companion evidence</h2>')
      expect(page, slug).toContain('verifyProductionDeployment')
      expect(source, `${slug} source missing resolver helper`).toContain(resolverName)
      expect(page, `${slug} page missing resolver helper`).toContain(resolverName)
      expect(source, `${slug} source missing collector helper`).toContain(collectorName)
      expect(page, `${slug} page missing collector helper`).toContain(collectorName)
      for (const evidenceId of evidenceIds) {
        expect(source, `${slug} source missing ${evidenceId}`).toContain(evidenceId)
        expect(page, `${slug} page missing ${evidenceId}`).toContain(evidenceId)
      }
    }
  })

  it('publishes companion evidence smoke-test results for off-chain supported profiles', () => {
    const report = JSON.parse(readText(companionEvidenceChecksPath)) as {
      mode: string
      summary: { useCases: number, passed: number }
      useCases: Array<{ slug: string, status: string, subject: string, evidence: Array<{ id: string, status: string }> }>
    }

    expect(report.mode).toBe('fixture-dry-run')
    expect(report.summary.useCases).toBe(3)
    expect(report.summary.passed).toBe(3)

    for (const useCase of report.useCases) {
      const page = readText(join(publicUseCasesDir, useCase.slug, 'index.html'))

      expect(useCase.status, useCase.slug).toBe('pass')
      expect(useCase.evidence.every(item => item.status === 'pass'), useCase.slug).toBe(true)
      expect(page, useCase.slug).toContain('<h2>Companion evidence smoke test</h2>')
      expect(page, useCase.slug).toContain('npm run test:companion-evidence')
      expect(page, useCase.slug).toContain(useCase.subject)
      for (const item of useCase.evidence) {
        expect(page, `${useCase.slug} is missing ${item.id}`).toContain(`${item.id}: ${item.status}`)
      }
    }
  })
})

describe('use-case source pages', () => {
  it('answers the implementation questions developers need on every page', () => {
    for (const slug of slugs) {
      const page = readText(join(docsDir, `${slug}.md`))

      for (const section of requiredImplementationSections) {
        expect(page, `${slug} is missing ${section}`).toContain(`## ${section}`)
      }
    }
  })

  it('references one canonical executable example per use case', () => {
    for (const slug of slugs) {
      const page = readText(join(docsDir, `${slug}.md`))
      const examplePath = join(exampleDir, `${slug}.ts`)

      expect(page, `${slug} does not include its executable example`).toContain(
        `<!-- use-case-example: ${slug} -->`,
      )
      expect(existsSync(examplePath), `${slug} executable example is missing`).toBe(true)
    }
  })
})

describe('executable use-case examples', () => {
  it('runs the canonical use-case examples', { timeout: EVERY_EXAMPLE_TIMEOUT }, () => {
    const output = execFileSync('npx', ['tsx', join(root, 'examples/use-cases.ts')], {
      cwd: root,
      encoding: 'utf8',
    })

    for (const slug of slugs) {
      expect(output).toContain(`${slug}: proof=yes`)
    }
  })

  it('dry-runs the live relay harness without publishing', { timeout: EVERY_EXAMPLE_TIMEOUT }, () => {
    const output = execFileSync('npx', ['tsx', join(root, 'examples/use-cases-relay.ts'), '--dry-run'], {
      cwd: root,
      encoding: 'utf8',
    })

    for (const slug of slugs) {
      expect(output).toContain(`${slug}: local=yes signed=yes`)
      expect(output).toContain(`${slug}: local=yes signed=yes tags=yes proof=yes profile=yes`)
    }
  })

  it('dry-runs the companion evidence harness without network side effects', { timeout: 30_000 }, () => {
    const output = execFileSync('npm', ['run', 'test:companion-evidence'], {
      cwd: root,
      encoding: 'utf8',
    })

    expect(output).toContain('release-package-maintainer-reputation: status=pass')
    expect(output).toContain('nip05-domain-service-provider-trust: status=pass')
    expect(output).toContain('list-labeler-moderation-list-reputation: status=pass')
    expect(output).toContain('summary: 3/3 companion evidence checks passed (fixture-dry-run)')
  })
})

describe('demo use-case generation scripts', () => {
  it('regenerates pages before local dev and production builds', () => {
    const packageJson = JSON.parse(readText(join(root, 'demo/package.json'))) as {
      scripts: Record<string, string>
    }

    expect(packageJson.scripts['build:use-cases']).toBe('node ../scripts/build-use-case-pages.mjs')
    expect(packageJson.scripts.prebuild).toBe('npm run build:use-cases')
    expect(packageJson.scripts.predev).toBe('npm run build:use-cases')
  })
})
