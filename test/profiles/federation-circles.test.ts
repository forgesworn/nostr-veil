import { describe, expect, it } from 'vitest'
import { runInNewContext } from 'node:vm'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  FEDERATED_MODERATION_PROFILE,
  RELAY_COMMUNITY_ADMISSION_PROFILE,
  aggregateContributions,
  classifyVerificationError,
  contributeAssertion,
  createDeploymentPolicy,
  createProductionDecisionReport,
  createSignedDeploymentBundle,
  createTrustCircle,
  signEvent,
  validateUseCaseProfileDefinition,
  verifyDeploymentPolicy,
  verifyProductionDeployment,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { EventTemplate, TrustCircle, UseCaseDeploymentPolicy, UseCaseProfile } from '../../src/index.js'

const NOW = 1_778_000_000
const SCOPE = 'federation.circles'
const OPERATOR_KEY = '44'.repeat(32)
const PUBLISHER_KEY = '77'.repeat(32)
const PUBLISHER = bytesToHex(schnorr.getPublicKey(hexToBytes(PUBLISHER_KEY)))

function key(byte: string) {
  const priv = byte.repeat(32)
  return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
}

const subject = key('5a')
const groups = [
  ['61', '62', '63', '64'],
  ['65', '66', '67', '68'],
  ['69', '6a', '6b', '6c'],
].map(bytes => bytes.map(key))
const circles = groups.map(group => createTrustCircle(group.map(member => member.pub), { scope: SCOPE }))
// A circle the subject is a member of
const withSubject = [subject, key('6d'), key('6e'), key('6f'), key('70')]
const subjectCircle = createTrustCircle(withSubject.map(member => member.pub), { scope: SCOPE })

type Metrics = Record<string, number>

function eventFrom(circle: TrustCircle, members: Array<{ priv: string, pub: string }>, metrics: (index: number) => Metrics): EventTemplate {
  const contributions = members.map((member, index) => contributeAssertion(
    circle, subject.pub, metrics(index), member.priv, circle.members.indexOf(member.pub), { proofVersion: 'v2' },
  ))
  return signEvent({ ...aggregateContributions(circle, subject.pub, contributions, { proofVersion: 'v2' }), created_at: NOW }, PUBLISHER_KEY)
}

const made = new Map<string, EventTemplate>()
/** The first `signers` members of circle `index`, each giving `rank`, or only the first of them where `lone` */
function assertion(index: number, signers: number, lone = false): EventTemplate {
  const id = `${index}:${signers}:${lone}`
  const known = made.get(id)
  if (known !== undefined) return known
  const event = eventFrom(circles[index], groups[index].slice(0, signers), at =>
    (lone && at > 0 ? { reports_cnt_recd: 1 } : { rank: 90, reports_cnt_recd: 1 }))
  made.set(id, event)
  return event
}

const accepted = circles.map(circle => circle.circleId)
const options = (extra: Record<string, unknown> = {}) => ({ acceptedCircleIds: accepted, now: NOW + 1, ...extra })
const codes = (result: { issues?: Array<{ code: string, path?: string }> }) =>
  (result.issues ?? []).map(issue => `${issue.code}${issue.path === undefined ? '' : ` ${issue.path}`}`)

function perCircle(value: unknown, profile: UseCaseProfile = FEDERATED_MODERATION_PROFILE): UseCaseProfile {
  return { ...profile, federation: { ...profile.federation!, minSignersPerCircle: value as number } }
}

function policyFor(profile: UseCaseProfile, extra: Record<string, unknown> = {}): UseCaseDeploymentPolicy {
  return createDeploymentPolicy(profile, {
    acceptedCircleIds: accepted,
    acceptedPublishers: [PUBLISHER],
    expectedSubject: subject.pub,
    metricPolicies: { rank: { min: 0, max: 100, integer: true } },
    now: NOW,
    ...extra,
  })
}

