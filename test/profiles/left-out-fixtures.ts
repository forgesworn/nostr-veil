// Inputs for the tests of fields left out in the profiles layer, all made with the library's
// own builders before any test holds a field on Object.prototype.
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  ANONYMOUS_GROUP_DECISIONS_PROFILE,
  FEDERATED_MODERATION_PROFILE,
  RELAY_COMMUNITY_ADMISSION_PROFILE,
  aggregateContributions,
  aggregateEventContributions,
  canonicalNpmPackageSubject,
  contributeAssertion,
  contributeEventAssertion,
  createAdmissionChallenge,
  createAdmissionPresentation,
  createCircleManifest,
  createDeploymentPolicy,
  createSignedDeploymentBundle,
  createTrustCircle,
  packageReleaseCompanionEvidenceRequirements,
  signEvent,
} from '../../src/index.js'
import type { AggregateOptions, CompanionEvidence, CompanionEvidenceStatus, EventTemplate, TrustCircle, UseCaseDeploymentPolicy } from '../../src/index.js'

type Key = { priv: string, pub: string }
const key = (byte: string): Key => {
  const priv = byte.repeat(32)
  return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
}

export const NOW = Math.floor(Date.now() / 1000)
export const T_OLD = NOW - 5_000
export const K = {
  a1: key('11'), a2: key('22'), a3: key('33'),
  b1: key('44'), b2: key('55'), b3: key('66'),
  c1: key('77'), c2: key('88'), c3: key('99'),
  publisher: key('aa'), attackerPublisher: key('bb'),
  bundleSigner: key('cc'), attackerBundleSigner: key('dd'),
  applicant: key('ee'),
}
export const S = K.applicant.pub
export const MOTION = 'cd'.repeat(32)
export const ADMISSION = RELAY_COMMUNITY_ADMISSION_PROFILE
export const TALLY = ANONYMOUS_GROUP_DECISIONS_PROFILE
export const FED = FEDERATED_MODERATION_PROFILE

export const circleA = createTrustCircle([K.a1.pub, K.a2.pub, K.a3.pub])
export const circleB = createTrustCircle([K.b1.pub, K.b2.pub, K.b3.pub])
const fed1 = createTrustCircle([K.a1.pub, K.a2.pub, K.a3.pub], { scope: 'fed' })
const fed2 = createTrustCircle([K.c1.pub, K.c2.pub, K.c3.pub], { scope: 'fed' })
export const fedCircleIds = [fed1.circleId, fed2.circleId]
/** The federated profile, with a number of signers for each circle */
export const FED_PER_CIRCLE = { ...FED, federation: { ...FED.federation!, minSignersPerCircle: 2 } }
const indexIn = (circle: TrustCircle, k: Key) => circle.members.indexOf(k.pub)
const A3 = [K.a1, K.a2, K.a3]

const contribute = (circle: TrustCircle, signers: Key[], ranks: number[], extra: Record<string, number> = {}) =>
  signers.map((k, i) => contributeAssertion(circle, S, { rank: ranks[i], ...extra }, k.priv, indexIn(circle, k), { proofVersion: 'v2' }))
const template = (circle: TrustCircle, signers: Key[], ranks: number[], options: AggregateOptions = {}, extra: Record<string, number> = {}) =>
  aggregateContributions(circle, S, contribute(circle, signers, ranks, extra), options)
const sign = (unsigned: EventTemplate, createdAt: number, signer: Key = K.publisher) => signEvent({ ...unsigned, created_at: createdAt }, signer.priv)

const goodTemplate = template(circleA, A3, [92, 95, 94])
export const events = {
  good: sign(goodTemplate, NOW),
  lowRank: sign(template(circleA, A3, [80, 78, 79]), NOW),
  midRank: sign(template(circleA, A3, [60, 62, 61]), NOW),
  two: sign(template(circleA, [K.a1, K.a2], [92, 95]), NOW),
  stale: sign(goodTemplate, T_OLD),
  future: sign(goodTemplate, NOW + 5_000),
  expired: sign(template(circleA, A3, [92, 95, 94], { expiration: NOW - 50 }), NOW - 100),
  max: sign(template(circleA, A3, [40, 45, 99], { aggregate: 'max' }), NOW),
  unaccepted: sign(template(circleB, [K.b1, K.b2, K.b3], [92, 95, 94]), NOW),
  attackerOwn: sign(template(circleB, [K.b1, K.b2, K.b3], [92, 95, 94]), NOW, K.attackerPublisher),
  unsigned: { ...goodTemplate, created_at: NOW },
  noCreatedAt: { ...goodTemplate },
  // A member's contribution that is not a whole number
  fractional: sign(template(circleA, A3, [92.5, 95, 94]), NOW),
  // Aggregated with a custom function
  custom: sign(template(circleA, A3, [92, 95, 94], { aggregateFn: values => Math.max(...values) }), NOW),
  // The accepted publisher's signature over an event with no tags, as JSON carries it
  tagless: JSON.parse(JSON.stringify(signEvent({ kind: 30382, content: '', created_at: NOW } as never, K.publisher.priv))) as ReturnType<typeof signEvent>,
}

const ballots = (values: number[]) => A3.map((k, i) => contributeEventAssertion(circleA, MOTION, { rank: values[i] }, k.priv, indexIn(circleA, k)))
export const tally = {
  good: sign(aggregateEventContributions(circleA, MOTION, ballots([1, 1, 0]), { aggregate: 'sum' }), NOW),
  bad: sign(aggregateEventContributions(circleA, MOTION, ballots([1, 1, 5]), { aggregate: 'sum' }), NOW),
}

