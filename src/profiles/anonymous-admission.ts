import { lsagSign, lsagVerify } from '@forgesworn/ring-sig'
import { schnorr, secp256k1 } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'
import { createTrustCircle } from '../proof/circle.js'
import {
  ADMISSION_CHALLENGE_TYPE,
  ADMISSION_PRESENTATION_TYPE,
  createAdmissionChallenge,
  createAdmissionPresentation,
  verifyAdmissionPresentation,
} from './admission.js'
import { nowSeconds } from './time.js'
import type { AdmissionChallenge, AdmissionPresentation } from './admission.js'
import type {
  AnonymousAdmissionGateWithPresentation, AnonymousAdmissionOptions, AnonymousAdmissionProof, AnonymousAdmissionRequest,
} from './types.js'

const DOMAIN = 'nostr-veil:anonymous-admission:v1'
const MAX_MEMBERS = 64
const CHALLENGE_LIFETIME = 120
const HEX64 = /^[0-9a-f]{64}$/u
const KEY_IMAGE = /^0[23][0-9a-f]{64}$/u
const CHALLENGE_FIELDS = ['version', 'type', 'id', 'applicantPubkey', 'audience', 'nonce', 'issuedAt', 'expiresAt'] as const
const PRESENTATION_FIELDS = ['version', 'type', 'applicantPubkey', 'audience', 'challengeId', 'createdAt', 'signature'] as const

function isHex64(value: unknown): value is string {
  return typeof value === 'string' && value.length === 64 && HEX64.test(value)
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isPubkey(value: unknown): value is string {
  if (!isHex64(value)) return false
  try {
    secp256k1.Point.fromHex(`02${value}`).assertValidity()
    return true
  } catch {
    return false
  }
}

function digest(values: readonly (string | number)[]): string {
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify(values))))
}

// Read only the bounded wire fields that the protocol uses.
function dataField(input: unknown, key: string): unknown {
  if (input === null || typeof input !== 'object') return undefined
  try {
    const descriptor = Object.getOwnPropertyDescriptor(input, key)
    return descriptor !== undefined && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined
  } catch {
    return undefined
  }
}

function snapshot<T>(input: unknown, names: readonly (keyof T & string)[]): T {
  return Object.fromEntries(names.map(name => [name, dataField(input, name)])) as T
}

function readProof(input: unknown, ringSize: number) {
  const { keyImage, c0, responses } = snapshot<AnonymousAdmissionProof>(input, ['keyImage', 'c0', 'responses'])
  if (typeof keyImage !== 'string' || keyImage.length !== 66 || !KEY_IMAGE.test(keyImage) || !isHex64(c0)
    || dataField(responses, 'length') !== ringSize) return undefined
  try {
    if (!Array.isArray(responses)) return undefined
  } catch {
    return undefined
  }
  const values: string[] = []
  for (let index = 0; index < ringSize; index++) {
    const value = dataField(responses, String(index))
    if (!isHex64(value)) return undefined
    values.push(value)
  }
  return { keyImage, c0, responses: values }
}

