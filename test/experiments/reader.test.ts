import { describe, expect, it } from 'vitest'
import {
  parseAssertion, parseProviderDeclaration, validateAssertionStrict, validateProviderDeclarationStrict,
} from '../../src/nip85/index.js'
import { verifySignedEvent } from '../../src/signing.js'
import { runReader } from '../../examples/research/reader.js'

describe('the same rating in NIP-85 and Veil', () => {
  it('detects a different contributor even when the new rating is otherwise valid and has the same median', () => {
    expect(runReader().inclusion).toEqual({ rank: 78, alternateRank: 78, proofValid: true, substitutionRefused: true })
  })

  it('uses the reader’s signed provider choice and a real event as subject', () => {
    const { declaration, subject, original, plain } = runReader()
    expect(validateProviderDeclarationStrict(declaration).valid).toBe(true)
    expect(declaration.kind).toBe(10040)
    expect(declaration.pubkey).not.toEqual(original.event.pubkey)
    expect(parseProviderDeclaration(declaration)).toEqual([{
      kind: 30383, metric: 'rank', servicePubkey: original.event.pubkey, relayHint: 'wss://relay.example.invalid',
    }])
    for (const event of [subject, declaration, original.event, plain.event]) expect(verifySignedEvent(event)).toBe(true)
    for (const view of [original, plain]) {
      expect(validateAssertionStrict(view.event).valid).toBe(true)
      expect(parseAssertion(view.event)).toEqual({ kind: 30383, subject: subject.id, metrics: { rank: '78' } })
      expect(view.selected).toBe(true)
    }
    expect(original.verified).toBe(true)
    expect(plain.event.tags.map(t => t[0])).toEqual(['d', 'e', 'rank'])
    expect(plain.verified).toBe(false)
  })

  it('separates provider selection, signed event integrity and the proof of the median', () => {
    const { original, changed, other } = runReader()
    for (const view of [changed, other]) {
      expect(verifySignedEvent(view.event)).toBe(true)
      expect(validateAssertionStrict(view.event).valid).toBe(true)
      expect(view.verified).toBe(false)
    }
    expect(changed.event.pubkey).toEqual(original.event.pubkey)
    expect(changed).toMatchObject({ rank: 92, selected: true, proofValid: false })
    expect(other.event.pubkey).not.toEqual(original.event.pubkey)
    expect(other).toMatchObject({ rank: 78, selected: false, proofValid: true })
    expect(runReader().original.event.pubkey).not.toEqual(original.event.pubkey)
  })
})
