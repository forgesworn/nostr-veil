import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  DEPLOYMENT_BUNDLE_TYPE,
  FEDERATED_MODERATION_PROFILE,
  aggregateContributions,
  classifyVerificationError,
  contributeAssertion,
  createAdmissionChallenge,
  createAdmissionPresentation,
  createDeploymentPolicy,
  createProductionDecisionReport,
  createSignedDeploymentBundle,
  createTrustCircle,
  signEvent,
  verifyAdmissionRequest,
  verifyProductionDeployment,
  verifySignedDeploymentBundle,
} from '../../src/index.js'
import type { EventTemplate, SignedDeploymentBundle, UseCaseDeploymentPolicy, UseCaseProfile } from '../../src/index.js'

// A bundle whose policy names required circles, or whose profile sets a number
// of signers for each circle, is written as version 2, which a verifier that
// does not read those fields refuses outright. Every other bundle is written as
// version 1, as before.

const NOW = 1_778_000_000
const OPERATOR_KEY = '44'.repeat(32)
const PUBLISHER_KEY = '77'.repeat(32)
const key = (byte: string) => ({ priv: byte.repeat(32), pub: bytesToHex(schnorr.getPublicKey(hexToBytes(byte.repeat(32)))) })
const PUBLISHER = key('77').pub
const applicant = key('5a')
const groups = [['61', '62', '63'], ['64', '65', '66']].map(bytes => bytes.map(key))
const circles = groups.map(group => createTrustCircle(group.map(member => member.pub), { scope: 'bundle.versions' }))
const accepted = circles.map(circle => circle.circleId)

function assertion(index: number, signers: number): EventTemplate {
  const circle = circles[index]
  const contributions = groups[index].slice(0, signers).map(member => contributeAssertion(
    circle, applicant.pub, { rank: 95 }, member.priv, circle.members.indexOf(member.pub), { proofVersion: 'v2' },
  ))
  return signEvent({ ...aggregateContributions(circle, applicant.pub, contributions, { proofVersion: 'v2' }), created_at: NOW }, PUBLISHER_KEY)
}
const both = [assertion(0, 3), assertion(1, 3)]

const FM = FEDERATED_MODERATION_PROFILE
const perCircle = (value: number): UseCaseProfile => ({ ...FM, federation: { ...FM.federation!, minSignersPerCircle: value } })
const policyFor = (profile: UseCaseProfile, extra: Record<string, unknown> = {}): UseCaseDeploymentPolicy => createDeploymentPolicy(profile, {
  acceptedCircleIds: accepted, acceptedPublishers: [PUBLISHER], expectedSubject: applicant.pub, metricPolicies: { rank: { min: 0, max: 100 } }, now: NOW, ...extra,
})
const options = { expiresAt: NOW + 600, id: 'versions', issuedAt: NOW - 10, privateKey: OPERATOR_KEY }
const plainPolicy = policyFor(FM)
const requiredPolicy = policyFor(FM, { requiredCircleIds: accepted })
const perCirclePolicy = policyFor(perCircle(2))

/** Signed as the builder signs, the payload's keys sorted under the type line, with the version given */
function signedAs(version: unknown, policy: unknown): SignedDeploymentBundle {
  const sorted = (value: unknown) => JSON.stringify(value, (_key, child: unknown) => (child !== null && typeof child === 'object' && !Array.isArray(child)
    ? Object.fromEntries(Object.keys(child as object).sort().map(name => [name, (child as Record<string, unknown>)[name]]))
    : child))
  const payload = { version, type: DEPLOYMENT_BUNDLE_TYPE, expiresAt: options.expiresAt, id: options.id, issuedAt: options.issuedAt, policy: JSON.parse(JSON.stringify(policy)), signer: key('44').pub }
  const digest = sha256(new TextEncoder().encode(`${DEPLOYMENT_BUNDLE_TYPE}:v1\n${sorted(payload)}`))
  return { ...payload, signature: bytesToHex(schnorr.sign(digest, hexToBytes(OPERATOR_KEY))) } as SignedDeploymentBundle
}
const trusted = { now: NOW + 1, trustedPublishers: [key('44').pub] }
const codes = (result: { issues?: ReadonlyArray<{ code: string }> }) => (result.issues ?? []).map(issue => issue.code)

