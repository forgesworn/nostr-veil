import { createHash } from 'node:crypto'
import { canonicalPackageDigestSubject } from 'nostr-veil'
import type { CollectPackageReleaseCompanionEvidenceOptions } from 'nostr-veil'

const npmRegistry = 'https://registry.npmjs.org'
const githubIssuer = 'https://token.actions.githubusercontent.com'
const slsaProvenance = 'https://slsa.dev/provenance/v1'
const statementType = 'https://in-toto.io/Statement/v1'
const githubBuildType = 'https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1'
const fulcioOidPrefix = '1.3.6.1.4.1.57264.1'

interface VerifiedSigstoreSigner {
  identity?: {
    subjectAlternativeName?: string
    extensions?: { issuer?: string }
    oids?: readonly { oid?: { id: readonly number[] }; value: Uint8Array }[]
  }
}

export interface NpmBuildProvenanceOptions {
  packageName: string
  packageVersion: string
  artefact: Uint8Array
  source: {
    repository: string
    workflowPath: string
    tag: string
    commit: string
  }
  buildSigner: {
    identity: string
    commit: string
  }
  /** Use Sigstore's verify with the supplied log thresholds and request options. */
  verifySigstore: (
    bundle: unknown,
    options: { ctLogThreshold: number; tlogThreshold: number; retry: number; timeout: number },
  ) => Promise<VerifiedSigstoreSigner>
  fetch?: typeof globalThis.fetch
}

function field(value: unknown, name: string): unknown {
  if (typeof value !== 'object' || value === null || !Object.hasOwn(value, name)) return undefined
  return (value as Record<string, unknown>)[name]
}

// Fulcio's provider-independent extensions contain a DER-encoded UTF8String.
function derUtf8String(text: string): Buffer {
  const bytes = Buffer.from(text)
  if (bytes.length < 128) return Buffer.concat([Buffer.of(0x0c, bytes.length), bytes])
  const size = bytes.length.toString(16)
  const length = Buffer.from(size.length % 2 === 0 ? size : `0${size}`, 'hex')
  return Buffer.concat([Buffer.of(0x0c, 0x80 | length.length), length, bytes])
}

function matchesStatement(
  statement: unknown,
  expected: { purl: string; sha512: string; repository: string; ref: string; path: string; commit: string },
): boolean {
  if (field(statement, '_type') !== statementType || field(statement, 'predicateType') !== slsaProvenance) return false
  const subjects = field(statement, 'subject')
  if (!Array.isArray(subjects) || subjects.length !== 1
    || field(subjects[0], 'name') !== expected.purl
    || field(field(subjects[0], 'digest'), 'sha512') !== expected.sha512) return false

  const build = field(field(statement, 'predicate'), 'buildDefinition')
  const workflow = field(field(build, 'externalParameters'), 'workflow')
  if (field(build, 'buildType') !== githubBuildType || field(workflow, 'repository') !== expected.repository
    || field(workflow, 'ref') !== expected.ref || field(workflow, 'path') !== expected.path) return false

  const dependencies = field(build, 'resolvedDependencies')
  if (!Array.isArray(dependencies)) return false
  const sources = dependencies.filter(dependency => field(dependency, 'uri') === `git+${expected.repository}@${expected.ref}`)
  return sources.length === 1 && field(field(sources[0], 'digest'), 'gitCommit') === expected.commit
}

/** Prepare a digest-bound npm provenance check for a tagged GitHub Actions release. */
export function createNpmBuildProvenanceCheck(
  options: NpmBuildProvenanceOptions,
): Required<Pick<CollectPackageReleaseCompanionEvidenceOptions, 'subject' | 'artefactDigest' | 'verifyProvenance'>> {
  const { packageName, packageVersion, artefact, verifySigstore } = options
  const { repository, workflowPath, tag, commit } = options.source
  const { identity: buildSignerIdentity, commit: buildSignerCommit } = options.buildSigner
  if ([commit, buildSignerCommit].some(sha => sha.length !== 40 || !/^[0-9a-f]{40}$/.test(sha))) {
    throw new Error('Supply full lowercase Git SHAs for the source and signing workflow')
  }
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/.test(repository) || !/^\.github\/workflows\/[^/\s]+\.ya?ml$/.test(workflowPath)
    || !/^\S+$/.test(tag) || !buildSignerIdentity.startsWith('https://github.com/')) {
    throw new Error('Supply a GitHub repository, workflow path, release tag and signing workflow identity')
  }

  const observedBytes = Buffer.from(artefact)
  const artefactDigest = { algorithm: 'sha256', digest: createHash('sha256').update(observedBytes).digest('hex') }
  const subject = canonicalPackageDigestSubject('npm', packageName, packageVersion, artefactDigest.algorithm, artefactDigest.digest)
  const sha512 = createHash('sha512').update(observedBytes).digest()
  const integrity = `sha512-${sha512.toString('base64')}`
  const expected = {
    purl: `pkg:npm/${packageName.replace(/^@/, '%40')}@${packageVersion}`,
    sha512: sha512.toString('hex'),
    repository: `https://github.com/${repository}`,
    ref: `refs/tags/${tag}`,
    path: workflowPath,
    commit,
  }
  const callerWorkflow = `${expected.repository}/${workflowPath}@${expected.ref}`
  const fulcioPins: ReadonlyArray<readonly [number, string]> = [
    [10, buildSignerCommit], // Build Signer Digest
    [12, expected.repository], // Source Repository URI
    [13, commit], // Source Repository Digest
    [14, expected.ref], // Source Repository Ref
    [18, callerWorkflow], // Build Config URI
    [19, commit], // Build Config Digest
  ]
  const certificatePins = fulcioPins.map(([id, value]) => ({
    id: `${fulcioOidPrefix}.${id}`, value: derUtf8String(value),
  }))
  const attestationUrl = `${npmRegistry}/-/npm/v1/attestations/${encodeURIComponent(packageName)}@${encodeURIComponent(packageVersion)}`
  const fetch = options.fetch ?? globalThis.fetch

  return {
    subject,
    artefactDigest,
    async verifyProvenance(version, context) {
      if (context.subject !== subject || version.name !== packageName || version.version !== packageVersion
        || version.dist?.integrity !== integrity) return false

      try {
        const response = await fetch(attestationUrl, {
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
        })
        if (!response.ok) return false
        const attestations = field(await response.json(), 'attestations')
        if (!Array.isArray(attestations)) return false
        const builds = attestations.filter(entry => field(entry, 'predicateType') === slsaProvenance)
        if (builds.length !== 1) return false

        const bundle = field(builds[0], 'bundle')
        const envelope = field(bundle, 'dsseEnvelope')
        const payload = field(envelope, 'payload')
        if (field(bundle, 'messageSignature') !== undefined
          || field(envelope, 'payloadType') !== 'application/vnd.in-toto+json' || typeof payload !== 'string') return false
        const signer = await verifySigstore(bundle, { ctLogThreshold: 1, tlogThreshold: 1, retry: 0, timeout: 5_000 })
        const identity = signer.identity
        if (identity?.subjectAlternativeName !== buildSignerIdentity || identity.extensions?.issuer !== githubIssuer) return false
        const extensions = identity.oids ?? []
        for (const pin of certificatePins) {
          const matches = extensions.filter(extension => extension.oid?.id.join('.') === pin.id)
          if (matches.length !== 1 || !pin.value.equals(matches[0].value)) return false
        }

        const bytes = Buffer.from(payload, 'base64')
        if (bytes.toString('base64') !== payload) return false
        const statement: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
        return matchesStatement(statement, expected)
      } catch {
        return false
      }
    },
  }
}
