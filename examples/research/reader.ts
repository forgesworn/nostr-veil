// A rating algorithm with one service key. The four snapshots are
// alternative views of the same note, never published to a relay.
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import {
  buildEventAssertion, buildProviderDeclaration, NIP85_KINDS,
  parseAssertion, parseProviderDeclaration, validateAssertionStrict, validateProviderDeclarationStrict,
} from 'nostr-veil/nip85'
import {
  aggregateEventContributions, contributeEventAssertion, createTrustCircle, verifyProof,
} from 'nostr-veil/proof'
import { signEvent, verifySignedEvent, type SignedEvent } from 'nostr-veil'

function key() {
  const bytes = schnorr.utils.randomSecretKey()
  return { secret: bytesToHex(bytes), pubkey: bytesToHex(schnorr.getPublicKey(bytes)) }
}

export function runReader() {
  const reader = key()
  const service = key()
  const kind = NIP85_KINDS.EVENT
  const subject = signEvent({ kind: 1, tags: [], content: 'A field guide to the night sky' }, key().secret)
  const declaration = signEvent(buildProviderDeclaration([{
    kind, metric: 'rank', servicePubkey: service.pubkey, relayHint: 'wss://relay.example.invalid',
  }]), reader.secret)
  if (declaration.pubkey !== reader.pubkey || !verifySignedEvent(declaration)
    || !validateProviderDeclarationStrict(declaration).valid || !verifySignedEvent(subject)) {
    throw new Error('Could not establish the subject and reader preferences')
  }
  const providers = parseProviderDeclaration(declaration)
  const members = Array.from({ length: 6 }, key)
  const circle = createTrustCircle(members.map(k => k.pubkey))
  const bounds = { rank: { required: true, min: 0, max: 100, integer: true } }
  const ratings = [65, 78, 91].map((rank, i) => {
    const member = members[i]
    return contributeEventAssertion(circle, subject.id, { rank }, member.secret,
      circle.members.indexOf(member.pubkey), { proofVersion: 'v2' })
  })
  const template = aggregateEventContributions(circle, subject.id, ratings, {
    proofVersion: 'v2', aggregate: 'median', contributionBounds: bounds,
  })

  function inspect(event: SignedEvent) {
    if (!verifySignedEvent(event) || !validateAssertionStrict(event).valid) {
      throw new Error('Expected a signed, syntactically valid NIP-85 assertion')
    }
    const parsed = parseAssertion(event)
    const selected = parsed.kind === kind && parsed.subject === subject.id
      && providers.some(entry => entry.kind === parsed.kind && entry.metric === 'rank'
        && entry.servicePubkey === event.pubkey)
    const proof = verifyProof(event, {
      expectedKind: kind, acceptedCircleIds: [circle.circleId], requireProofVersion: 'v2',
      requireAggregate: 'median', contributionBounds: bounds,
    })
    const proofValid = proof.valid && proof.distinctSigners >= 3
    return { event, rank: Number(parsed.metrics.rank), selected, proofValid, verified: selected && proofValid }
  }

  const original = inspect(signEvent(template, service.secret))
  const plain = inspect(signEvent(buildEventAssertion(subject.id, { rank: original.rank }), service.secret))
  const changed = inspect(signEvent({
    ...template, tags: template.tags.map(tag => tag[0] === 'rank' ? ['rank', '92'] : tag),
  }, service.secret))
  const other = inspect(signEvent(template, key().secret))
  return { subject, declaration, original, plain, changed, other }
}
