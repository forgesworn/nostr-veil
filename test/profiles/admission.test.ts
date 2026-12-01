import { describe, expect, it } from 'vitest'
import { assertion as relayAdmissionAssertion } from '../../examples/use-cases/relay-community-admission.js'
import { keys, subjectPubkey } from '../../examples/use-cases/_shared.js'
import {
  NIP85_KINDS,
  RELAY_COMMUNITY_ADMISSION_PROFILE,
  createAdmissionChallenge,
  createAdmissionPresentation,
  createCircleManifest,
  createDeploymentPolicy,
  createSignedDeploymentBundle,
  signEvent,
  verifyAdmissionPresentation,
  verifyAdmissionRequest,
} from '../../src/index.js'
import type { AdmissionPresentation, EventTemplate } from '../../src/index.js'

const BUNDLE_PUBLISHER_KEY = '66'.repeat(32)
const RELAY_PUBLISHER_KEY = '55'.repeat(32)
const audience = 'relay:wss://relay.example.com'
const now = relayAdmissionAssertion.created_at ?? 0

function tagValue(event: EventTemplate, name: string): string {
  const value = event.tags.find(tag => tag[0] === name)?.[1]
  if (value === undefined) throw new Error(`missing ${name} tag`)
  return value
}

function circleMembers(event: EventTemplate): string[] {
  const members = event.tags.find(tag => tag[0] === 'veil-ring')?.slice(1)
  if (members === undefined) throw new Error('missing veil-ring tag')
  return members
}

function signedBundle(acceptedPublishers?: readonly string[]) {
  const manifest = createCircleManifest({
    issuedAt: now,
    expiresAt: now + 900,
    members: circleMembers(relayAdmissionAssertion),
    name: 'Admission reviewers',
    profileIds: [RELAY_COMMUNITY_ADMISSION_PROFILE.id],
    purpose: 'Relay admission test',
  })
  const policy = createDeploymentPolicy(RELAY_COMMUNITY_ADMISSION_PROFILE, {
    circleManifests: [manifest],
    expectedSubject: tagValue(relayAdmissionAssertion, 'd'),
    metricPolicies: {
      rank: { required: true, min: 0, max: 100, integer: true },
    },
    now,
    rejectUnknownMetrics: true,
    requireNostrSignature: true,
    ...(acceptedPublishers === undefined ? {} : { acceptedPublishers }),
  })

  return createSignedDeploymentBundle(policy, {
    expiresAt: now + 900,
    id: 'relay-admission-gate',
    issuedAt: now,
    privateKey: BUNDLE_PUBLISHER_KEY,
  })
}

function challengeFor(applicantPubkey = subjectPubkey) {
  return createAdmissionChallenge({
    applicantPubkey,
    audience,
    expiresAt: now + 60,
    issuedAt: now,
    nonce: 'ab'.repeat(32),
  })
}

