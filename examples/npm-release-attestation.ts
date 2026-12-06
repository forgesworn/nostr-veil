import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { createAttestation, isValid, parseAttestation, TYPES, validateAttestation } from 'nostr-attestations'
import { canonicalNpmPackageSubject, canonicalPackageDigestSubject, verifySignedEvent } from 'nostr-veil'
import type { CompanionEvidence, SignedEvent, UnsignedEvent } from 'nostr-veil'
import type { GitHubReleaseAssetEvidenceOptions } from './github-release-asset-evidence.js'

export const NIP_VA_RELEASE_PROVENANCE_ID = 'nip-va-release-provenance'
export type NpmReleaseArtefact = Omit<GitHubReleaseAssetEvidenceOptions, 'checkedAt' | 'fetch'>

export interface VerifyNpmReleaseAttestationOptions extends NpmReleaseArtefact {
  attestation: unknown
  trustedPublisher: string
  checkedAt?: number
}

function releaseClaim(release: NpmReleaseArtefact) {
  const { repository, tag, commit, assetName, packageName, packageVersion } = release
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/u.test(repository) || !/^\S+$/u.test(tag)
    || !/^[A-Za-z0-9_.+-]+\.tgz$/u.test(assetName) || commit.length !== 40 || !/^[0-9a-f]{40}$/u.test(commit)) {
    throw new Error('Supply an exact GitHub repository, tag, commit and npm tarball name')
  }
  if (canonicalNpmPackageSubject(packageName, packageVersion) !== `npm:${packageName}@${packageVersion}`) {
    throw new Error('Supply the canonical npm package name and exact version')
  }

  const sha256 = release.sha256.trim().toLowerCase()
  return {
    subject: canonicalPackageDigestSubject('npm', packageName, packageVersion, 'sha256', sha256),
    claim: {
      version: 1,
      artefact: { registry: 'npm', name: packageName, version: packageVersion, filename: assetName, sha256, size: release.artefact.byteLength },
      source: { repository, tag, commit },
    },
  }
}

function unixTimestamp(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0
}

/** Build a NIP-VA provenance record for an exact Anvil release tarball. */
export function createNpmReleaseAttestation(
  release: NpmReleaseArtefact,
  createdAt = Math.floor(Date.now() / 1000),
): UnsignedEvent {
  const { subject, claim } = releaseClaim(release)
  if (!unixTimestamp(createdAt)) throw new Error('Supply a Unix timestamp in seconds')
  if (createHash('sha256').update(release.artefact).digest('hex') !== claim.artefact.sha256) {
    throw new Error('The release tarball does not match the pinned SHA-256')
  }
  return {
    ...createAttestation({ type: TYPES.PROVENANCE, identifier: subject, content: JSON.stringify(claim) }),
    created_at: createdAt,
  }
}

/** Verify a first-party NIP-VA record against independently supplied release pins. */
export function verifyNpmReleaseAttestation(options: VerifyNpmReleaseAttestationOptions): CompanionEvidence {
  const { subject, claim } = releaseClaim(options)
  const checkedAt = options.checkedAt ?? Math.floor(Date.now() / 1000)
  const evidence = (status: CompanionEvidence['status'], summary: string): CompanionEvidence => ({
    id: NIP_VA_RELEASE_PROVENANCE_ID, subject, checkedAt, status, summary,
  })
  if (!unixTimestamp(checkedAt) || options.trustedPublisher.length !== 64 || !/^[0-9a-f]{64}$/u.test(options.trustedPublisher)) {
    return evidence('fail', 'The release verifier needs a pinned Nostr public key and a Unix timestamp')
  }
  if (createHash('sha256').update(options.artefact).digest('hex') !== claim.artefact.sha256) {
    return evidence('fail', 'The observed tarball does not match the pinned SHA-256')
  }

  try {
    if (typeof options.attestation !== 'object' || options.attestation === null) {
      return evidence('fail', 'The signed NIP-VA release record is missing')
    }
    const { id, sig, pubkey, kind, created_at, tags, content } = options.attestation as SignedEvent
    const event = { id, sig, pubkey, kind, created_at, tags, content }
    if (pubkey !== options.trustedPublisher || !unixTimestamp(created_at) || created_at > checkedAt
      || !Array.isArray(tags) || tags.length > 32 || typeof content !== 'string' || content.length > 4_096
      || !verifySignedEvent(event)) {
      return evidence('fail', 'The record has an invalid signature, publisher or timestamp')
    }
    if (!tags.every(tag => Array.isArray(tag) && tag.every(value => typeof value === 'string'))
      || !validateAttestation(event).valid) {
      return evidence('fail', 'The signed release record is malformed')
    }
    for (const name of ['d', 'type', 'status', 'expiration', 'valid_from', 'valid_to']) {
      const tagsWithName = tags.filter(tag => tag[0] === name)
      if (tagsWithName.length > 1) return evidence('fail', 'The signed release record has ambiguous tags')
    }
    const parsed = parseAttestation(event)
    if (parsed?.type !== TYPES.PROVENANCE || parsed.identifier !== subject
      || parsed.assertionId !== null || parsed.assertionAddress !== null
      || ![parsed.expiration, parsed.validFrom, parsed.validTo].every(value => value === null || unixTimestamp(value))
      || !isValid(event, checkedAt).valid) {
      return evidence('fail', 'The signed NIP-VA record is inactive or names a different subject')
    }
    if (!isDeepStrictEqual(JSON.parse(content), claim)) {
      return evidence('fail', 'The signed record does not match the pinned release')
    }
    return evidence('pass', 'The pinned Nostr publisher signed the exact tarball and source revision')
  } catch {
    return evidence('fail', 'The signed NIP-VA release record is malformed')
  }
}
