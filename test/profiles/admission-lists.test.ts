import { describe, expect, it } from 'vitest'
import { assertion as relayAdmissionAssertion } from '../../examples/use-cases/relay-community-admission.js'
import { keys, subjectPubkey } from '../../examples/use-cases/_shared.js'
import {
  RELAY_COMMUNITY_ADMISSION_PROFILE,
  classifyVerificationError,
  createAdmissionChallenge,
  createAdmissionPresentation,
  createCircleManifest,
  createDeploymentPolicy,
  createSignedDeploymentBundle,
  signEvent,
  verifyAdmissionPresentation,
  verifyAdmissionRequest,
  resolveCircleManifests,
  verifyCircleManifest,
} from '../../src/index.js'
import type { AdmissionPresentation, EventTemplate, VerifyAdmissionRequestOptions } from '../../src/index.js'

// A list the operator keeps of what must not pass: revoked applicants, used
// challenges, revoked circles. A key is the same key in any case and with
// spaces around it, so an entry is read that way. One that is still not a key
// is a list the verifier cannot trust, so the request it guards fails.

const audience = 'relay:wss://relay.example.com'
const now = relayAdmissionAssertion.created_at ?? 0
const otherKey = 'ab'.repeat(32)

function tagValue(event: EventTemplate, name: string): string[] {
  const tag = event.tags.find(t => t[0] === name)
  if (tag === undefined) throw new Error(`missing ${name} tag`)
  return tag.slice(1)
}

const manifest = createCircleManifest({
  issuedAt: now,
  expiresAt: now + 900,
  members: tagValue(relayAdmissionAssertion, 'veil-ring'),
  name: 'Admission reviewers',
  profileIds: [RELAY_COMMUNITY_ADMISSION_PROFILE.id],
  purpose: 'Relay admission test',
})
const policy = createDeploymentPolicy(RELAY_COMMUNITY_ADMISSION_PROFILE, {
  circleManifests: [manifest],
  expectedSubject: tagValue(relayAdmissionAssertion, 'd')[0],
  metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
  now,
  rejectUnknownMetrics: true,
  requireNostrSignature: true,
})
const bundle = createSignedDeploymentBundle(policy, { expiresAt: now + 900, id: 'admission-lists', issuedAt: now, privateKey: '66'.repeat(32) })
const vouch = signEvent(relayAdmissionAssertion, '55'.repeat(32))
const challenge = createAdmissionChallenge({ applicantPubkey: subjectPubkey, audience, expiresAt: now + 60, issuedAt: now, nonce: 'ab'.repeat(32) })
const presentation = createAdmissionPresentation(challenge, keys[3].priv, { createdAt: now + 1 })

function request(extra: Record<string, unknown>, given: AdmissionPresentation = presentation) {
  return verifyAdmissionRequest(vouch, bundle, challenge, given, {
    expectedAudience: audience,
    now: now + 1,
    trustedPublishers: [bundle.signer],
    ...extra,
  } as VerifyAdmissionRequestOptions)
}

const spellings: Array<[string, (key: string) => string]> = [
  ['upper case', key => key.toUpperCase()],
  ['mixed case', key => key.slice(0, 32).toUpperCase() + key.slice(32)],
  ['spaces around it', key => `  ${key} `],
  ['a newline after it', key => `${key}\n`],
]
const unreadable: Array<[string, unknown]> = [
  ['an npub', `npub1${'q'.repeat(58)}`],
  ['a nostr: prefix', `nostr:${otherKey}`],
  ['63 characters', otherKey.slice(1)],
  ['65 characters', `${otherKey}0`],
  ['64 characters that are not hex', 'g'.repeat(64)],
  ['a number', 5],
  ['null', null],
  ['an object', {}],
]
const notAList: Array<[string, unknown]> = [
  ['a key on its own', subjectPubkey],
  ['a number', 5],
  ['an object', { key: subjectPubkey }],
  ['null', null],
  ['a list that throws as it is read', { [Symbol.iterator]: () => { throw new Error('unreadable') } }],
]