describe('the circles a policy requires', () => {
  it('stores the circles a policy requires, and leaves the field out where none is named', () => {
    expect(policyFor(FEDERATED_MODERATION_PROFILE, { requiredCircleIds: [accepted[0], accepted[2]] }).requiredCircleIds)
      .toStrictEqual([accepted[0], accepted[2]])
    expect('requiredCircleIds' in policyFor(FEDERATED_MODERATION_PROFILE)).toBe(false)
    expect('requiredCircleIds' in policyFor(FEDERATED_MODERATION_PROFILE, { requiredCircleIds: null })).toBe(false)
  })

  it.each<[string, unknown, string]>([
    ['an empty list', [], 'requiredCircleIds must be a list of at least one circle id'],
    ['a value that is not a list', accepted[0], 'requiredCircleIds must be a list of at least one circle id'],
    ['an object keyed by place', { 0: accepted[0] }, 'requiredCircleIds must be a list of at least one circle id'],
    ['an id in capitals', [accepted[0].toUpperCase()], 'requiredCircleIds[0] must be a 64-character lowercase hex string'],
    ['an entry that is not a string', [7], 'requiredCircleIds[0] must be a 64-character lowercase hex string'],
    ['an id twice', [accepted[0], accepted[0]], 'requiredCircleIds[1] is duplicated'],
    ['a circle the policy does not accept', [subjectCircle.circleId], 'requiredCircleIds[0] is not a circle the policy accepts'],
    ['a Set', new Set([accepted[0]]), 'requiredCircleIds must be plain data: requiredCircleIds is not a plain object or list'],
    ['a Map', new Map([[0, accepted[0]]]), 'requiredCircleIds must be plain data: requiredCircleIds is not a plain object or list'],
    ['a class instance', new (class Ids extends Array<string> {})(), 'requiredCircleIds must be plain data: requiredCircleIds is not a plain object or list'],
    ['a list made in another realm', runInNewContext('[]'), 'requiredCircleIds must be plain data: requiredCircleIds is not a plain object or list'],
    ['a list with a gap', [accepted[0], , accepted[1]], 'requiredCircleIds must be plain data: requiredCircleIds has a gap'], // eslint-disable-line no-sparse-arrays
    ['an entry given through a getter', Object.defineProperty([accepted[0]], 0, { enumerable: true, get: () => accepted[1] }), 'requiredCircleIds must be plain data: requiredCircleIds[0] is read through an accessor'],
  ])('refuses %s', (_label, requiredCircleIds, message) => {
    expect(() => policyFor(FEDERATED_MODERATION_PROFILE, { requiredCircleIds })).toThrow(message)
  })

  it('takes a proxy over a plain list, read through its descriptors', () => {
    const given = new Proxy([accepted[0], accepted[2]], {})
    expect(policyFor(FEDERATED_MODERATION_PROFILE, { requiredCircleIds: given }).requiredCircleIds).toStrictEqual([accepted[0], accepted[2]])
  })

  it('refuses required circles under a profile with no federation', () => {
    expect(() => policyFor(RELAY_COMMUNITY_ADMISSION_PROFILE, { requiredCircleIds: [accepted[0]] }))
      .toThrow('requiredCircleIds needs a profile with a federation')
  })

  it('refuses required circles where the policy names no accepted publishers', () => {
    expect(() => policyFor(FEDERATED_MODERATION_PROFILE, { requiredCircleIds: [accepted[0]], acceptedPublishers: undefined }))
      .toThrow('requiredCircleIds needs acceptedPublishers, so that only the named publishers\' assertions count')
  })

  it('reports each required circle that no event names, and only those', () => {
    const events = [assertion(0, 4), assertion(1, 4)]
    expect(codes(verifyUseCaseProfile(events, FEDERATED_MODERATION_PROFILE, options({ requiredCircleIds: accepted }))))
      .toStrictEqual(['federation.circle_missing requiredCircleIds[2]'])
    expect(verifyUseCaseProfile(events, FEDERATED_MODERATION_PROFILE, options({ requiredCircleIds: accepted.slice(0, 2) })).valid)
      .toBe(true)
  })

  it('reports a missing circle once when the required list names it twice', () => {
    const events = [assertion(0, 4), assertion(1, 4)]
    const result = verifyUseCaseProfile(events, FEDERATED_MODERATION_PROFILE, options({
      requiredCircleIds: [accepted[2], accepted[2]],
    }))
    expect(codes(result)).toStrictEqual(['federation.circle_missing requiredCircleIds[0]'])
  })

  it('reports only the limits error when invalid limits prevent reading events', () => {
    const events = [assertion(0, 4), assertion(1, 4)]
    const result = verifyUseCaseProfile(events, FEDERATED_MODERATION_PROFILE, options({
      requiredCircleIds: accepted,
      limits: { maxRingSize: 'invalid' },
    }))
    expect(codes(result)).toStrictEqual(['verification.limits_invalid'])
  })

  it('reports a required circle that was turned away for its circle and proof failures', () => {
    const other = eventFrom(subjectCircle, withSubject.slice(1, 2), () => ({ rank: 90, reports_cnt_recd: 1 }))
    const events = [assertion(0, 4), assertion(1, 4), other]
    const result = verifyUseCaseProfile(events, perCircle(3), options({
      requiredCircleIds: [subjectCircle.circleId],
    }))
    expect(codes(result)).toStrictEqual(['proof.invalid event[2]', 'circle.unaccepted event[2]', 'federation.invalid'])
  })

  it('checks a set as before where no circle is required', () => {
    const events = [assertion(0, 4), assertion(1, 4)]
    expect(verifyUseCaseProfile(events, FEDERATED_MODERATION_PROFILE, options()).valid).toBe(true)
  })

  it('rejects the deployment and fails the proof control where a required circle presents nothing', () => {
    const policy = policyFor(FEDERATED_MODERATION_PROFILE, { requiredCircleIds: accepted })
    const bundle = createSignedDeploymentBundle(policy, { expiresAt: NOW + 600, id: 'required', issuedAt: NOW - 10, privateKey: OPERATOR_KEY })
    const result = verifyProductionDeployment([assertion(0, 4), assertion(1, 4)], bundle, { now: NOW + 1, trustedPublishers: [bundle.signer] })
    expect([result.decision, codes(result)]).toStrictEqual(['reject', ['federation.circle_missing requiredCircleIds[2]']])
    const report = createProductionDecisionReport(result)
    expect(report.controls.filter(control => control.status === 'fail').map(control => control.id)).toStrictEqual(['proof-threshold'])
    expect(report.recommendedAction).toBe('refresh-and-retry')
  })

  it('reads a required list that is not a list of strings as a malformed policy field', () => {
    const policy = { ...policyFor(FEDERATED_MODERATION_PROFILE), requiredCircleIds: accepted[0] } as unknown as UseCaseDeploymentPolicy
    const result = verifyDeploymentPolicy([assertion(0, 4), assertion(1, 4)], policy, { now: NOW + 1 })
    expect(codes(result)).toStrictEqual(['policy.field_invalid requiredCircleIds'])
  })
})

