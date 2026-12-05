import { createAttestation, TYPES } from 'nostr-attestations'
import {
  NIP85_KINDS,
  aggregateEventContributions,
  buildCredentialPresentationRequest,
  contributeEventAssertion,
  createTrustCircle,
  signEvent,
  verifyCredentialPresentation,
} from 'nostr-veil'
import type { CredentialPresentationChallenge, VerifyCredentialPresentationOptions } from 'nostr-veil'
import { exampleKeys, exampleNow, memberIndex, proofVersion, verifyUseCaseAssertion } from './_shared.js'

const slug = 'anonymous-credential-attestation-cosigning'
export const [issuer, holder, publisher] = exampleKeys(['c1', 'c2', 'c3'])
export const credentialSchema = 'https://credentials.example/schemas/membership-v1'
export const identifier = 'membership-01'
export const credential = signEvent({
  ...createAttestation({
    type: TYPES.CREDENTIAL,
    identifier,
    subject: holder.pub,
    schema: credentialSchema,
    expiration: exampleNow + 600,
    summary: 'Synthetic membership credential',
  }),
  created_at: exampleNow - 60,
}, issuer.priv)

export const attestors = exampleKeys(['c4', 'c5', 'c6', 'c7', 'c8', 'c9'])
export const circle = createTrustCircle(attestors.map(key => key.pub))
export function signEndorsement(subject: string, ranks: number[] = [100, 100, 100]) {
  const contributions = ranks.map((rank, index) => {
    const attestor = attestors[index]
    return contributeEventAssertion(circle, subject, { rank }, attestor.priv, memberIndex(circle, attestor.pub), { proofVersion })
  })
  return signEvent({
    ...aggregateEventContributions(circle, subject, contributions, { proofVersion }),
    created_at: exampleNow,
  }, publisher.priv)
}

export const assertion = signEndorsement(credential.id)
export const challenge: CredentialPresentationChallenge = {
  credentialId: credential.id,
  audience: 'https://verifier.example/credential-presentations',
  nonce: 'd1'.repeat(32), // Fixed for the fixture. Generate 32 random bytes for each real challenge.
  issuedAt: exampleNow - 5,
  expiresAt: exampleNow + 60,
}
const presentation = buildCredentialPresentationRequest(challenge, exampleNow)
export const request = {
  credential,
  endorsement: assertion,
  body: presentation.body,
  authorization: signEvent(presentation.authorization, holder.priv),
}

export function verifierOptions(): VerifyCredentialPresentationOptions {
  const issued = new Map([[challenge.nonce, { ...challenge }]])
  return {
    issuerPubkey: issuer.pub,
    credentialSchema,
    audience: challenge.audience,
    acceptedCircleIds: [circle.circleId],
    acceptedPublishers: [publisher.pub],
    challenge,
    // The fixture issuer's current record. Production verifiers read their authoritative status source.
    status: { checkedAt: exampleNow, event: credential },
    now: exampleNow,
    consumeChallenge: (claimed, acceptBefore) => {
      const stored = issued.get(claimed.nonce)
      return stored !== undefined && exampleNow < acceptBefore && stored.credentialId === claimed.credentialId
        && stored.audience === claimed.audience && stored.issuedAt === claimed.issuedAt && stored.expiresAt === claimed.expiresAt
        && issued.delete(claimed.nonce)
    },
  }
}

const decision = await verifyCredentialPresentation(request, verifierOptions())
if (!decision.valid || decision.holderPubkey !== holder.pub) throw new Error(`${slug}: credential presentation rejected`)

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: credential.id,
  subjectTag: 'e',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: exampleNow - 300,
})