describe('the revoked-applicant list', () => {
  it('admits as before with no list, or an empty one', () => {
    expect(request({}).decision).toBe('admit')
    expect(request({ revokedApplicantPubkeys: [] }).decision).toBe('admit')
  })

  it('still revokes the key as written, and admits an applicant not on the list', () => {
    expect(request({ revokedApplicantPubkeys: [subjectPubkey] }).decision).toBe('revoke')
    expect(request({ revokedApplicantPubkeys: [otherKey] }).decision).toBe('admit')
  })

  it.each(spellings)('revokes the applicant written with %s', (_name, spell) => {
    const result = request({ revokedApplicantPubkeys: [spell(subjectPubkey)] })

    expect(result.valid).toBe(false)
    expect(result.decision).toBe('revoke')
    expect(result.errors).toContain('admission applicant is revoked')
  })

  it('reads a Set and a generator as lists', () => {
    function* entries() { yield subjectPubkey.toUpperCase() }

    expect(request({ revokedApplicantPubkeys: new Set([subjectPubkey.toUpperCase()]) }).decision).toBe('revoke')
    expect(request({ revokedApplicantPubkeys: entries() }).decision).toBe('revoke')
  })

  it.each(unreadable)('denies the request for a list holding %s', (_name, entry) => {
    const result = request({ revokedApplicantPubkeys: [otherKey, entry] })

    expect(result.valid).toBe(false)
    expect(result.decision).toBe('deny')
    expect(result.errors).toContain('revokedApplicantPubkeys[1] is not a 64-character hex pubkey')
  })

  it('names the first unreadable entry and counts the rest', () => {
    expect(request({ revokedApplicantPubkeys: [5, 'x', otherKey, null] }).errors)
      .toContain('revokedApplicantPubkeys[0] is not a 64-character hex pubkey (and 2 more)')
  })

  it('revokes an applicant on the list even where another entry cannot be read', () => {
    const result = request({ revokedApplicantPubkeys: [subjectPubkey.toUpperCase(), `npub1${'q'.repeat(58)}`] })

    expect(result.decision).toBe('revoke')
    expect(result.errors).toEqual(expect.arrayContaining(['admission applicant is revoked', 'revokedApplicantPubkeys[1] is not a 64-character hex pubkey']))
  })

  it.each(notAList)('denies the request when the list is %s', (_name, value) => {
    const result = request({ revokedApplicantPubkeys: value })

    expect(result.valid).toBe(false)
    expect(result.decision).toBe('deny')
    expect(result.errors).toContain('revokedApplicantPubkeys must be a list of pubkeys')
  })

  it('revokes an applicant on the list whose presentation writes the key in upper case', () => {
    const shouting = { ...presentation, applicantPubkey: subjectPubkey.toUpperCase() }

    expect(request({}, shouting).decision).toBe('deny')
    expect(request({ revokedApplicantPubkeys: [subjectPubkey] }, shouting).decision).toBe('revoke')
  })

  it('still revokes an applicant read before the list failed', () => {
    function* failing() { yield subjectPubkey; throw new Error('the store went away') }
    const result = request({ revokedApplicantPubkeys: failing() })

    expect(result.decision).toBe('revoke')
    expect(result.errors).toEqual(expect.arrayContaining(['admission applicant is revoked', 'revokedApplicantPubkeys must be a list of pubkeys']))
  })

  it.each<[string, unknown]>([
    ['an object whose every field throws', new Proxy({}, { get() { throw new Error('unreadable') } })],
    ['an object whose iterator cannot be read', Object.defineProperty({}, Symbol.iterator, { get() { throw new Error('unreadable') } })],
    ['a revoked proxy', (() => { const { proxy, revoke } = Proxy.revocable([], {}); revoke(); return proxy })()],
  ])('denies the request, without throwing, for a list that is %s', (_name, value) => {
    let result: ReturnType<typeof request> | undefined
    expect(() => { result = request({ revokedApplicantPubkeys: value }) }).not.toThrow()

    expect(result?.decision).toBe('deny')
    expect(result?.errors).toContain('revokedApplicantPubkeys must be a list of pubkeys')
  })

  // The applicant comes from the presentation, which can hold anything
  it.each([['a number', 5], ['an object', {}], ['a list', [subjectPubkey]], ['a very long string', 'A'.repeat(1_000_000)]])(
    'does not throw on an applicant that is %s', (_name, applicantPubkey) => {
      const result = request({ revokedApplicantPubkeys: [subjectPubkey] }, { ...presentation, applicantPubkey } as unknown as AdmissionPresentation)

      expect(result.valid).toBe(false)
      expect(result.decision).not.toBe('admit')
    },
  )
})

