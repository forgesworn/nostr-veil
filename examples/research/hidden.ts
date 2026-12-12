/// <reference path="./hidden-bbs.d.ts" />
/** Synthetic BBS credential experiment. This produces no Nostr event or LSAG proof. */
import { deriveProof, generateKeyPair, sign, verifyProof } from '@digitalbazaar/bbs-signatures'
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js'

const ciphersuite = 'BLS12-381-SHA-256'
const header = utf8ToBytes('nostr-veil:research:membership:v1')
const disclosedMessageIndexes = [0, 1]
// Three compressed G1 points, four scalars and one response for the hidden message.
const proofLength = 3 * 48 + (4 + 1) * 32

interface Membership {
  group: string
  expiresAt: number
}

interface Challenge {
  readonly audience: string
  readonly nonce: string
  readonly issuedAt: number
  readonly expiresAt: number
}

function publicMessages({ group, expiresAt }: Membership) {
  if (!group || !Number.isSafeInteger(expiresAt) || expiresAt <= 0) throw new Error('Invalid membership terms')
  return [utf8ToBytes(group), utf8ToBytes(String(expiresAt))]
}

function presentationHeader({ audience, nonce, issuedAt, expiresAt }: Challenge) {
  return utf8ToBytes(JSON.stringify(['nostr-veil:research:eligibility:v1', audience, nonce, issuedAt, expiresAt]))
}

/** Only the issuer and holder see message 2. The holder needs no issuer secret. */
function createHolder(publicKey: Uint8Array, signature: Uint8Array, messages: Uint8Array[]) {
  return {
    memberId: messages[2].slice(),
    messageCount: messages.length,
    present: (challenge: Challenge) => deriveProof({
      ciphersuite, publicKey, signature, header, messages, disclosedMessageIndexes,
      presentationHeader: presentationHeader(challenge),
    }),
  }
}

export async function createExampleIssuer() {
  const { publicKey, secretKey } = await generateKeyPair({ ciphersuite })
  return {
    publicKey: publicKey.slice(),
    async issue(terms: Membership) {
      const messages = [...publicMessages(terms), randomBytes(32)]
      const signature = await sign({ ciphersuite, publicKey, secretKey, header, messages })
      return createHolder(publicKey, signature, messages)
    },
  }
}

/** One request owned by the verifier. The only input from the presenter is the proof. */
export function requestProof(
  policy: Membership & { audience: string, publicKey: Uint8Array },
  clock: () => number,
) {
  const publicKey = policy.publicKey.slice()
  const disclosedMessages = publicMessages(policy)
  const { audience, expiresAt } = policy
  const issuedAt = clock()
  if (!audience || !Number.isSafeInteger(issuedAt) || issuedAt < 0 || !Number.isSafeInteger(issuedAt + 60)) {
    throw new Error('Invalid challenge context')
  }
  const challenge = Object.freeze({ audience, nonce: bytesToHex(randomBytes(32)), issuedAt, expiresAt: issuedAt + 60 })
  let used = false
  function pending() {
    const now = clock()
    return !used && Number.isSafeInteger(now) && issuedAt <= now && now < challenge.expiresAt && now < expiresAt
  }
  return {
    challenge,
    async verify(proof: Uint8Array) {
      if (!pending() || !(proof instanceof Uint8Array) || proof.length !== proofLength) return false
      const verified = await verifyProof({
        ciphersuite, publicKey, proof: proof.slice(), header, disclosedMessages, disclosedMessageIndexes,
        presentationHeader: presentationHeader(challenge),
      }).catch(() => false) // The library rejects malformed encodings by throwing.
      // Check once more after the await and consume without yielding in this worker.
      if (!verified || !pending()) return false
      used = true
      return true
    },
  }
}

export interface HiddenReport {
  proofBytes: number
  disclosedMessages: number
  hiddenMessages: number
  accepted: boolean
  peerAccepted: boolean
  replayRejected: boolean
  wrongAudienceRejected: boolean
  wrongIssuerRejected: boolean
  wrongChallengeRejected: boolean
  expiredRejected: boolean
  tamperRejected: boolean
  freshProofAccepted: boolean
  proofsDiffer: boolean
}

/** An in-memory rehearsal with a synthetic clock. Only these measurements leave the worker. */
export async function runHidden(): Promise<HiddenReport> {
  let now = 1_800_000_000
  const terms = { group: 'example-club', expiresAt: now + 30 }
  const issuer = await createExampleIssuer()
  const holder = await issuer.issue(terms)
  const peer = await issuer.issue(terms)
  const otherIssuer = await createExampleIssuer()
  const outsider = await otherIssuer.issue(terms)
  const policy = { ...terms, audience: 'reading-room', publicKey: issuer.publicKey }
  const request = () => requestProof(policy, () => now)

  const first = request()
  const proof = await holder.present(first.challenge)
  const secondProof = await holder.present(first.challenge)
  const wrongAudience = await holder.present({ ...first.challenge, audience: 'another-room' })
  const wrongAudienceRejected = !await first.verify(wrongAudience)
  const wrongIssuerRejected = !await first.verify(await outsider.present(first.challenge))
  const changed = proof.slice()
  changed[changed.length - 1] ^= 1
  const tamperRejected = !await first.verify(changed)
  const accepted = await first.verify(proof)
  const replayRejected = !await first.verify(proof)

  const next = request()
  const wrongChallengeRejected = !await next.verify(proof)
  const freshProofAccepted = await next.verify(await holder.present(next.challenge))
  const separate = request()
  const peerAccepted = await separate.verify(await peer.present(separate.challenge))
  const last = request()
  const lateProof = await holder.present(last.challenge)
  now = terms.expiresAt // The challenge is still fresh. The credential has expired.
  const expiredRejected = !await last.verify(lateProof)

  return {
    proofBytes: proof.byteLength,
    disclosedMessages: disclosedMessageIndexes.length,
    hiddenMessages: holder.messageCount - disclosedMessageIndexes.length,
    accepted, peerAccepted, replayRejected, wrongAudienceRejected, wrongIssuerRejected, wrongChallengeRejected,
    expiredRejected, tamperRejected, freshProofAccepted,
    proofsDiffer: proof.some((value, i) => value !== secondProof[i]),
  }
}