describe('relay/community admission reference flow', () => {
  it('verifies an additive admission handshake around an unchanged NIP-85 30382 vouch', () => {
    const challenge = challengeFor()
    const presentation = createAdmissionPresentation(challenge, keys[3].priv, { createdAt: now + 1 })
    const vouch = signEvent(relayAdmissionAssertion, RELAY_PUBLISHER_KEY)
    const bundle = signedBundle()
    const result = verifyAdmissionRequest(vouch, bundle, challenge, presentation, {
      expectedAudience: audience,
      now: now + 1,
      trustedPublishers: [bundle.signer],
    })

    expect(relayAdmissionAssertion.kind).toBe(NIP85_KINDS.USER)
    expect(relayAdmissionAssertion.tags.some(tag => tag[0].startsWith('admission-'))).toBe(false)
    expect(result.valid, result.errors.join('; ')).toBe(true)
    expect(result.decision).toBe('admit')
    expect(result.applicantPubkey).toBe(subjectPubkey)
    expect(result.presentation.signatureValid).toBe(true)
    expect(result.deployment.valid).toBe(true)
  })

  // The vouch's ring signatures are public, so anyone can sign the same proof
  // as their own Nostr event. A gate that names its publisher must refuse it.
  it('denies a vouch republished by a key the deployment does not name', () => {
    const fromRelay = signEvent(relayAdmissionAssertion, RELAY_PUBLISHER_KEY)
    const fromOutsider = signEvent(relayAdmissionAssertion, '77'.repeat(32))
    const bundle = signedBundle([fromRelay.pubkey])
    const challenge = challengeFor()
    const presentation = createAdmissionPresentation(challenge, keys[3].priv, { createdAt: now + 1 })
    const options = { expectedAudience: audience, now: now + 1, trustedPublishers: [bundle.signer] }

    const admitted = verifyAdmissionRequest(fromRelay, bundle, challenge, presentation, options)
    const denied = verifyAdmissionRequest(fromOutsider, bundle, challenge, presentation, options)

    expect(admitted.decision, admitted.errors.join('; ')).toBe('admit')
    expect(denied.valid).toBe(false)
    expect(denied.decision).toBe('deny')
    expect(denied.errors).toEqual(['event[0] publisher is not accepted by deployment policy'])
    // Without the list the same republished vouch is admitted
    expect(verifyAdmissionRequest(fromOutsider, signedBundle(), challenge, presentation, options).decision).toBe('admit')
  })

  it('rejects replayed, wrong-audience, and expired presentations before admission policy runs', () => {
    const challenge = challengeFor()
    const presentation = createAdmissionPresentation(challenge, keys[3].priv, { createdAt: now + 1 })

    const replayed = verifyAdmissionPresentation(presentation, challenge, {
      now: now + 1,
      usedChallengeIds: [challenge.id],
    })
    const wrongAudience = verifyAdmissionPresentation(presentation, challenge, {
      expectedAudience: 'relay:wss://other.example.com',
      now: now + 1,
    })
    const expired = verifyAdmissionPresentation(presentation, challenge, {
      now: now + 61,
    })

    expect(replayed.valid).toBe(false)
    expect(replayed.errors.join('; ')).toContain('already been used')
    expect(wrongAudience.valid).toBe(false)
    expect(wrongAudience.errors.join('; ')).toContain('audience does not match')
    expect(expired.valid).toBe(false)
    expect(expired.errors.join('; ')).toContain('expired')
  })

  it('rejects expired challenges when no now is supplied (fail closed)', () => {
    const challenge = challengeFor()
    const presentation = createAdmissionPresentation(challenge, keys[3].priv, { createdAt: now + 1 })
    const result = verifyAdmissionPresentation(presentation, challenge)

    expect(result.valid).toBe(false)
    expect(result.errors.join('; ')).toContain('admission challenge is expired')
  })

  it('reports malformed presentations instead of treating them as weak admissions', () => {
    const challenge = challengeFor()
    const presentation = createAdmissionPresentation(challenge, keys[3].priv, { createdAt: now + 1 })
    const malformed = verifyAdmissionPresentation({
      ...presentation,
      createdAt: -1,
      signature: 'bad',
    }, challenge, { now: now + 1 })

    expect(malformed.valid).toBe(false)
    expect(malformed.errors.join('; ')).toContain('presentation createdAt')
    expect(malformed.errors.join('; ')).toContain('presentation signature')
  })

  it('rejects a valid presentation when the vouch is for a different pubkey', () => {
    const challenge = challengeFor(keys[2].pub)
    const presentation = createAdmissionPresentation(challenge, keys[2].priv, { createdAt: now + 1 })
    const vouch = signEvent(relayAdmissionAssertion, RELAY_PUBLISHER_KEY)
    const bundle = signedBundle()
    const result = verifyAdmissionRequest(vouch, bundle, challenge, presentation, {
      expectedAudience: audience,
      now: now + 1,
      trustedPublishers: [bundle.signer],
    })

    expect(result.valid).toBe(false)
    expect(result.decision).toBe('deny')
    expect(result.errors.join('; ')).toContain('vouch subject does not match presentation applicant')
  })

  it('separates proof validity from admission action bands and revocation policy', () => {
    const challenge = challengeFor()
    const presentation = createAdmissionPresentation(challenge, keys[3].priv, { createdAt: now + 1 })
    const vouch = signEvent(relayAdmissionAssertion, RELAY_PUBLISHER_KEY)
    const bundle = signedBundle()

    const rateLimited = verifyAdmissionRequest(vouch, bundle, challenge, presentation, {
      admitRank: 95,
      expectedAudience: audience,
      now: now + 1,
      rateLimitRank: 90,
      trustedPublishers: [bundle.signer],
    })
    const revoked = verifyAdmissionRequest(vouch, bundle, challenge, presentation, {
      expectedAudience: audience,
      now: now + 1,
      revokedApplicantPubkeys: [subjectPubkey],
      trustedPublishers: [bundle.signer],
    })

    expect(rateLimited.valid).toBe(true)
    expect(rateLimited.decision).toBe('rate-limit')
    expect(revoked.valid).toBe(false)
    expect(revoked.decision).toBe('revoke')
    expect(revoked.errors.join('; ')).toContain('applicant is revoked')
  })
})

