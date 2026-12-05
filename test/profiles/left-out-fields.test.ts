import { describe, expect, it } from 'vitest'
import {
  createAdmissionChallenge,
  createAdmissionPresentation,
  createCircleManifest,
  createDeploymentPolicy,
  createProductionDecisionReport,
  createSignedDeploymentBundle,
  getUseCaseProfile,
  resolveCircleManifests,
  validateUseCaseProfileDefinition,
  verifyAdmissionPresentation,
  verifyAdmissionRequest,
  verifyCircleManifest,
  verifyDeploymentBundle,
  verifyDeploymentPolicy,
  verifyProductionDeployment,
  verifyProductionDeploymentReport,
  verifySignedDeploymentBundle,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { ProductionDeploymentVerification, SignedDeploymentBundle } from '../../src/index.js'
import { outcome, outcomeWhileHeld, readsThroughPrototype } from '../held.js'
import {
  ADMISSION, FED, FED_PER_CIRCLE, K, MOTION, NOW, PKG, S, TALLY, T_OLD,
  bundles, challenges, circleA, circleB, events, evidence, federation, fedCircleIds, manifests, policies, presentations, tally,
} from './left-out-fixtures.js'

const T = K.bundleSigner.pub
const Y = K.attackerBundleSigner.pub
const gate = { acceptedCircleIds: [circleA.circleId], expectedSubject: S }
const unsignedBundle = ({ signature: _signature, ...rest }: SignedDeploymentBundle) => rest
const stored = (result: ProductionDeploymentVerification, drop: (copy: Record<string, any>) => void): ProductionDeploymentVerification => {
  const copy = JSON.parse(JSON.stringify(result)) as Record<string, any>
  drop(copy)
  return copy as unknown as ProductionDeploymentVerification
}
const reportOf = (result: ProductionDeploymentVerification) => {
  const report = createProductionDecisionReport(result)
  return { decision: report.decision, controls: report.controls.map(control => [control.id, control.status]) }
}
const withoutPublishers = stored(verifyProductionDeployment(events.good, bundles.main, { trustedPublishers: [T], now: NOW }), copy => { delete copy.deployment.publishers })
const { federation: _federation, aggregate: _aggregate, ...unpinned } = FED
/** A copy of the value, as JSON gives it back, without the field named */
const withoutField = <T extends object>(value: T, name: string): T => {
  const copy = JSON.parse(JSON.stringify(value)) as Record<string, unknown>
  delete copy[name]
  return copy as T
}
const customProfile = { ...ADMISSION, aggregate: 'custom' as const }
const evidenceWithoutRequired = { ...withoutField(policies.evidence, '_'), companionEvidence: policies.evidence.companionEvidence!.map(requirement => withoutField(requirement, 'required')) }
const issueWithoutCode = stored(verifyProductionDeployment(events.good, bundles.evidence, { trustedPublishers: [T], now: NOW }), copy => { copy.issues = [{ message: 'an issue stored with no code' }] })
const storedWithoutProfile = stored(verifyProductionDeployment(events.good, bundles.main, { trustedPublishers: [T], now: NOW }), copy => { delete copy.deployment.policy.profile })
const turnedAwayWithoutMessages = stored(verifyProductionDeployment(events.unaccepted, bundles.main, { trustedPublishers: [T], now: NOW }), copy => { for (const issue of copy.issues) delete issue.message })
// As a stored result with no issues
const withoutIssues = stored(verifyProductionDeployment(events.good, bundles.main, { trustedPublishers: [T], now: NOW }), copy => { delete copy.issues })
// As a result stored by a release that wrote no companion evidence
const withoutCompanionEvidence = stored(verifyProductionDeployment(events.good, bundles.main, { trustedPublishers: [T], now: NOW }), copy => { delete copy.deployment.companionEvidence })
const expiryNotRequired = stored(verifyProductionDeployment(events.good, bundles.noExpiry, { trustedPublishers: [T], now: NOW, requireBundleExpiry: false }), () => {})
const { profile: _profile, ...policyWithoutProfile } = policies.main
const policyAtFault = { ...policyWithoutProfile, expectedSubject: 5 }

type Row = [string, string, unknown, () => unknown]

// Each row: what is called, the name Object.prototype holds, the value it holds, and the call.
// The call leaves that name out, so it must give what it gives while Object.prototype holds nothing.
// A builder's row gives what its output is then checked to give, once the field is gone.
const rows: Row[] = [
  // Options a verifier is given without
  ['verifyUseCaseProfile with no options', 'acceptedCircleIds', [circleB.circleId], () => verifyUseCaseProfile(events.unaccepted, ADMISSION)],
  ['verifyUseCaseProfile with no options', 'requireKnownCircle', false, () => verifyUseCaseProfile(events.unaccepted, ADMISSION)],
  ['verifyUseCaseProfile', 'aggregate', 'max', () => verifyUseCaseProfile(events.max, ADMISSION, gate)],
  ['verifyUseCaseProfile', 'contributionBounds', { rank: { min: -1e15, max: 1e15 } }, () => verifyUseCaseProfile(tally.bad, TALLY, { acceptedCircleIds: [circleA.circleId], expectedSubject: MOTION })],
  ['verifyUseCaseProfile', 'maxAgeSeconds', 0, () => verifyUseCaseProfile(events.stale, ADMISSION, gate)],
  ['verifyUseCaseProfile', 'maxFutureSeconds', 1e9, () => verifyUseCaseProfile(events.future, ADMISSION, gate)],
  ['verifyUseCaseProfile', 'minDistinctSigners', 1, () => verifyUseCaseProfile(events.two, ADMISSION, gate)],
  ['verifyUseCaseProfile on a federation', 'minDistinctSigners', 3, () => verifyUseCaseProfile(federation.thin, FED, { expectedSubject: S, requireKnownCircle: false })],
  ['verifyUseCaseProfile', 'now', T_OLD, () => verifyUseCaseProfile(events.stale, ADMISSION, gate)],
  ['verifyUseCaseProfile', 'expectedSubjectTagValue', 'held', () => verifyUseCaseProfile(events.good, ADMISSION, gate)],
  ['verifyUseCaseProfile', 'expectedSubject', MOTION, () => verifyUseCaseProfile(events.good, ADMISSION, { acceptedCircleIds: [circleA.circleId] })],
  ['verifyUseCaseProfile', 'limits', { maxRingSize: 1 }, () => verifyUseCaseProfile(events.good, ADMISSION, gate)],
  ['verifyUseCaseProfile', 'aggregateFn', () => 0, () => verifyUseCaseProfile(events.good, ADMISSION, gate)],
  ['verifyUseCaseProfile on a profile with no federation', 'federation', { minCircles: 1 }, () => verifyUseCaseProfile(events.good, ADMISSION, gate)],
  ['verifyUseCaseProfile on a profile with no subject tag value', 'subjectTagValue', 'held', () => verifyUseCaseProfile(events.good, ADMISSION, gate)],
  ['verifyUseCaseProfile on an event with no time', 'created_at', NOW, () => verifyUseCaseProfile(events.noCreatedAt, ADMISSION, { ...gate, now: NOW })],
  ['verifyDeploymentPolicy with no options', 'now', T_OLD, () => verifyDeploymentPolicy(events.stale, policies.main)],
  ['verifyDeploymentPolicy with no options, on an expiring event', 'now', NOW - 60, () => verifyDeploymentPolicy(events.expired, policies.main)],
  ['verifyDeploymentPolicy', 'companionEvidence', evidence.allPass, () => verifyDeploymentPolicy(events.good, policies.evidence, { now: NOW })],
  ['verifyDeploymentPolicy', 'checkedAt', NOW, () => verifyDeploymentPolicy(events.good, policies.evidence, { now: NOW, companionEvidence: evidence.noCheckedAt })],
  ['verifyDeploymentPolicy', 'subject', PKG, () => verifyDeploymentPolicy(events.good, policies.evidence, { now: NOW, companionEvidence: evidence.noSubject })],
  ['verifyDeploymentPolicy', 'limits', { maxRingSize: 1 }, () => verifyDeploymentPolicy(events.good, policies.main, { now: NOW })],
  ['verifyDeploymentPolicy on a policy with no aggregate', 'aggregate', 'max', () => verifyDeploymentPolicy(events.max, policies.main, { now: NOW })],
  ['verifyDeploymentPolicy on an event with no time', 'created_at', NOW, () => verifyDeploymentPolicy(events.noCreatedAt, policies.unsignedOk, { now: NOW })],
  ['verifyCircleManifest with no options', 'allowSuperseded', true, () => verifyCircleManifest(manifests.aSuperseded)],
  ['verifyCircleManifest with no options', 'now', T_OLD, () => verifyCircleManifest(manifests.aExpired)],
  ['verifyCircleManifest with no options', 'revokedCircleIds', [circleA.circleId], () => verifyCircleManifest(manifests.a)],
  ['verifyCircleManifest with no options', 'profileId', 'held', () => verifyCircleManifest(manifests.a)],
  ['resolveCircleManifests with no options', 'allowSuperseded', true, () => resolveCircleManifests([manifests.aSuperseded])],
  ['resolveCircleManifests with no options', 'now', T_OLD, () => resolveCircleManifests([manifests.aExpired])],
  ['resolveCircleManifests with no options', 'profileId', 'held', () => resolveCircleManifests([manifests.a])],
  ['verifySignedDeploymentBundle', 'trustedPublishers', [Y], () => verifySignedDeploymentBundle(bundles.attacker, { now: NOW })],
  ['verifySignedDeploymentBundle', 'now', T_OLD, () => verifySignedDeploymentBundle(bundles.expiredAtNow, { trustedPublishers: [T] })],
  ['verifySignedDeploymentBundle on a bundle with no expiry', 'expiresAt', NOW - 1, () => verifySignedDeploymentBundle(bundles.noExpiry, { trustedPublishers: [T], now: NOW })],
  ['verifyDeploymentBundle', 'trustedPublishers', [Y], () => verifyDeploymentBundle(events.attackerOwn, bundles.attacker, { now: NOW })],
  ['verifyDeploymentBundle on a policy with no future window', 'maxFutureSeconds', 1e9, () => verifyDeploymentBundle(events.future, bundles.main, { trustedPublishers: [T], now: NOW })],
  ['verifyProductionDeployment', 'trustedPublishers', [Y], () => verifyProductionDeployment(events.attackerOwn, bundles.attacker, { now: NOW })],
  ['verifyProductionDeployment', 'now', T_OLD, () => verifyProductionDeployment(events.stale, bundles.expiredAtNow, { trustedPublishers: [T] })],
  ['verifyProductionDeployment', 'requireBundleExpiry', false, () => verifyProductionDeployment(events.good, bundles.noExpiry, { trustedPublishers: [T], now: NOW })],
  ['verifyProductionDeployment', 'requireSignedEvents', false, () => verifyProductionDeployment(events.unsigned, bundles.unsignedOk, { trustedPublishers: [T], now: NOW })],
  ['verifyProductionDeployment on a policy with no aggregate', 'aggregate', 'max', () => verifyProductionDeployment(events.max, bundles.main, { trustedPublishers: [T], now: NOW })],
  ['verifyProductionDeployment on a policy with no bounds', 'contributionBounds', { rank: { min: -1e15, max: 1e15 } }, () => verifyProductionDeployment(tally.bad, bundles.tally, { trustedPublishers: [T], now: NOW })],
  ['verifyProductionDeployment on a policy with no future window', 'maxFutureSeconds', 1e9, () => verifyProductionDeployment(events.future, bundles.main, { trustedPublishers: [T], now: NOW })],
  ['verifyProductionDeploymentReport', 'trustedPublishers', [Y], () => verifyProductionDeploymentReport(events.attackerOwn, bundles.attacker, { now: NOW })],
  ['verifyProductionDeploymentReport', 'requireBundleExpiry', false, () => verifyProductionDeploymentReport(events.good, bundles.noExpiry, { trustedPublishers: [T], now: NOW })],
  ['verifyProductionDeploymentReport', 'requireSignedEvents', false, () => verifyProductionDeploymentReport(events.unsigned, bundles.unsignedOk, { trustedPublishers: [T], now: NOW })],
  ['verifyAdmissionRequest', 'trustedPublishers', [Y], () => verifyAdmissionRequest(events.attackerOwn, bundles.attacker, challenges.good, presentations.good, { now: NOW })],
  ['verifyAdmissionRequest', 'now', T_OLD, () => verifyAdmissionRequest(events.stale, bundles.expiredAtNow, challenges.expired, presentations.expired, { trustedPublishers: [T] })],
  ['verifyAdmissionRequest', 'requireBundleExpiry', false, () => verifyAdmissionRequest(events.good, bundles.noExpiry, challenges.good, presentations.good, { trustedPublishers: [T], now: NOW })],
  ['verifyAdmissionRequest', 'requireSignedEvents', false, () => verifyAdmissionRequest(events.unsigned, bundles.unsignedOk, challenges.good, presentations.good, { trustedPublishers: [T], now: NOW })],
  ['verifyAdmissionRequest', 'admitRank', 0, () => verifyAdmissionRequest(events.lowRank, bundles.main, challenges.good, presentations.good, { trustedPublishers: [T], now: NOW })],
  ['verifyAdmissionRequest', 'rateLimitRank', 0, () => verifyAdmissionRequest(events.midRank, bundles.main, challenges.good, presentations.good, { trustedPublishers: [T], now: NOW })],
  ['verifyAdmissionRequest', 'manualReviewRank', 70, () => verifyAdmissionRequest(events.midRank, bundles.main, challenges.good, presentations.good, { trustedPublishers: [T], now: NOW })],
  ['verifyAdmissionRequest', 'revokedApplicantPubkeys', [S], () => verifyAdmissionRequest(events.good, bundles.main, challenges.good, presentations.good, { trustedPublishers: [T], now: NOW })],
  ['verifyAdmissionRequest', 'usedChallengeIds', [challenges.good.id], () => verifyAdmissionRequest(events.good, bundles.main, challenges.good, presentations.good, { trustedPublishers: [T], now: NOW })],
  ['verifyAdmissionRequest on a policy with no aggregate', 'aggregate', 'max', () => verifyAdmissionRequest(events.max, bundles.main, challenges.good, presentations.good, { trustedPublishers: [T], now: NOW })],
  ['verifyAdmissionRequest on a policy with no future window', 'maxFutureSeconds', 1e9, () => verifyAdmissionRequest(events.future, bundles.main, challenges.good, presentations.good, { trustedPublishers: [T], now: NOW })],
  ['verifyAdmissionPresentation with no options', 'now', T_OLD, () => verifyAdmissionPresentation(presentations.expired, challenges.expired)],
  ['verifyAdmissionPresentation with no options', 'expectedAudience', 'other.example', () => verifyAdmissionPresentation(presentations.good, challenges.good)],
  ['verifyAdmissionPresentation with no options', 'expectedApplicantPubkey', K.a1.pub, () => verifyAdmissionPresentation(presentations.good, challenges.good)],
  ['verifyAdmissionPresentation with no options', 'usedChallengeIds', [challenges.good.id], () => verifyAdmissionPresentation(presentations.good, challenges.good)],
  // Builders, and what their output then gives
  ['createDeploymentPolicy', 'aggregate', 'max', () => verifyDeploymentPolicy(events.max, createDeploymentPolicy(ADMISSION, gate), { now: NOW })],
  ['createDeploymentPolicy', 'maxAgeSeconds', 0, () => verifyDeploymentPolicy(events.stale, createDeploymentPolicy(ADMISSION, gate), { now: NOW })],
  ['createDeploymentPolicy', 'maxFutureSeconds', 1e9, () => verifyDeploymentPolicy(events.future, createDeploymentPolicy(ADMISSION, gate), { now: NOW })],
  ['createDeploymentPolicy', 'minDistinctSigners', 1, () => verifyDeploymentPolicy(events.two, createDeploymentPolicy(ADMISSION, gate), { now: NOW })],
  ['createDeploymentPolicy', 'contributionBounds', { rank: { min: -1e15, max: 1e15 } }, () => verifyDeploymentPolicy(tally.bad, createDeploymentPolicy(TALLY, { expectedSubject: MOTION, acceptedCircleIds: [circleA.circleId] }), { now: NOW })],
  ['createDeploymentPolicy', 'acceptedCircleIds', [circleB.circleId], () => verifyDeploymentPolicy(events.unaccepted, createDeploymentPolicy(ADMISSION, { expectedSubject: S, circleManifests: [manifests.a], now: NOW }), { now: NOW })],
  ['createDeploymentPolicy', 'circleManifests', [manifests.b], () => verifyDeploymentPolicy(events.unaccepted, createDeploymentPolicy(ADMISSION, gate), { now: NOW })],
  ['createDeploymentPolicy', 'allowSupersededCircleIds', true, () => verifyDeploymentPolicy(events.good, createDeploymentPolicy(ADMISSION, { expectedSubject: S, circleManifests: [manifests.aSuperseded], now: NOW }), { now: NOW })],
  ['createDeploymentPolicy', 'now', T_OLD, () => createDeploymentPolicy(ADMISSION, { expectedSubject: S, circleManifests: [manifests.aExpired] })],
  ['createDeploymentPolicy', 'companionEvidence', [{ id: 'sbom' }], () => createDeploymentPolicy(ADMISSION, gate)],
  ['createDeploymentPolicy', 'metricPolicies', { rank: { min: 0 } }, () => createDeploymentPolicy(ADMISSION, gate)],
  ['createDeploymentPolicy', 'acceptedPublishers', [K.attackerPublisher.pub], () => createDeploymentPolicy(ADMISSION, gate)],
  ['createDeploymentPolicy', 'requireNostrSignature', true, () => createDeploymentPolicy(ADMISSION, gate)],
  ['createDeploymentPolicy', 'rejectUnknownMetrics', true, () => createDeploymentPolicy(ADMISSION, gate)],
  ['createDeploymentPolicy', 'expectedSubjectTagValue', 'held', () => createDeploymentPolicy(ADMISSION, gate)],
  ['createDeploymentPolicy', 'id', 'held', () => createDeploymentPolicy(ADMISSION, gate)],
  ['createDeploymentPolicy with requirement entries', 'required', false, () => createDeploymentPolicy(ADMISSION, { ...gate, companionEvidence: [{ id: 'sbom' }] })],
  ['createDeploymentPolicy with requirement entries', 'maxAgeSeconds', 1, () => createDeploymentPolicy(ADMISSION, { ...gate, companionEvidence: [{ id: 'sbom' }] })],
  ['createDeploymentPolicy with requirement entries', 'label', 'held', () => createDeploymentPolicy(ADMISSION, { ...gate, companionEvidence: [{ id: 'sbom' }] })],
  ['createDeploymentPolicy with requirement entries', 'expectedSubject', 'held', () => createDeploymentPolicy(ADMISSION, { ...gate, companionEvidence: [{ id: 'sbom' }] })],
  ['createSignedDeploymentBundle', 'expiresAt', NOW + 1e9, () => unsignedBundle(createSignedDeploymentBundle(policies.main, { id: 'deployment', issuedAt: NOW - 100, privateKey: K.bundleSigner.priv }))],
  ['createAdmissionChallenge', 'expiresAt', NOW + 1e9, () => createAdmissionChallenge({ applicantPubkey: S, audience: 'relay.example', issuedAt: NOW, nonce: '5a'.repeat(32) })],
  ['createAdmissionChallenge', 'maxAgeSeconds', 1e9, () => createAdmissionChallenge({ applicantPubkey: S, audience: 'relay.example', issuedAt: NOW, nonce: '5a'.repeat(32) })],
  ['createAdmissionChallenge', 'issuedAt', 1, () => createAdmissionChallenge({ applicantPubkey: S, audience: 'relay.example', nonce: '5a'.repeat(32) }).issuedAt === 1],
  ['createAdmissionChallenge', 'nonce', '6b'.repeat(32), () => createAdmissionChallenge({ applicantPubkey: S, audience: 'relay.example', issuedAt: NOW }).nonce === '6b'.repeat(32)],
  ['createAdmissionPresentation with no options', 'createdAt', 1, () => createAdmissionPresentation(challenges.good, K.applicant.priv).createdAt === 1],
  ['createCircleManifest', 'expiresAt', NOW + 1e9, () => createCircleManifest({ issuedAt: NOW, members: circleA.members, name: 'circle', profileIds: [ADMISSION.id], purpose: 'p' })],
  ['createCircleManifest', 'contact', 'held', () => createCircleManifest({ issuedAt: NOW, members: circleA.members, name: 'circle', profileIds: [ADMISSION.id], purpose: 'p' })],
  ['createCircleManifest', 'evidenceProcess', 'held', () => createCircleManifest({ issuedAt: NOW, members: circleA.members, name: 'circle', profileIds: [ADMISSION.id], purpose: 'p' })],
  ['createCircleManifest', 'policyUri', 'held', () => createCircleManifest({ issuedAt: NOW, members: circleA.members, name: 'circle', profileIds: [ADMISSION.id], purpose: 'p' })],
  ['createCircleManifest', 'revokedCircleIds', [circleB.circleId], () => createCircleManifest({ issuedAt: NOW, members: circleA.members, name: 'circle', profileIds: [ADMISSION.id], purpose: 'p' })],
  ['createCircleManifest', 'supersedes', [circleB.circleId], () => createCircleManifest({ issuedAt: NOW, members: circleA.members, name: 'circle', profileIds: [ADMISSION.id], purpose: 'p' })],
  ['createCircleManifest', 'status', 'superseded', () => createCircleManifest({ issuedAt: NOW, members: circleA.members, name: 'circle', profileIds: [ADMISSION.id], purpose: 'p' })],
  // Stored results, profiles and lookups
  ['createProductionDecisionReport on a result with no publishers', 'publishers', { checked: true, valid: true }, () => reportOf(withoutPublishers)],
  ['createProductionDecisionReport on a bundle with no expiry', 'expiresAt', NOW + 1e9, () => reportOf(expiryNotRequired)],
  ['createProductionDecisionReport on a stored issue with no code', 'code', 'companion.missing', () => reportOf(issueWithoutCode)],
  ['createProductionDecisionReport on a stored result with no issues', 'issues', [], () => reportOf(withoutIssues)],
  ['createProductionDecisionReport on a stored result with no companion evidence', 'companionEvidence', { requirements: [{ id: 'sbom', required: true }], evidence: [] }, () => reportOf(withoutCompanionEvidence)],
  ['createProductionDecisionReport on a stored policy with no profile', 'profile', { ...ADMISSION, id: 'held-profile' }, () => createProductionDecisionReport(storedWithoutProfile).profile],
  ['createProductionDecisionReport on stored issues with no message', 'message', 'event[0] proof: Circle is not accepted', () => createProductionDecisionReport(turnedAwayWithoutMessages).controls],
  ['verifyAdmissionRequest on a policy with no rank metric', 'rank', [100], () => verifyAdmissionRequest(events.good, bundles.sigOnly, challenges.good, presentations.good, { trustedPublishers: [T], now: NOW })],
  ['verifyDeploymentPolicy on a policy with no minDistinctSigners', 'minDistinctSigners', 1, () => verifyDeploymentPolicy(events.two, withoutField(policies.main, 'minDistinctSigners'), { now: NOW })],
  ['verifyDeploymentPolicy on a policy with no maxAgeSeconds', 'maxAgeSeconds', 0, () => verifyDeploymentPolicy(events.stale, withoutField(policies.main, 'maxAgeSeconds'), { now: NOW })],
  ['verifyDeploymentPolicy on a policy with no circleManifests', 'circleManifests', [manifests.b], () => verifyDeploymentPolicy(events.unaccepted, withoutField(policies.unsignedOk, 'circleManifests'), { now: NOW })],
  ['verifyDeploymentPolicy on a policy with no allowSupersededCircleIds', 'allowSupersededCircleIds', true, () => verifyDeploymentPolicy(events.good, withoutField(policies.superseded, 'allowSupersededCircleIds'), { now: NOW })],
  ['verifyDeploymentPolicy on requirements with no required flag', 'required', false, () => verifyDeploymentPolicy(events.good, evidenceWithoutRequired, { now: NOW })],
  ['verifyDeploymentPolicy on a policy whose profile has no kind', 'kind', 30382, () => verifyDeploymentPolicy(events.good, { ...policies.main, profile: withoutField(policies.main.profile, 'kind') }, { now: NOW })],
  ['verifyCircleManifest on a manifest with no status', 'status', 'active', () => verifyCircleManifest(withoutField(manifests.a, 'status'), { now: NOW })],
  ['resolveCircleManifests on a manifest with no status', 'status', 'active', () => resolveCircleManifests([withoutField(manifests.a, 'status')], { now: NOW })],
  ['verifyCircleManifest on a manifest with no circle id', 'circleId', circleB.circleId, () => verifyCircleManifest(withoutField(manifests.a, 'circleId'), { now: NOW })],
  ['validateUseCaseProfileDefinition on a profile with no id', 'id', 'held-id', () => validateUseCaseProfileDefinition(withoutField(ADMISSION, 'id'))],
  ['verifyUseCaseProfile on a profile that pins a custom aggregate', 'aggregateFn', (values: number[]) => Math.max(...values), () => verifyUseCaseProfile(events.custom, customProfile, gate)],
  ['validateUseCaseProfileDefinition on a profile with no federation', 'federation', { minCircles: 0 }, () => validateUseCaseProfileDefinition(ADMISSION)],
  ['validateUseCaseProfileDefinition on a profile with no subject tag value', 'subjectTagValue', 7, () => validateUseCaseProfileDefinition(ADMISSION)],
  ['validateUseCaseProfileDefinition on a profile with no aggregate', 'aggregate', 'held', () => validateUseCaseProfileDefinition(unpinned as typeof FED)],
  ['getUseCaseProfile of an id no profile has', 'held-profile', ADMISSION, () => getUseCaseProfile('held-profile')],
  ['createCircleManifest with a list that is not one', 'length', 0, () => createCircleManifest({ issuedAt: NOW, members: circleA.members, name: 'circle', profileIds: [ADMISSION.id], purpose: 'p', supersedes: {} as never })],
  ['verifyDeploymentPolicy on a policy at fault with no profile', 'profile', ADMISSION, () => verifyDeploymentPolicy(events.good, policyAtFault as never, { now: NOW })],
  ['verifyDeploymentPolicy on a malformed list of publishers', 'path', 'held', () => verifyDeploymentPolicy(events.good, { ...policies.main, acceptedPublishers: ['not a key'] }, { now: NOW })],
  ['verifyDeploymentPolicy on an empty list of publishers', 'path', 'held', () => verifyDeploymentPolicy(events.good, { ...policies.main, acceptedPublishers: [] }, { now: NOW })],
  ['verifyUseCaseProfile with a bound that leaves min out', 'min', 99, () => verifyUseCaseProfile(events.good, ADMISSION, { ...gate, contributionBounds: { rank: { max: 100 } } })],
  ['verifyUseCaseProfile with a bound that leaves integer out', 'integer', true, () => verifyUseCaseProfile(events.fractional, ADMISSION, { ...gate, contributionBounds: { rank: { max: 100 } } })],
  // The federation circle fields, left out
  ['verifyUseCaseProfile on a federation with no required circles', 'requiredCircleIds', [circleB.circleId], () => verifyUseCaseProfile(federation.good, FED, { expectedSubject: S, requireKnownCircle: false })],
  ['verifyUseCaseProfile on a federation profile with no per-circle number', 'minSignersPerCircle', 3, () => verifyUseCaseProfile(federation.good, FED, { expectedSubject: S, requireKnownCircle: false })],
  ['verifyDeploymentPolicy on a federation policy with no required circles', 'requiredCircleIds', [circleB.circleId], () => verifyDeploymentPolicy(federation.good, policies.fed, { now: NOW })],
  ['verifyDeploymentPolicy on a federation profile with no per-circle number', 'minSignersPerCircle', 3, () => verifyDeploymentPolicy(federation.good, policies.fed, { now: NOW })],
  ['createDeploymentPolicy on a federation', 'requiredCircleIds', [circleB.circleId], () => createDeploymentPolicy(FED, { expectedSubject: S, now: NOW, acceptedCircleIds: fedCircleIds, acceptedPublishers: [K.publisher.pub] })],
  ['createSignedDeploymentBundle on a policy that uses neither circle field', 'requiredCircleIds', [circleB.circleId], () => unsignedBundle(createSignedDeploymentBundle(policies.fed, { id: 'fed', issuedAt: NOW - 100, privateKey: K.bundleSigner.priv }))],
  ['createSignedDeploymentBundle on a policy that uses neither circle field', 'minSignersPerCircle', 3, () => unsignedBundle(createSignedDeploymentBundle(policies.fed, { id: 'fed', issuedAt: NOW - 100, privateKey: K.bundleSigner.priv }))],
  ['verifySignedDeploymentBundle on a version 1 bundle', 'requiredCircleIds', [circleB.circleId], () => verifySignedDeploymentBundle(bundles.fed, { trustedPublishers: [T], now: NOW })],
  ['verifySignedDeploymentBundle on a version 1 bundle', 'minSignersPerCircle', 3, () => verifySignedDeploymentBundle(bundles.fed, { trustedPublishers: [T], now: NOW })],
  ['verifyAdmissionRequest on a federation that uses neither circle field', 'requiredCircleIds', [circleB.circleId], () => verifyAdmissionRequest(federation.good, bundles.fed, challenges.good, presentations.good, { trustedPublishers: [T], now: NOW })],
  ['validateUseCaseProfileDefinition on a federation profile with no per-circle number', 'minSignersPerCircle', 0, () => validateUseCaseProfileDefinition(FED)],
]

describe('the profiles layer, while Object.prototype holds a field it reads by name', () => {
  it.each(rows)('%s reads %s left out as left out', (_call, name, value, run) => {
    const expected = outcome(run)

    expect(outcomeWhileHeld(name, value, run)).toEqual(expected)
  })
})

// The fields an event must hold are read as before, but its signature is checked
// against its own: one signed with no tags is not made good by tags held elsewhere
describe('an event its accepted publisher signed with no tags of its own', () => {
  const runs: Array<[string, () => { valid: boolean, decision: string }]> = [
    ['verifyDeploymentPolicy', () => verifyDeploymentPolicy(events.tagless, policies.main, { now: NOW })],
    ['verifyProductionDeployment', () => verifyProductionDeployment(events.tagless, bundles.main, { trustedPublishers: [T], now: NOW })],
  ]
  const rejected = { gives: JSON.stringify({ valid: false, decision: 'reject' }) }

  it.each(runs)('%s rejects it, while Object.prototype holds the tags of a proof it would otherwise accept', (_call, run) => {
    const decided = () => {
      const { valid, decision } = run()
      return { valid, decision }
    }

    expect(outcome(decided)).toEqual(rejected)
    expect(outcomeWhileHeld('tags', events.stale.tags, decided)).toEqual(rejected)
  })
})

// Every call above, and those with every option given
const calls: Array<[string, () => unknown]> = [
  ...rows.map(([call, name, , run]): [string, () => unknown] => [`${call} (${name})`, run]),
  ['verifyUseCaseProfile with every option', () => verifyUseCaseProfile(events.good, ADMISSION, { ...gate, now: NOW, maxAgeSeconds: 600, maxFutureSeconds: 60, minDistinctSigners: 2, aggregate: 'median', contributionBounds: { rank: { min: 0, max: 100 } }, requireKnownCircle: true, expectedSubjectTagValue: S, limits: {} })],
  ['verifyUseCaseProfile on a federation', () => verifyUseCaseProfile(federation.good, FED, { expectedSubject: S, requireKnownCircle: false })],
  ['verifyDeploymentPolicy on a federation', () => verifyDeploymentPolicy(federation.good, policies.fed, { now: NOW })],
  ['verifyDeploymentPolicy with every option', () => verifyDeploymentPolicy(events.good, policies.evidence, { now: NOW, companionEvidence: evidence.allPass, limits: {} })],
  ['verifyAdmissionRequest with every option', () => verifyAdmissionRequest(events.good, bundles.main, challenges.good, presentations.good, { trustedPublishers: [T], now: NOW, admitRank: 90, rateLimitRank: 75, manualReviewRank: 0, expectedAudience: 'relay.example', revokedApplicantPubkeys: [], usedChallengeIds: [], requireBundleExpiry: true, requireSignedEvents: true })],
  ['verifyCircleManifest with every option', () => verifyCircleManifest(manifests.a, { now: NOW, allowSuperseded: false, profileId: ADMISSION.id, revokedCircleIds: [] })],
  ['createProductionDecisionReport', () => createProductionDecisionReport(verifyProductionDeployment(events.good, bundles.evidence, { trustedPublishers: [T], now: NOW, companionEvidence: evidence.allPass }))],
  ['verifyProductionDeploymentReport on a federation', () => verifyProductionDeploymentReport(federation.good, createSignedDeploymentBundle(policies.fed, { id: 'fed', issuedAt: NOW - 100, expiresAt: NOW + 100, privateKey: K.bundleSigner.priv }), { trustedPublishers: [T], now: NOW })],
  ['verifyUseCaseProfile with both federation circle fields', () => verifyUseCaseProfile(federation.thin, FED_PER_CIRCLE, { expectedSubject: S, requireKnownCircle: false, requiredCircleIds: fedCircleIds })],
  ['verifyDeploymentPolicy with both federation circle fields', () => verifyDeploymentPolicy(federation.good, policies.fedCircles, { now: NOW })],
  ['verifyProductionDeploymentReport on a version 2 bundle', () => verifyProductionDeploymentReport(federation.thin, bundles.fedCircles, { trustedPublishers: [T], now: NOW })],
  ['verifyAdmissionRequest on a version 2 bundle', () => verifyAdmissionRequest(federation.good, bundles.fedCircles, challenges.good, presentations.good, { trustedPublishers: [T], now: NOW })],
  ['createDeploymentPolicy with both federation circle fields', () => createDeploymentPolicy(FED_PER_CIRCLE, { expectedSubject: S, now: NOW, acceptedCircleIds: fedCircleIds, acceptedPublishers: [K.publisher.pub], requiredCircleIds: fedCircleIds })],
  ['createSignedDeploymentBundle with both federation circle fields', () => createSignedDeploymentBundle(policies.fedCircles, { id: 'fed', issuedAt: NOW - 100, privateKey: K.bundleSigner.priv })],
  ['validateUseCaseProfileDefinition with a per-circle number', () => validateUseCaseProfileDefinition(FED_PER_CIRCLE)],
  ['createDeploymentPolicy with every option', () => createDeploymentPolicy(TALLY, { expectedSubject: MOTION, now: NOW, acceptedCircleIds: [circleA.circleId], circleManifests: [manifests.a], allowSupersededCircleIds: false, maxAgeSeconds: 600, maxFutureSeconds: 60, minDistinctSigners: 2, aggregate: 'sum', contributionBounds: { rank: { min: 0, max: 1 } }, acceptedPublishers: [K.publisher.pub], requireNostrSignature: true, expectedSubjectTagValue: MOTION, id: 'tally', metricPolicies: { rank: { min: 0 } }, rejectUnknownMetrics: true, companionEvidence: [{ id: 'sbom', label: 'SBOM', expectedSubject: PKG, maxAgeSeconds: 60, required: true }] })],
]

describe('the profiles layer reads nothing by name through Object.prototype', () => {
  it.each(calls)('%s', async (_call, run) => {
    expect(await readsThroughPrototype(run)).toEqual([])
  })
})