describe('the signers each circle of a federation must have', () => {
  it('holds each event to the profile\'s per-circle number, as a lone event is held to the threshold', () => {
    const events = [assertion(0, 4), assertion(1, 1), assertion(2, 2)]
    expect(codes(verifyUseCaseProfile(events, perCircle(2), options()))).toStrictEqual(['proof.threshold_not_met event[1]'])
    expect(codes(verifyUseCaseProfile(events, perCircle(3), options())))
      .toStrictEqual(['proof.threshold_not_met event[1]', 'proof.threshold_not_met event[2]'])
  })

  it('holds no event to a number of its own where the profile sets none', () => {
    const events = [assertion(0, 4), assertion(1, 1)]
    expect(verifyUseCaseProfile(events, FEDERATED_MODERATION_PROFILE, options()).valid).toBe(true)
  })

  it('holds each event\'s signers giving the first-listed metric to the per-circle number', () => {
    const events = [assertion(0, 4), assertion(1, 3, true)]
    expect(verifyUseCaseProfile(events, FEDERATED_MODERATION_PROFILE, options()).valid).toBe(true)
    const result = verifyUseCaseProfile(events, perCircle(2), options())
    expect(codes(result)).toStrictEqual(['proof.threshold_not_met event[1]'])
    expect(result.errors).toStrictEqual(['event[1] has fewer than 2 distinct signers giving "rank", the least each circle must have'])
  })

  it('holds no circle to the first-listed metric where none of its signers gives it', () => {
    const none = eventFrom(circles[1], groups[1].slice(0, 3), () => ({ reports_cnt_recd: 1 }))
    const events = [assertion(0, 4), none]
    expect(verifyUseCaseProfile(events, perCircle(3), options()).valid).toBe(true)
    // The federation's own count of those who give it still holds: four, from the first circle
    expect(codes(verifyUseCaseProfile([assertion(0, 3), none], perCircle(3), options())))
      .toStrictEqual(['federation.threshold_not_met'])
  })

  it('holds a circle with no first-listed metric to the total signer minimum', () => {
    const none = eventFrom(circles[2], groups[2].slice(0, 2), () => ({ reports_cnt_recd: 1 }))
    const events = [assertion(0, 4), assertion(1, 4), none]
    expect(codes(verifyUseCaseProfile(events, perCircle(3), options())))
      .toStrictEqual(['proof.threshold_not_met event[2]'])
  })

  it('sets one signer aside from the total when the subject is in the ring and no signer gives the first metric', () => {
    const none = eventFrom(subjectCircle, withSubject.slice(1, 4), () => ({ reports_cnt_recd: 1 }))
    const events = [assertion(0, 4), assertion(1, 4), none]
    const accepting = options({ acceptedCircleIds: [...accepted, subjectCircle.circleId] })
    expect(codes(verifyUseCaseProfile(events, perCircle(3), accepting)))
      .toStrictEqual(['proof.threshold_not_met event[2]'])
  })

  it('sets one signer aside from the first metric even when the circle passes the total signer minimum', () => {
    const inRing = eventFrom(subjectCircle, withSubject.slice(1), index =>
      index < 3 ? { rank: 90, reports_cnt_recd: 1 } : { reports_cnt_recd: 1 },
    )
    const events = [assertion(0, 4), assertion(1, 4), inRing]
    const accepting = options({ acceptedCircleIds: [...accepted, subjectCircle.circleId] })
    const result = verifyUseCaseProfile(events, perCircle(3), accepting)
    expect(codes(result)).toStrictEqual(['proof.threshold_not_met event[2]'])
    expect(result.errors[0]).toContain('distinct signers giving "rank" once one is set aside')
  })

  it('sets one signer aside in each event whose ring holds the subject', () => {
    const inRing = eventFrom(subjectCircle, withSubject.slice(1, 3), () => ({ rank: 90, reports_cnt_recd: 1 }))
    const events = [assertion(0, 4), inRing]
    const accepting = { acceptedCircleIds: [...accepted, subjectCircle.circleId], now: NOW + 1 }
    expect(codes(verifyUseCaseProfile(events, perCircle(2), accepting))).toStrictEqual(['proof.threshold_not_met event[1]'])
    expect(verifyUseCaseProfile(events, perCircle(1), accepting).valid).toBe(true)
  })

  it('counts a member of two circles in each circle', () => {
    const shared = [groups[0][0], ...groups[1].slice(1)]
    const overlap = createTrustCircle(shared.map(member => member.pub), { scope: SCOPE })
    const second = eventFrom(overlap, [shared[0], shared[1]], () => ({ rank: 90, reports_cnt_recd: 1 }))
    const first = eventFrom(circles[0], groups[0].slice(0, 3), () => ({ rank: 90, reports_cnt_recd: 1 }))
    const result = verifyUseCaseProfile([first, second], perCircle(2), { acceptedCircleIds: [accepted[0], overlap.circleId], now: NOW + 1 })
    // Four distinct signers across the circles, as the shared member counts once there
    expect(result.federation?.distinctSigners).toBe(4)
    expect(result.valid).toBe(true)
  })

  it.each<[string, unknown]>([
    ['0', 0], ['a fraction', 1.5], ['a string', '2'], ['null', null], ['true', true],
  ])('reads a per-circle number of %s as a malformed profile field', (_label, value) => {
    const result = verifyUseCaseProfile([assertion(0, 4), assertion(1, 4)], perCircle(value), options())
    expect(codes(result)).toStrictEqual(['profile.field_invalid profile.federation.minSignersPerCircle'])
    expect(validateUseCaseProfileDefinition(perCircle(value)).errors)
      .toContain('profile.federation.minSignersPerCircle must be a positive integer')
  })
})

describe('the legacy classifier on the federation circle messages', () => {
  it.each<[string, string]>([
    [`federation has no event from required circle ${'ab'.repeat(32)}`, 'federation.circle_missing'],
    ['event[1] has fewer than 2 distinct signers, the least each circle must have', 'proof.threshold_not_met'],
    ['event[1] has fewer than 2 distinct signers giving "rank", the least each circle must have', 'proof.threshold_not_met'],
    ['profile.federation.minSignersPerCircle must be a positive integer', 'profile.field_invalid'],
    ['requiredCircleIds must be a list of strings', 'policy.field_invalid'],
  ])('reads %s as %s', (message, code) => {
    expect(classifyVerificationError(message).code).toBe(code)
  })
})
