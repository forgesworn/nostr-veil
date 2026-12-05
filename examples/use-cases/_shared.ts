import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  aggregateEventContributions,
  computeCircleId,
  contributeEventAssertion,
  signEvent,
  validateAssertionStrict,
  verifyDeploymentPolicy,
  verifyFederation,
  verifyProof,
} from 'nostr-veil'
import type {
  AggregateTagValue,
  ContributionBounds,
  EventTemplate,
  FederationVerification,
  ProofVerification,
  SignedEvent,
  TrustCircle,
  UseCaseDeploymentPolicy,
  ValidationResult,
} from 'nostr-veil'

export type AssertionTemplate = EventTemplate

export interface ExampleKey {
  priv: string
  pub: string
}

export interface AssertionUseCaseResult {
  slug: string
  syntax: ValidationResult
  proof: ProofVerification
  assertion: AssertionTemplate
}

export interface FederationUseCaseResult {
  slug: string
  proof: FederationVerification
  events: AssertionTemplate[]
}

export type UseCaseResult = AssertionUseCaseResult | FederationUseCaseResult

export const proofVersion = 'v2' as const
export const externalProfileKind = '0'
export const exampleNow = 1_778_000_000

export const keys: ExampleKey[] = ['11', '22', '33', '44'].map(byte => {
  const priv = byte.repeat(32)
  return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
})

export const defaultMembers = keys.slice(0, 3)
export const subjectPubkey = keys[3].pub
export const authorPubkey = keys[0].pub
/** A pubkey that is in none of the example circles, for assertions whose circles together span every example key. */
export const outsideSubjectPubkey = bytesToHex(schnorr.getPublicKey(hexToBytes('55'.repeat(32))))
/** Members who do not sign in some examples, so that the signers do not fill the ring. */
export const quietMembers: ExampleKey[] = ['66', '77'].map(byte => {
  const priv = byte.repeat(32)
  return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
})
/**
 * Members who do not contribute in an example. A count equal to the size of
 * its ring shows that every member signed, so the flag examples add these
 * members to keep the ring larger than the count.
 */
export const nonSignerPubkeys = ['66', '77', '88', '99', 'aa'].map(byte =>
  bytesToHex(schnorr.getPublicKey(hexToBytes(byte.repeat(32)))),
)

/** Keys for an example ring larger than the shared ones: each private key is one byte repeated 32 times. */
export function exampleKeys(bytes: string[]): ExampleKey[] {
  return bytes.map(byte => {
    const priv = byte.repeat(32)
    return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
  })
}

export function memberIndex(circle: TrustCircle, pubkey: string): number {
  const index = circle.members.indexOf(pubkey)
  if (index === -1) throw new Error('pubkey is not a member of this circle')
  return index
}

export function withCreatedAt<T extends AssertionTemplate>(assertion: T): T & { created_at: number } {
  assertion.created_at = exampleNow
  return assertion as T & { created_at: number }
}

function tagValue(assertion: AssertionTemplate, name: string): string | undefined {
  return assertion.tags.find(tag => tag[0] === name)?.[1]
}

function ringCircleId(assertion: AssertionTemplate): string | undefined {
  const ring = assertion.tags.find(tag => tag[0] === 'veil-ring')?.slice(1)
  return ring === undefined ? undefined : computeCircleId(ring)
}

