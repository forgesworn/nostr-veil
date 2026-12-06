import { verifyProof } from 'nostr-veil/proof'
import type { EventTemplate } from 'nostr-veil/nip85'

self.onmessage = ({ data }: MessageEvent<{ event: EventTemplate; circleId: string; maxSignatureWork: number }>) => {
  const proof = verifyProof(data.event, {
    acceptedCircleIds: [data.circleId],
    expectedKind: 30382,
    requireAggregate: 'median',
    requireProofVersion: 'v2',
    limits: { maxSignatureWork: data.maxSignatureWork },
  })
  self.postMessage(proof)
}