// The admission challenge builder returns no challenge that the verifier turns
// away: what it holds of each option is of the type the verifier reads
describe("the admission builders' own options", () => {
  const nonce = 'ab'.repeat(32)
  const sound = { applicantPubkey: subjectPubkey, audience, expiresAt: now + 60, issuedAt: now, nonce }
  type Options = Parameters<typeof createAdmissionChallenge>[0]
  const trimming = (result: unknown) => ({ trim: () => result })
  const lowering = (result: unknown) => ({ toLowerCase: () => result })
  const writingAsHex = { toLowerCase: () => ({ length: 64, toString: () => nonce }) }

  // Each option over values a caller can pass, and whether the builder builds
  const kinds: Array<[string, string, 'builds' | 'refuses', unknown]> = [
    ['applicantPubkey', 'a String object', 'builds', new String(subjectPubkey)],
    ['applicantPubkey', 'an object that lowers to the key', 'builds', lowering(subjectPubkey)],
    ['applicantPubkey', 'an object that lowers to an object writing as the key', 'refuses', lowering({ toString: () => subjectPubkey })],
    ['applicantPubkey', 'an object that lowers to a number', 'refuses', lowering(5)],
    ['audience', 'a String object', 'builds', new String(audience)],
    ['audience', 'an object that trims to the audience', 'builds', trimming(audience)],
    ['audience', 'an object that trims to a number', 'refuses', trimming(5)],
    ['audience', 'an object that trims to a list', 'refuses', trimming([audience])],
    ['audience', 'blank', 'refuses', '  '],
    ['audience', 'with a space inside', 'refuses', 'relay: wss://relay.example.com'],
    ['nonce', 'a String object', 'builds', new String(nonce)],
    ['nonce', 'an object that trims to a String object', 'builds', trimming(new String(nonce))],
    ['nonce', 'an object that trims to an object writing as hex', 'refuses', trimming(writingAsHex)],
    ['nonce', 'too short', 'refuses', 'ab'.repeat(8)],
    ['nonce', 'of odd length', 'refuses', `${nonce}a`],
  ]

  it.each(kinds)('given %s as %s, %s', (name, _what, outcome, value) => {
    let challenge: ReturnType<typeof createAdmissionChallenge> | undefined
    let refusal: unknown
    try {
      challenge = createAdmissionChallenge({ ...sound, [name]: value } as Options)
    } catch (error) {
      refusal = error
    }

    expect(challenge === undefined ? 'refuses' : 'builds', String(refusal)).toBe(outcome)
    if (challenge === undefined) return
    const held = challenge
    const presentation = createAdmissionPresentation(held, keys[3].priv, { createdAt: now + 1 })
    const options = { now: now + 1, expectedAudience: audience, expectedApplicantPubkey: subjectPubkey }
    const asGiven = verifyAdmissionPresentation(presentation, held, options)
    const asJson = verifyAdmissionPresentation(
      JSON.parse(JSON.stringify(presentation)) as AdmissionPresentation,
      JSON.parse(JSON.stringify(held)) as typeof held,
      options,
    )

    expect([asGiven.valid, asJson.valid], asGiven.errors.concat(asJson.errors).join('; ')).toEqual([true, true])
  })

  it.each([
    ['an applicant key that lowers to an object', { applicantPubkey: lowering({ toString: () => subjectPubkey }) }, 'applicantPubkey must be a 64-character lowercase hex string'],
    ['an audience that trims to a number', { audience: trimming(5) }, 'audience must be a string'],
    ['a nonce that trims to an object', { nonce: trimming(writingAsHex) }, 'nonce must be at least 16 bytes of lowercase hex'],
  ])('refuses %s', (_given, change, message) => {
    expect(() => createAdmissionChallenge({ ...sound, ...change } as Options)).toThrow(message)
  })

  it('refuses a presentation key given as a String object, in its own words', () => {
    const key = new String(keys[3].priv) as unknown as string

    expect(() => createAdmissionPresentation(challengeFor(), key, { createdAt: now + 1 }))
      .toThrow('privateKey must be a 64-character lowercase hex string')
  })
})