export function verifyUseCaseAssertion(
  slug: string,
  assertion: AssertionTemplate,
  expected: {
    kind: number
    subject: string
    subjectTag: 'p' | 'e' | 'a' | 'k'
    subjectTagValue?: string
    circleId: string
    minDistinctSigners: number
    freshAfter?: number
    /** The aggregate the event must be published with. Median unless the use case says otherwise. */
    requireAggregate?: AggregateTagValue
    /** Bounds on each contribution, for use cases where one value can move the result. */
    contributionBounds?: ContributionBounds
  },
): AssertionUseCaseResult {
  const syntax = validateAssertionStrict(assertion)
  // The publisher chooses veil-agg, so name the function this use case expects:
  // the same signatures republished as a max would otherwise verify too.
  const proof = verifyProof(assertion, {
    requireProofVersion: proofVersion,
    requireAggregate: expected.requireAggregate ?? 'median',
    ...(expected.contributionBounds === undefined ? {} : { contributionBounds: expected.contributionBounds }),
  })
  const errors = [...syntax.errors, ...proof.errors]

  if (assertion.kind !== expected.kind) {
    errors.push(`expected kind ${expected.kind}, got ${assertion.kind}`)
  }
  if (tagValue(assertion, 'd') !== expected.subject) {
    errors.push('d tag does not match expected subject')
  }
  if (tagValue(assertion, expected.subjectTag) !== (expected.subjectTagValue ?? expected.subject)) {
    errors.push(`${expected.subjectTag} tag does not match expected subject hint`)
  }
  if (ringCircleId(assertion) !== expected.circleId) {
    errors.push('veil-ring does not match expected circle')
  }
  if (proof.distinctSigners < expected.minDistinctSigners) {
    errors.push(`expected at least ${expected.minDistinctSigners} distinct signers`)
  }
  if (expected.freshAfter !== undefined && (assertion.created_at ?? 0) < expected.freshAfter) {
    errors.push('assertion is outside the accepted freshness window')
  }

  if (!syntax.valid || !proof.valid || errors.length > 0) {
    throw new Error(`${slug} verification failed: ${errors.join('; ')}`)
  }

  return { slug, syntax, proof, assertion }
}

export function verifyFederatedUseCase(
  slug: string,
  events: AssertionTemplate[],
  expected: {
    kind: number
    subject: string
    scope: string
    minDistinctSigners: number
  },
): FederationUseCaseResult {
  const proof = verifyFederation(events, { requireAggregate: 'median' })
  const errors = [...proof.errors]

  if (!events.every(event => event.kind === expected.kind)) {
    errors.push(`all events must be kind ${expected.kind}`)
  }
  if (proof.subject !== expected.subject) {
    errors.push('federation subject does not match expected subject')
  }
  if (proof.scope !== expected.scope) {
    errors.push('federation scope does not match expected scope')
  }
  if (proof.distinctSigners < expected.minDistinctSigners) {
    errors.push(`expected at least ${expected.minDistinctSigners} distinct federation signers`)
  }

  if (!proof.valid || errors.length > 0) {
    throw new Error(`${slug} verification failed: ${errors.join('; ')}`)
  }

  return { slug, proof, events }
}

export function signScopedCount(
  circle: TrustCircle,
  subject: string,
  signers: readonly ExampleKey[],
  publisher: ExampleKey,
): SignedEvent {
  const contributions = signers.map(signer => contributeEventAssertion(
    circle, subject, { rank: 1 }, signer.priv, memberIndex(circle, signer.pub), { proofVersion },
  ))
  return signEvent({
    ...aggregateEventContributions(circle, subject, contributions, {
      proofVersion,
      aggregate: 'sum',
      contributionBounds: { rank: { min: 1, max: 1, integer: true, required: true } },
    }),
    created_at: exampleNow,
  }, publisher.priv)
}

/** Apply a trusted round configuration to the complete set of final assertions. */
export function verifyScopedCount(
  assertions: readonly SignedEvent[],
  policy: UseCaseDeploymentPolicy,
  expectedScope: string,
  circlesByPublisher: ReadonlyMap<string, string>,
  now: number,
): FederationVerification | undefined {
  if (assertions.length !== circlesByPublisher.size) return undefined

  const verification = verifyDeploymentPolicy(assertions, policy, { now })
  const { events: checked, federation } = verification.profileVerification
  if (!verification.valid || federation?.scope !== expectedScope) return undefined

  const publishers = new Set(assertions.map(event => event.pubkey))
  if (publishers.size !== circlesByPublisher.size) return undefined

  return checked.every(({ circleId }, index) => circlesByPublisher.get(assertions[index].pubkey) === circleId)
    ? federation
    : undefined
}

export function printResult(result: UseCaseResult): void {
  console.log(`${result.slug}: proof=${result.proof.valid ? 'yes' : 'no'}`)
}