/** Configure a private membership gate using the roster approved for this community and period. */
export function createAnonymousAdmissionGate(options: AnonymousAdmissionOptions): AnonymousAdmissionGateWithPresentation {
  const { audience, members, startsAt, endsAt } = options
  if (typeof audience !== 'string' || !/^[!-~]{1,256}$/u.test(audience) || audience.trim() !== audience
    || !isTimestamp(startsAt) || !isTimestamp(endsAt) || startsAt >= endsAt) {
    throw new Error('Invalid anonymous admission audience or period')
  }
  if (!Array.isArray(members) || members.length < 2 || members.length > MAX_MEMBERS) {
    throw new Error(`An anonymous admission roster needs 2 to ${MAX_MEMBERS} enrolment keys`)
  }
  const circle = createTrustCircle([...members])
  if (!circle.members.every(isPubkey)) throw new Error('Invalid enrolment key in the approved roster')

  const periodId = digest([DOMAIN, 'period', audience, startsAt, endsAt])
  const id = digest([DOMAIN, 'gate', periodId, circle.circleId])
  // The message binds the challenge and roster. The key image spans all
  // challenges in the period so a second session key cannot spend a second slot.
  const electionId = `${DOMAIN}:${periodId}`
  const messageFor = (challenge: AdmissionChallenge) => `${id}:${challenge.id}`
  const active = (now: number) => isTimestamp(now) && now >= startsAt && now < endsAt
  const sessionKeyAllowed = (key: unknown): key is string => isPubkey(key) && !circle.members.includes(key)

  function checkedChallenge(input: unknown, now: number): AdmissionChallenge | undefined {
    const challenge = snapshot<AdmissionChallenge>(input, CHALLENGE_FIELDS)
    const { issuedAt, expiresAt, applicantPubkey, nonce } = challenge
    if (!active(now) || challenge.version !== 1 || challenge.type !== ADMISSION_CHALLENGE_TYPE
      || challenge.audience !== audience || !isHex64(challenge.id) || !isHex64(nonce)
      || !isTimestamp(issuedAt) || !isTimestamp(expiresAt) || issuedAt < startsAt || issuedAt > now
      || expiresAt <= now || expiresAt > endsAt || expiresAt - issuedAt > CHALLENGE_LIFETIME
      || !sessionKeyAllowed(applicantPubkey)) return undefined
    const canonical = createAdmissionChallenge({ applicantPubkey, audience, issuedAt, expiresAt, nonce })
    return canonical.id === challenge.id ? canonical : undefined
  }

  function checkedPresentation(input: unknown, challenge: AdmissionChallenge, now: number): AdmissionPresentation | undefined {
    const presentation = snapshot<AdmissionPresentation>(input, PRESENTATION_FIELDS)
    if (presentation.version !== 1 || presentation.type !== ADMISSION_PRESENTATION_TYPE
      || presentation.applicantPubkey !== challenge.applicantPubkey || presentation.audience !== audience
      || presentation.challengeId !== challenge.id || !isTimestamp(presentation.createdAt) || presentation.createdAt > now
      || !verifyAdmissionPresentation(presentation, challenge, { now }).valid) return undefined
    return presentation
  }

  function signMembership(
    challenge: AdmissionChallenge, presentation: AdmissionPresentation, memberPrivateKey: string,
  ): AnonymousAdmissionRequest {
    if (!isHex64(memberPrivateKey)) throw new Error('Invalid enrolment private key')
    const member = bytesToHex(schnorr.getPublicKey(hexToBytes(memberPrivateKey)))
    const signerIndex = circle.members.indexOf(member)
    if (signerIndex === -1) throw new Error('Enrolment key is outside the approved roster')
    const { keyImage, c0, responses } = lsagSign(messageFor(challenge), circle.members, signerIndex, memberPrivateKey, electionId, DOMAIN)
    return { challenge, presentation, proof: { keyImage, c0, responses } }
  }

  return Object.freeze<AnonymousAdmissionGateWithPresentation>({
    id,
    periodId,
    audience,
    startsAt,
    endsAt,
    createChallenge(sessionPubkey, now = nowSeconds()) {
      if (!active(now)) throw new Error('Anonymous admission period is closed')
      if (!sessionKeyAllowed(sessionPubkey)) throw new Error('Anonymous admission needs a separate valid session key')
      return createAdmissionChallenge({
        applicantPubkey: sessionPubkey,
        audience,
        issuedAt: now,
        expiresAt: Math.min(now + CHALLENGE_LIFETIME, endsAt),
      })
    },
    createRequest(input, sessionPrivateKey, memberPrivateKey, now = nowSeconds()) {
      const challenge = checkedChallenge(input, now)
      if (challenge === undefined) throw new Error('Anonymous admission challenge is invalid or expired')
      let presentation: AdmissionPresentation
      try {
        presentation = createAdmissionPresentation(challenge, sessionPrivateKey, { createdAt: now })
      } catch {
        throw new Error('Session key does not match the anonymous admission challenge')
      }
      return signMembership(challenge, presentation, memberPrivateKey)
    },
    createRequestFromPresentation(input, signedPresentation, memberPrivateKey, now = nowSeconds()) {
      const challenge = checkedChallenge(input, now)
      if (challenge === undefined) throw new Error('Anonymous admission challenge is invalid or expired')
      const presentation = checkedPresentation(signedPresentation, challenge, now)
      if (presentation === undefined) throw new Error('Invalid anonymous admission session proof')
      return signMembership(challenge, Object.freeze(presentation), memberPrivateKey)
    },
    async admit(input, commit, now = nowSeconds()) {
      const challenge = checkedChallenge(dataField(input, 'challenge'), now)
      if (challenge === undefined) return { admitted: false, reason: 'invalid-challenge' }
      if (checkedPresentation(dataField(input, 'presentation'), challenge, now) === undefined) {
        return { admitted: false, reason: 'invalid-session-proof' }
      }
      const proof = readProof(dataField(input, 'proof'), circle.size)
      if (proof === undefined || !lsagVerify({
        ...proof, ring: circle.members, message: messageFor(challenge), electionId, domain: DOMAIN,
      })) return { admitted: false, reason: 'invalid-membership-proof' }

      const grant = Object.freeze({
        gateId: id, periodId, sessionPubkey: challenge.applicantPubkey, keyImage: proof.keyImage,
        admittedAt: now, expiresAt: endsAt,
      })
      try {
        const result = await commit(challenge, grant)
        if (result === 'admitted') return { admitted: true, grant }
        if (result === 'challenge-unavailable' || result === 'already-admitted' || result === 'revoked') {
          return { admitted: false, reason: result }
        }
      } catch {
        // No grant can be returned without an acknowledged store commit.
      }
      return { admitted: false, reason: 'store-unavailable' }
    },
  })
}