describe('the used-challenge list', () => {
  const check = (usedChallengeIds: unknown) =>
    verifyAdmissionPresentation(presentation, challenge, { now: now + 1, usedChallengeIds } as never)

  it('passes as before with no list, or one without the challenge', () => {
    expect(check(undefined).valid).toBe(true)
    expect(check([otherKey]).valid).toBe(true)
  })

  it.each(spellings)('treats the challenge as used when its id is written with %s', (_name, spell) => {
    const result = check([spell(challenge.id)])

    expect(result.valid).toBe(false)
    expect(result.replayed).toBe(true)
    expect(result.errors).toContain('admission challenge has already been used')
  })

  it.each(unreadable)('fails the presentation for a list holding %s', (_name, entry) => {
    const result = check([entry])

    expect(result.valid).toBe(false)
    expect(result.errors).toContain('usedChallengeIds[0] is not a 64-character hex challenge id')
  })

  it.each(notAList)('fails the presentation when the list is %s', (_name, value) => {
    const result = check(value)

    expect(result.valid).toBe(false)
    expect(result.errors).toContain('usedChallengeIds must be a list of challenge ids')
  })

  it('reads a stored challenge whose id has spaces around it as the challenge it is', () => {
    const stored = { ...challenge, id: ` ${challenge.id} ` }
    const result = verifyAdmissionPresentation(presentation, stored, { now: now + 1, usedChallengeIds: [challenge.id] })

    expect(result.valid).toBe(false)
    expect(result.replayed).toBe(true)
  })

  it('still finds a challenge read before the list failed', () => {
    function* failing() { yield challenge.id; throw new Error('the store went away') }
    const result = check(failing())

    expect(result.replayed).toBe(true)
    expect(result.valid).toBe(false)
  })

  it('denies the admission request for a used challenge written in upper case', () => {
    expect(request({ usedChallengeIds: [challenge.id.toUpperCase()] }).decision).toBe('deny')
  })
})

describe('the revoked-circle list given to verifyCircleManifest', () => {
  const check = (revokedCircleIds: unknown) => verifyCircleManifest(manifest, { now, revokedCircleIds } as never)

  it('passes as before with no list, or one without the circle', () => {
    expect(check(undefined).valid).toBe(true)
    expect(check([otherKey]).valid).toBe(true)
  })

  it.each(spellings)('revokes the circle written with %s', (_name, spell) => {
    const result = check([spell(manifest.circleId)])

    expect(result.valid).toBe(false)
    expect(result.errors).toContain('manifest circle is revoked by deployment policy')
  })

  it.each(unreadable)('fails the manifest for a list holding %s', (_name, entry) => {
    const result = check([entry])
    const message = 'revokedCircleIds[0] is not a 64-character hex circle id'

    expect(result.valid).toBe(false)
    expect(result.errors).toContain(message)
    expect(classifyVerificationError(message).code).toBe('circle.accepted_invalid')
  })

  it('still finds a manifest whose own id is written in upper case', () => {
    const shouting = { ...manifest, circleId: manifest.circleId.toUpperCase() }

    expect(verifyCircleManifest(shouting, { now, revokedCircleIds: [manifest.circleId.toUpperCase()] }).errors)
      .toContain('manifest circle is revoked by deployment policy')
  })

  it.each(notAList)('fails the manifest when the list is %s', (_name, value) => {
    const result = check(value)
    const message = 'revokedCircleIds must be a list of circle ids'

    expect(result.valid).toBe(false)
    expect(result.errors).toContain(message)
    expect(classifyVerificationError(message).code).toBe('circle.accepted_invalid')
  })
})

// A deployment's own manifests are each checked strictly for their own lists.
// What they revoke between them is not a list a caller gave, so a bad entry in
// one manifest is that manifest's error, and no other manifest's.
describe('the revocations a set of manifests makes between them', () => {
  const healthy = createCircleManifest({
    issuedAt: now,
    expiresAt: now + 900,
    members: ['11', '22', '33'].map(byte => byte.repeat(32)).sort(),
    name: 'Healthy circle',
    profileIds: [RELAY_COMMUNITY_ADMISSION_PROFILE.id],
    purpose: 'Relay admission test',
  })

  it('reports a bad entry only against the manifest that holds it', () => {
    const holding = { ...manifest, revokedCircleIds: [`npub1${'q'.repeat(58)}`] }
    const resolution = resolveCircleManifests([healthy, holding], { now })

    expect(resolution.acceptedCircleIds).toContain(healthy.circleId)
    expect(resolution.errors.filter(error => error.startsWith('manifest[0]'))).toEqual([])
    expect(resolution.errors.some(error => error.includes('is not a 64-character hex circle id'))).toBe(false)
  })

  it('matches what the manifests revoke between them as written, as before', () => {
    const revoking = { ...healthy, revokedCircleIds: [manifest.circleId] }
    const shouting = { ...manifest, circleId: manifest.circleId.toUpperCase() }
    const resolution = resolveCircleManifests([revoking, shouting], { now })

    expect(resolution.errors.some(error => error.includes('manifest circle is revoked by deployment policy'))).toBe(false)
  })

  it('still accepts a healthy manifest beside a revoked one whose own id is malformed', () => {
    const retired = { ...manifest, circleId: 'retired-circle', status: 'revoked' as const }
    const resolution = resolveCircleManifests([healthy, retired], { now })

    expect(resolution.acceptedCircleIds).toContain(healthy.circleId)
    expect(resolution.errors.filter(error => error.startsWith('manifest[0]'))).toEqual([])
  })
})