describe('the version a bundle is written with', () => {
  it('writes version 1, with the fields it has always had, for a policy that uses neither field', () => {
    const bundle = createSignedDeploymentBundle(plainPolicy, options)
    expect(bundle.version).toBe(1)
    expect(Object.keys(bundle)).toStrictEqual(['version', 'type', 'expiresAt', 'id', 'issuedAt', 'policy', 'signer', 'signature'])
  })

  it('writes version 2 for a policy that names required circles', () => {
    expect(createSignedDeploymentBundle(requiredPolicy, options).version).toBe(2)
  })

  it('writes version 2 for a policy whose profile sets a number of signers for each circle', () => {
    expect(createSignedDeploymentBundle(perCirclePolicy, options).version).toBe(2)
  })

  it('writes version 1 where a field is left undefined, as JSON leaves it out', () => {
    const policy = { ...plainPolicy, requiredCircleIds: undefined, profile: { ...FM, federation: { ...FM.federation!, minSignersPerCircle: undefined } } }
    expect(createSignedDeploymentBundle(policy as unknown as UseCaseDeploymentPolicy, options).version).toBe(1)
  })

  it('signs the version it writes, so the version cannot be changed after signing', () => {
    const bundle = createSignedDeploymentBundle(requiredPolicy, options)
    const changed = { ...bundle, version: 1 } as unknown as SignedDeploymentBundle
    expect(verifySignedDeploymentBundle(changed, trusted).signatureValid).toBe(false)
  })
})

describe('the versions a verifier reads', () => {
  it('accepts a version 1 bundle whose policy uses neither field', () => {
    expect(verifySignedDeploymentBundle(createSignedDeploymentBundle(plainPolicy, options), trusted).valid).toBe(true)
  })

  it.each([['required circles', requiredPolicy], ['a per-circle number', perCirclePolicy]])('accepts a version 2 bundle whose policy uses %s', (_label, policy) => {
    expect(verifySignedDeploymentBundle(createSignedDeploymentBundle(policy, options), trusted).valid).toBe(true)
  })

  it('accepts a version 2 bundle whose policy uses neither field', () => {
    expect(verifySignedDeploymentBundle(signedAs(2, plainPolicy), trusted).valid).toBe(true)
  })

  it.each([['required circles', requiredPolicy], ['a per-circle number', perCirclePolicy]])('refuses a version 1 bundle whose policy uses %s', (_label, policy) => {
    const result = verifySignedDeploymentBundle(signedAs(1, policy), trusted)
    expect([result.valid, result.signatureValid, result.errors]).toStrictEqual([
      false, true, ['bundle version must be 2 where its policy names requiredCircleIds or its profile minSignersPerCircle'],
    ])
    expect(codes(result)).toStrictEqual(['bundle.version_invalid'])
  })

  it.each<[string, unknown]>([['0', 0], ['3', 3], ['"2"', '2'], ['null', null], ['1.5', 1.5]])('refuses version %s', (_label, version) => {
    const result = verifySignedDeploymentBundle(signedAs(version, plainPolicy), trusted)
    expect([result.valid, result.errors]).toStrictEqual([false, ['bundle version must be 1 or 2']])
  })

  it('rejects a deployment from an authentic version 1 bundle that uses a field, and applies its policy', () => {
    const bundle = signedAs(1, requiredPolicy)
    const met = verifyProductionDeployment(both, bundle, trusted)
    expect([met.decision, codes(met)]).toStrictEqual(['reject', ['bundle.version_invalid']])
    const missing = verifyProductionDeployment([both[0]], bundle, trusted)
    expect(missing.decision).toBe('reject')
    expect(codes(missing)).toEqual(expect.arrayContaining(['bundle.version_invalid', 'federation.circle_missing']))
    expect(createProductionDecisionReport(met).recommendedAction).toBe('operator-action')
  })

  it('denies an admission request whose bundle is version 1 and uses a field', () => {
    const challenge = createAdmissionChallenge({ applicantPubkey: applicant.pub, audience: 'relay.example', issuedAt: NOW, expiresAt: NOW + 60, nonce: 'ab'.repeat(32) })
    const presentation = createAdmissionPresentation(challenge, applicant.priv, { createdAt: NOW + 1 })
    const request = (bundle: SignedDeploymentBundle) => verifyAdmissionRequest(both, bundle, challenge, presentation, { ...trusted, expectedAudience: 'relay.example' }).decision
    expect(request(createSignedDeploymentBundle(requiredPolicy, options))).toBe('admit')
    expect(request(signedAs(1, requiredPolicy))).toBe('deny')
  })

  it('reads either message as the bundle version code', () => {
    expect(classifyVerificationError('bundle version must be 1 or 2').code).toBe('bundle.version_invalid')
    expect(classifyVerificationError('bundle version must be 2 where its policy names requiredCircleIds or its profile minSignersPerCircle').code).toBe('bundle.version_invalid')
  })
})