const fedEvent = (circle: TrustCircle, signers: Key[], ranks: number[]) => sign(aggregateContributions(circle, S, signers.map((k, i) =>
  contributeAssertion(circle, S, { rank: ranks[i] }, k.priv, indexIn(circle, k), { proofVersion: 'v2' }))), NOW)
export const federation = {
  good: [fedEvent(fed1, [K.a1, K.a2], [90, 92]), fedEvent(fed2, [K.c1, K.c2], [91, 93])],
  thin: [fedEvent(fed1, [K.a1, K.a2], [90, 92]), fedEvent(fed2, [K.c1], [91])],
}

const manifest = (circle: TrustCircle, extra: Record<string, unknown> = {}) => createCircleManifest({
  issuedAt: NOW - 1_000, members: circle.members, name: 'circle', profileIds: [ADMISSION.id], purpose: 'admission vouching', ...extra,
})
export const manifests = {
  a: manifest(circleA, { expiresAt: NOW + 86_400 }),
  aExpired: manifest(circleA, { issuedAt: T_OLD - 1_000, expiresAt: NOW - 100 }),
  aSuperseded: manifest(circleA, { expiresAt: NOW + 86_400, status: 'superseded' }),
  b: manifest(circleB, { expiresAt: NOW + 86_400 }),
}

export const PKG = canonicalNpmPackageSubject('left-pad', '1.3.0')
const gate = { expectedSubject: S, now: NOW }
export const policies = {
  main: createDeploymentPolicy(ADMISSION, { ...gate, acceptedCircleIds: [circleA.circleId], acceptedPublishers: [K.publisher.pub], metricPolicies: { rank: { required: true, min: 50, max: 100 } }, rejectUnknownMetrics: true }),
  unsignedOk: createDeploymentPolicy(ADMISSION, { ...gate, acceptedCircleIds: [circleA.circleId] }),
  tally: createDeploymentPolicy(TALLY, { expectedSubject: MOTION, now: NOW, acceptedCircleIds: [circleA.circleId], acceptedPublishers: [K.publisher.pub] }),
  fed: createDeploymentPolicy(FED, { ...gate, acceptedCircleIds: [fed1.circleId, fed2.circleId], acceptedPublishers: [K.publisher.pub] }),
  // Both federation circle fields
  fedCircles: createDeploymentPolicy(FED_PER_CIRCLE, { ...gate, acceptedCircleIds: [fed1.circleId, fed2.circleId], acceptedPublishers: [K.publisher.pub], requiredCircleIds: [fed1.circleId, fed2.circleId] }),
  evidence: createDeploymentPolicy(ADMISSION, { ...gate, acceptedCircleIds: [circleA.circleId], acceptedPublishers: [K.publisher.pub], companionEvidence: packageReleaseCompanionEvidenceRequirements(PKG) }),
  // Signatures required, and no metric policy, so a decision reads no rank of its own
  sigOnly: createDeploymentPolicy(ADMISSION, { ...gate, acceptedCircleIds: [circleA.circleId], requireNostrSignature: true }),
  superseded: createDeploymentPolicy(ADMISSION, { ...gate, circleManifests: [manifests.aSuperseded], allowSupersededCircleIds: true }),
}

const bundle = (policy: UseCaseDeploymentPolicy, extra: Record<string, unknown> = {}, signer: Key = K.bundleSigner) => createSignedDeploymentBundle(policy, {
  id: 'deployment', issuedAt: NOW - 100, expiresAt: NOW + 86_400, privateKey: signer.priv, ...extra,
})
const attackerPolicy = createDeploymentPolicy(ADMISSION, { ...gate, acceptedCircleIds: [circleB.circleId], acceptedPublishers: [K.attackerPublisher.pub], metricPolicies: { rank: { required: true } } })
export const bundles = {
  main: bundle(policies.main),
  expiredAtNow: bundle(policies.main, { issuedAt: T_OLD - 100, expiresAt: T_OLD + 1_000 }),
  noExpiry: createSignedDeploymentBundle(policies.main, { id: 'deployment', issuedAt: NOW - 100, privateKey: K.bundleSigner.priv }),
  unsignedOk: bundle(policies.unsignedOk),
  attacker: bundle(attackerPolicy, {}, K.attackerBundleSigner),
  tally: bundle(policies.tally),
  evidence: bundle(policies.evidence),
  sigOnly: bundle(policies.sigOnly),
  fed: bundle(policies.fed),
  fedCircles: bundle(policies.fedCircles),
}

const challenge = (issuedAt: number, expiresAt: number) => createAdmissionChallenge({ applicantPubkey: S, audience: 'relay.example', issuedAt, expiresAt, nonce: '5a'.repeat(32) })
export const challenges = {
  good: challenge(NOW - 10, NOW + 110),
  expired: challenge(T_OLD - 10, T_OLD + 110),
}
export const presentations = {
  good: createAdmissionPresentation(challenges.good, K.applicant.priv, { createdAt: NOW - 5 }),
  expired: createAdmissionPresentation(challenges.expired, K.applicant.priv, { createdAt: T_OLD }),
}

const evidenceFor = (statuses: Record<string, CompanionEvidenceStatus>, checkedAt = NOW): CompanionEvidence[] => Object.entries(statuses).map(([id, status]) => ({ id, status, subject: PKG, checkedAt }))
export const evidence: Record<string, CompanionEvidence[]> = {
  allPass: evidenceFor({ 'npm-provenance': 'pass', sbom: 'pass', 'vulnerability-feed': 'pass' }),
  noCheckedAt: [{ id: 'npm-provenance', status: 'pass', subject: PKG }, ...evidenceFor({ sbom: 'pass', 'vulnerability-feed': 'pass' })],
  noSubject: [{ id: 'npm-provenance', status: 'pass', checkedAt: NOW }, ...evidenceFor({ sbom: 'pass', 'vulnerability-feed': 'pass' })],
}
