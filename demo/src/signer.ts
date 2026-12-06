import { computeEventId, verifySignedEvent, type SignedEvent } from '../../src/signing.js'

type EventToSign = Pick<SignedEvent, 'created_at' | 'kind' | 'tags' | 'content'>

interface Nip07Signer {
  getPublicKey(): Promise<string>
  signEvent(event: EventToSign): Promise<SignedEvent>
  heartwood?: {
    switch(target: string): Promise<{ npub?: string }>
    derivePersona?(name: string, index?: number): Promise<{ npub?: string }>
  }
}

declare global {
  interface Window {
    nostr?: Nip07Signer
  }
}

export async function signWithBark(signer: Nip07Signer, template: EventToSign): Promise<SignedEvent> {
  const { id, pubkey, created_at, kind, tags, content, sig } = await signer.signEvent(structuredClone(template))
  const signed = { id, pubkey, created_at, kind, tags, content, sig }
  if (id !== computeEventId({ ...template, pubkey }) || !verifySignedEvent(signed)) {
    throw new Error('Bark returned an invalid signature or changed the event.')
  }
  return signed
}
