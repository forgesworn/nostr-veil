import { createRevocation, TYPES } from 'nostr-attestations'
import { describe, expect, it, vi } from 'vitest'
import {
  assertion, challenge, credential, holder, identifier, issuer, publisher, request, signEndorsement, verifierOptions,
} from '../../examples/use-cases/anonymous-credential-attestation-cosigning.js'
import { exampleNow } from '../../examples/use-cases/_shared.js'
import { buildCredentialPresentationRequest, signEvent, verifyCredentialPresentation } from '../../src/index.js'
import type { SignedEvent } from '../../src/index.js'

function presentationFor(event: SignedEvent) {
  const issued = { ...challenge, credentialId: event.id }
  const presentation = buildCredentialPresentationRequest(issued, exampleNow)
  return {
    request: {
      credential: event,
      endorsement: signEndorsement(event.id),
      authorization: signEvent(presentation.authorization, holder.priv),
      body: presentation.body,
    },
    options: { ...verifierOptions(), challenge: issued, status: { checkedAt: exampleNow, event } },
  }
}

describe('credential co-signing and presentation', () => {
  it('accepts the exact endorsed credential once, even with concurrent presentations', async () => {
    const options = verifierOptions()
    const results = await Promise.all([
      verifyCredentialPresentation(request, options),
      verifyCredentialPresentation(request, options),
    ])

    expect(results).toEqual([
      { valid: true, credentialId: credential.id, credentialSchema: options.credentialSchema, holderPubkey: holder.pub },
      { valid: false, reason: 'challenge-used' },
    ])
  })

  it('gives the challenge transaction the earliest deadline and refuses an unavailable store', async () => {
    const consumeChallenge = vi.fn(async () => { throw new Error('store unavailable') })

    await expect(verifyCredentialPresentation(request, { ...verifierOptions(), consumeChallenge }))
      .resolves.toEqual({ valid: false, reason: 'challenge-store-unavailable' })
    expect(consumeChallenge).toHaveBeenCalledExactlyOnceWith(challenge, exampleNow + 30)
  })

  it('bounds the challenge transaction by a shorter endorsement expiration', async () => {
    const endorsement = signEvent({ ...assertion, tags: [...assertion.tags, ['expiration', String(exampleNow + 5)]] }, publisher.priv)
    const consumeChallenge = vi.fn(() => true)

    await expect(verifyCredentialPresentation({ ...request, endorsement }, { ...verifierOptions(), consumeChallenge }))
      .resolves.toMatchObject({ valid: true })
    expect(consumeChallenge).toHaveBeenCalledExactlyOnceWith(challenge, exampleNow + 5)
  })

  it('rejects expired, unknown and wrong-audience challenges', async () => {
    const options = verifierOptions()

    for (const changes of [{ now: challenge.expiresAt }, { challenge: undefined }, { audience: 'https://elsewhere.example/present' }]) {
      await expect(verifyCredentialPresentation(request, { ...options, ...changes }))
        .resolves.toEqual({ valid: false, reason: 'challenge-invalid' })
    }
  })

  it('rejects issuer and class mismatches and an expired credential', async () => {
    const expired = signEvent({ ...credential, tags: credential.tags.map(([name, ...rest]) =>
      name === 'expiration' ? [name, String(exampleNow)] : [name, ...rest],
    ) }, issuer.priv)
    const expiredPresentation = presentationFor(expired)
    const options = verifierOptions()

    await expect(verifyCredentialPresentation(request, { ...options, issuerPubkey: publisher.pub }))
      .resolves.toEqual({ valid: false, reason: 'credential-invalid' })
    await expect(verifyCredentialPresentation(request, { ...options, credentialSchema: 'https://credentials.example/schemas/other' }))
      .resolves.toEqual({ valid: false, reason: 'credential-invalid' })
    await expect(verifyCredentialPresentation(expiredPresentation.request, expiredPresentation.options))
      .resolves.toEqual({ valid: false, reason: 'credential-invalid' })
  })

  it('rejects a signed credential with ambiguous holder tags', async () => {
    const ambiguous = signEvent({ ...credential, tags: [...credential.tags, ['p', publisher.pub]] }, issuer.priv)
    const presentation = presentationFor(ambiguous)

    await expect(verifyCredentialPresentation(presentation.request, presentation.options))
      .resolves.toEqual({ valid: false, reason: 'credential-invalid' })
  })

  it('binds the holder, URL, POST method and exact challenge body before touching replay state', async () => {
    const authorization = request.authorization
    const otherEndpoint = buildCredentialPresentationRequest({ ...challenge, audience: 'https://elsewhere.example/present' }, exampleNow)
    const otherNonce = buildCredentialPresentationRequest({ ...challenge, nonce: 'd2'.repeat(32) }, exampleNow)
    const get = signEvent({ ...authorization, tags: authorization.tags.map(tag => tag[0] === 'method' ? ['method', 'GET'] : tag) }, holder.priv)
    const options = { ...verifierOptions(), consumeChallenge: vi.fn(() => true) }

    for (const wrongRequest of [
      { ...request, authorization: signEvent(authorization, publisher.priv) },
      { ...request, authorization: signEvent(otherEndpoint.authorization, holder.priv) },
      { ...request, authorization: signEvent(otherNonce.authorization, holder.priv) },
      { ...request, authorization: get },
      { ...request, body: request.body + '\n' },
    ]) {
      await expect(verifyCredentialPresentation(wrongRequest, options))
        .resolves.toEqual({ valid: false, reason: 'holder-proof-invalid' })
    }
    expect(options.consumeChallenge).not.toHaveBeenCalled()
  })

  it('requires a fresh authentic current record for the exact issuer and address', async () => {
    const options = verifierOptions()
    const fromAnotherIssuer = signEvent(credential, publisher.priv)
    const withAnotherAddress = signEvent({ ...credential, tags: credential.tags.map(tag => tag[0] === 'd' ? ['d', 'credential:other'] : tag) }, issuer.priv)

    for (const status of [undefined, { checkedAt: exampleNow - 30, event: credential },
      { checkedAt: exampleNow, event: fromAnotherIssuer }, { checkedAt: exampleNow, event: withAnotherAddress }]) {
      await expect(verifyCredentialPresentation(request, { ...options, status }))
        .resolves.toEqual({ valid: false, reason: 'credential-status-unavailable' })
    }
  })

  it('denies a published revocation or replacement even with the original credential and endorsement', async () => {
    const options = verifierOptions()
    const revocation = signEvent({
      ...createRevocation({ type: TYPES.CREDENTIAL, identifier, subject: holder.pub }),
      created_at: exampleNow,
    }, issuer.priv)
    const replacement = signEvent({ ...credential, content: 'replacement', created_at: exampleNow }, issuer.priv)

    await expect(verifyCredentialPresentation(request, { ...options, status: { checkedAt: exampleNow, event: revocation } }))
      .resolves.toEqual({ valid: false, reason: 'credential-revoked' })
    await expect(verifyCredentialPresentation(request, { ...options, status: { checkedAt: exampleNow, event: replacement } }))
      .resolves.toEqual({ valid: false, reason: 'credential-replaced' })
  })

  it('requires a fresh affirmative endorsement for the exact event from the accepted circle and publisher', async () => {
    const options = verifierOptions()
    const endorsements = [
      signEndorsement('e1'.repeat(32)),
      signEndorsement(credential.id, [100, 100]),
      signEndorsement(credential.id, [100, 100, 99]),
      signEvent(assertion, holder.priv),
      signEvent({ ...assertion, created_at: exampleNow - 301 }, publisher.priv),
    ]

    for (const endorsement of endorsements) {
      await expect(verifyCredentialPresentation({ ...request, endorsement }, options))
        .resolves.toEqual({ valid: false, reason: 'endorsement-invalid' })
    }
    await expect(verifyCredentialPresentation(request, { ...options, acceptedCircleIds: ['c0'.repeat(32)] }))
      .resolves.toEqual({ valid: false, reason: 'endorsement-invalid' })
    await expect(verifyCredentialPresentation(request, { ...options, acceptedPublishers: [] }))
      .resolves.toEqual({ valid: false, reason: 'endorsement-invalid' })
  })
})
