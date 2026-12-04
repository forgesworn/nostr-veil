import { describe, it, expect } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { createTrustCircle, MAX_SCOPE_LENGTH } from '../../src/proof/circle.js'
import { contributeAssertion, contributeEventAssertion } from '../../src/proof/contribute.js'
import { aggregateContributions, aggregateEventContributions } from '../../src/proof/aggregate.js'
import { verifyProof } from '../../src/proof/verify.js'
import { NIP85_KINDS } from '../../src/nip85/types.js'

/** The place among an event's signatures of the one that signed exactly these metrics */
function placeOfSigned(event: { tags: string[][] }, metrics: Record<string, number>): number {
  const wanted = JSON.stringify(Object.entries(metrics).sort())
  return event.tags.filter(tag => tag[0] === 'veil-sig').findIndex(tag => {
    const signed = (JSON.parse((JSON.parse(tag[1]) as { message: string }).message) as { metrics: Record<string, number> }).metrics
    return JSON.stringify(Object.entries(signed).sort()) === wanted
  })
}

describe('verifyProof', () => {
  const privKeys = [
    '0101010101010101010101010101010101010101010101010101010101010101',
    '0202020202020202020202020202020202020202020202020202020202020202',
    '0303030303030303030303030303030303030303030303030303030303030303',
  ]
  const pubKeys = privKeys.map(k => bytesToHex(schnorr.getPublicKey(hexToBytes(k))))
  const circle = createTrustCircle(pubKeys)
  const subject = 'dd'.repeat(32)

  function makeEvent() {
    const contributions = privKeys.map((pk, i) => {
      const memberIndex = circle.members.indexOf(pubKeys[i])
      return contributeAssertion(circle, subject, { rank: 85 }, pk, memberIndex)
    })
    return aggregateContributions(circle, subject, contributions)
  }

  function makeV2Event() {
    const eventId = 'e1'.repeat(32)
    const contributions = privKeys.map((pk, i) =>
      contributeEventAssertion(
        circle,
        eventId,
        { rank: 85 },
        pk,
        circle.members.indexOf(pubKeys[i]),
        { proofVersion: 'v2' },
      ),
    )
    return aggregateEventContributions(circle, eventId, contributions, { proofVersion: 'v2' })
  }

  it('returns valid for a correctly constructed event', () => {
    const event = makeEvent()
    const result = verifyProof(event)
    expect(result.valid).toBe(true)
    expect(result.circleSize).toBe(3)
    expect(result.threshold).toBe(3)
    expect(result.distinctSigners).toBe(3)
    expect(result.errors).toHaveLength(0)
  })

  it('returns invalid if veil-ring tag is missing', () => {
    const event = makeEvent()
    event.tags = event.tags.filter(t => t[0] !== 'veil-ring')
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors[0]).toMatch(/veil-ring/)
  })

  it('returns invalid if a signature is corrupted', () => {
    const event = makeEvent()
    const sigIdx = event.tags.findIndex(t => t[0] === 'veil-sig')
    const sig = JSON.parse(event.tags[sigIdx][1])
    sig.c0 = 'ff'.repeat(32)
    event.tags[sigIdx][1] = JSON.stringify(sig)
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
  })

  it('returns invalid for non-veil events (no proof tags)', () => {
    // A subject of the form kind 30382 needs, so the missing proof tags are what fail
    const event = { kind: 30382, tags: [['d', 'ab'.repeat(32)], ['rank', '50']], content: '' }
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors[0]).toMatch(/veil-ring/)
  })

  it('returns invalid when threshold exceeds ring size', () => {
    const event = makeEvent()
    const threshIdx = event.tags.findIndex(t => t[0] === 'veil-threshold')
    event.tags[threshIdx] = ['veil-threshold', '5', '8']
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors[0]).toMatch(/Invalid threshold/)
  })

  it('rejects signature transplant: valid sigs from subject A placed on event for subject B', () => {
    const eventA = makeEvent()
    const differentSubject = 'ee'.repeat(32)
    // Transplant all tags except d-tag onto a different subject
    const transplanted = {
      kind: eventA.kind,
      tags: eventA.tags.map(t => t[0] === 'd' ? ['d', differentSubject] : t[0] === 'p' ? ['p', differentSubject] : t),
      content: eventA.content,
    }
    const result = verifyProof(transplanted)
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => /electionId mismatch/.test(e))).toBe(true)
  })

  it('rejects signatures with missing electionId (bypass attempt)', () => {
    const event = makeEvent()
    const sigIdx = event.tags.findIndex(t => t[0] === 'veil-sig')
    const sig = JSON.parse(event.tags[sigIdx][1])
    delete sig.electionId
    event.tags[sigIdx][1] = JSON.stringify(sig)
    const result = verifyProof(event)
    // LSAG verification itself fails without electionId (it's part of the signed structure),
    // so the signature is rejected before we even reach the binding check
    expect(result.valid).toBe(false)
    expect(result.errors.length).toBeGreaterThan(0)
  })

  it('rejects events without a d tag', () => {
    const event = makeEvent()
    event.tags = event.tags.filter(t => t[0] !== 'd')
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors[0]).toMatch(/Missing d tag/)
  })

  it('rejects events without a veil-threshold tag', () => {
    const event = makeEvent()
    event.tags = event.tags.filter(t => t[0] !== 'veil-threshold')
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors[0]).toMatch(/Missing veil-threshold/)
  })

  it('rejects events with unsorted veil-ring', () => {
    const event = makeEvent()
    const ringIdx = event.tags.findIndex(t => t[0] === 'veil-ring')
    const members = event.tags[ringIdx].slice(1)
    event.tags[ringIdx] = ['veil-ring', ...members.reverse()]
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors[0]).toMatch(/not in sorted order/)
  })

  it('rejects metric tags that differ from the signed contribution messages', () => {
    const event = makeEvent()
    const rankIdx = event.tags.findIndex(t => t[0] === 'rank')
    event.tags[rankIdx] = ['rank', '100']
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => /metric "rank"/i.test(e))).toBe(true)
  })

  it('rejects a veil-threshold circle size that differs from the ring size', () => {
    const event = makeEvent()
    const threshIdx = event.tags.findIndex(t => t[0] === 'veil-threshold')
    event.tags[threshIdx] = ['veil-threshold', '3', '999999']
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.circleSize).toBe(3)
    expect(result.errors.some(e => /circle size/i.test(e))).toBe(true)
  })

  it('rejects a veil-threshold signer count that differs from valid signatures', () => {
    const event = makeEvent()
    const threshIdx = event.tags.findIndex(t => t[0] === 'veil-threshold')
    event.tags[threshIdx] = ['veil-threshold', '1', '3']
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.distinctSigners).toBe(3)
    expect(result.errors.some(e => /signer count/i.test(e))).toBe(true)
  })

  it('verifies custom aggregation when the same aggregate function is supplied', () => {
    const contributions = privKeys.map((pk, i) => {
      const memberIndex = circle.members.indexOf(pubKeys[i])
      return contributeAssertion(circle, subject, { rank: i === 0 ? 100 : 0 }, pk, memberIndex)
    })
    const max = (values: number[]) => Math.max(...values)
    const event = aggregateContributions(circle, subject, contributions, max)
    expect(verifyProof(event).valid).toBe(false)
    expect(verifyProof(event, max).valid).toBe(true)
  })

  it('verifies a named aggregate from the veil-agg tag without the function supplied', () => {
    const ranks = [70, 75, 95] // median 75, mean 80 -- distinct, so the tag must be honoured
    const contributions = privKeys.map((pk, i) => {
      const memberIndex = circle.members.indexOf(pubKeys[i])
      return contributeAssertion(circle, subject, { rank: ranks[i] }, pk, memberIndex)
    })
    const event = aggregateContributions(circle, subject, contributions, { aggregate: 'mean' })
    expect(event.tags.find(t => t[0] === 'rank')?.[1]).toBe('80')
    expect(verifyProof(event).valid).toBe(true)
  })

  it('reports a clear error for a custom aggregate when no function is supplied', () => {
    const contributions = privKeys.map((pk, i) => {
      const memberIndex = circle.members.indexOf(pubKeys[i])
      return contributeAssertion(circle, subject, { rank: 85 }, pk, memberIndex)
    })
    const max = (values: number[]) => Math.max(...values)
    const event = aggregateContributions(circle, subject, contributions, max)
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => /custom/i.test(e))).toBe(true)
  })

  it('verifies an event with no veil-agg tag as median (backward compatible)', () => {
    const event = makeEvent()
    event.tags = event.tags.filter(t => t[0] !== 'veil-agg')
    expect(verifyProof(event).valid).toBe(true)
  })

  it('rejects an event whose veil-agg tag names an unknown function', () => {
    const event = makeEvent()
    const idx = event.tags.findIndex(t => t[0] === 'veil-agg')
    event.tags[idx] = ['veil-agg', 'frobnicate']
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => /veil-agg/i.test(e))).toBe(true)
  })

  function makeScopedEvent(scope: string) {
    const scoped = createTrustCircle(pubKeys, { scope })
    const contributions = privKeys.map((pk, i) =>
      contributeAssertion(scoped, subject, { rank: 85 }, pk, scoped.members.indexOf(pubKeys[i])),
    )
    return aggregateContributions(scoped, subject, contributions)
  }

  it('verifies an aggregated event from a scoped circle', () => {
    const event = makeScopedEvent('fed-1')
    expect(event.tags).toContainEqual(['veil-scope', 'fed-1'])
    expect(verifyProof(event).valid).toBe(true)
  })

  it('verifies an event with no veil-scope tag as circle-scoped (backward compatible)', () => {
    const event = makeEvent()
    expect(event.tags.find(t => t[0] === 'veil-scope')).toBeUndefined()
    expect(verifyProof(event).valid).toBe(true)
  })

  it('rejects an event whose veil-scope tag has been altered', () => {
    const event = makeScopedEvent('fed-1')
    const idx = event.tags.findIndex(t => t[0] === 'veil-scope')
    event.tags[idx] = ['veil-scope', 'fed-2']
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => /electionId mismatch/.test(e))).toBe(true)
  })

  it('rejects a veil-scope tag added to an otherwise circle-scoped event', () => {
    const event = makeEvent()
    event.tags.push(['veil-scope', 'fed-1'])
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => /electionId mismatch/.test(e))).toBe(true)
  })

  it('rejects an event with multiple veil-scope tags', () => {
    const event = makeEvent()
    event.tags.push(['veil-scope', 'fed-1'], ['veil-scope', 'fed-2'])
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => /Multiple veil-scope/.test(e))).toBe(true)
  })

  it('rejects an event whose veil-scope tag exceeds the maximum length', () => {
    const event = makeEvent()
    event.tags.push(['veil-scope', 'x'.repeat(MAX_SCOPE_LENGTH + 1)])
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => /veil-scope exceeds/.test(e))).toBe(true)
  })

  it('rejects an event whose veil-scope tag is not a valid slug', () => {
    const event = makeEvent()
    event.tags.push(['veil-scope', 'has spaces'])
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => /slug/.test(e))).toBe(true)
  })

  it('verifies v2 proofs and rejects v1 proofs when v2 is required', () => {
    expect(verifyProof(makeV2Event(), { requireProofVersion: 'v2' }).valid).toBe(true)

    const v1Result = verifyProof(makeEvent(), { requireProofVersion: 'v2' })
    expect(v1Result.valid).toBe(false)
    expect(v1Result.errors.some(e => /proof version/i.test(e))).toBe(true)
  })

  it('rejects a v2 proof if the event kind is changed', () => {
    const event = makeV2Event()
    event.kind = NIP85_KINDS.USER
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => /kind mismatch/i.test(e))).toBe(true)
  })

  it('rejects a v2 proof if the bound subject tag is changed', () => {
    const event = makeV2Event()
    const eIdx = event.tags.findIndex(t => t[0] === 'e')
    event.tags[eIdx] = ['e', 'f1'.repeat(32)]
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => /subject tag/i.test(e))).toBe(true)
  })

  it('rejects a v2 proof if the bound subject tag is missing', () => {
    const event = makeV2Event()
    event.tags = event.tags.filter(t => t[0] !== 'e')
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => /subject tag/i.test(e))).toBe(true)
  })

  it('rejects events whose kind does not match expectedKind', () => {
    const event = makeEvent()
    const wrong = verifyProof(event, { expectedKind: NIP85_KINDS.EVENT })
    const right = verifyProof(event, { expectedKind: NIP85_KINDS.USER })

    expect(wrong.valid).toBe(false)
    expect(wrong.errors[0]).toMatch(/kind/i)
    expect(right.valid, right.errors.join('; ')).toBe(true)
  })

  it('rejects a valid proof relabelled as a non-NIP-85 kind, with no option needed', () => {
    const event = makeEvent()
    for (const kind of [31000, 1, 1985, 10040, 30381, 30386]) {
      const result = verifyProof({ ...event, kind })
      expect(result.valid).toBe(false)
      expect(result.errors).toEqual([`Event kind ${kind} is not a NIP-85 assertion kind (30382-30385)`])
    }
  })

  it('rejects a kind that is not an integer rather than throwing', () => {
    const event = makeEvent()
    for (const kind of ['30382', 30382.5, Number.NaN, undefined, null]) {
      const result = verifyProof({ ...event, kind } as never)
      expect(result.valid).toBe(false)
      expect(result.errors[0]).toMatch(/is not a NIP-85 assertion kind/)
    }
  })

  it('reports an expectedKind mismatch ahead of the NIP-85 kind check', () => {
    const result = verifyProof({ ...makeEvent(), kind: 31000 }, { expectedKind: NIP85_KINDS.USER })
    expect(result.errors).toEqual(['Event kind 31000 does not match expected kind 30382'])
  })

  it('refuses an expectedKind that is itself not a NIP-85 assertion kind', () => {
    const result = verifyProof({ ...makeEvent(), kind: 31000 }, { expectedKind: 31000 })
    expect(result.valid).toBe(false)
    expect(result.errors).toEqual(['Event kind 31000 is not a NIP-85 assertion kind (30382-30385)'])
  })

  it('does not let a v1 proof be re-published under a different kind when expectedKind is set', () => {
    const event = makeEvent()
    const replayed = { ...event, kind: NIP85_KINDS.EVENT }

    // v1 signatures are not bound to the kind: bare verification still passes
    expect(verifyProof(replayed).valid).toBe(true)
    // binding the expected kind rejects the cross-kind replay
    const bound = verifyProof(replayed, { expectedKind: NIP85_KINDS.USER })
    expect(bound.valid).toBe(false)
    expect(bound.errors[0]).toMatch(/kind/i)
  })

  it('rejects an oversized veil-sig payload before processing the signature', () => {
    const event = makeEvent()
    const sigIdx = event.tags.findIndex(t => t[0] === 'veil-sig')
    event.tags[sigIdx][1] = 'x'.repeat(200_000)
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.errors.some(e => /signature payload/i.test(e))).toBe(true)
  })
})

describe('verifyProof subject in ring', () => {
  const privKeys = ['01', '02', '03'].map(b => b.repeat(32))
  const pubKeys = privKeys.map(k => bytesToHex(schnorr.getPublicKey(hexToBytes(k))))
  const circle = createTrustCircle(pubKeys)
  // The subject is a passive ring member: it never signs, because contributeAssertion refuses that.
  const memberSubject = pubKeys[0]
  const outsideSubject = 'dd'.repeat(32)

  function eventAbout(subject: string, signerIndexes: number[]) {
    const contributions = signerIndexes.map(i =>
      contributeAssertion(circle, subject, { rank: 85 }, privKeys[i], circle.members.indexOf(pubKeys[i])),
    )
    return aggregateContributions(circle, subject, contributions)
  }

  it('reports subjectInRing and one fewer independent signer when the subject is a member', () => {
    const result = verifyProof(eventAbout(memberSubject, [1, 2]))
    expect(result.valid).toBe(true)
    expect(result.distinctSigners).toBe(2)
    expect(result.subjectInRing).toBe(true)
    expect(result.independentSigners).toBe(1)
  })

  it('fails closed on a subject in the ring when rejectSubjectInRing is set', () => {
    const result = verifyProof(eventAbout(memberSubject, [1, 2]), { rejectSubjectInRing: true })
    expect(result.valid).toBe(false)
    expect(result.errors).toContain('Subject is a veil-ring member')
    expect(result.subjectInRing).toBe(true)
    expect(result.distinctSigners).toBe(2)
  })

  it('leaves a subject outside the ring valid under rejectSubjectInRing', () => {
    const result = verifyProof(eventAbout(outsideSubject, [0, 1]), { rejectSubjectInRing: true })
    expect(result.valid).toBe(true)
    expect(result.subjectInRing).toBe(false)
  })

  it('does not apply rejectSubjectInRing through the bare function form', () => {
    const result = verifyProof(eventAbout(memberSubject, [1, 2]), (values: number[]) => values[0])
    expect(result.subjectInRing).toBe(true)
  })

  it('reports every signer as independent when the subject is not a member', () => {
    const result = verifyProof(eventAbout(outsideSubject, [0, 1, 2]))
    expect(result.valid).toBe(true)
    expect(result.subjectInRing).toBe(false)
    expect(result.independentSigners).toBe(result.distinctSigners)
    expect(result.independentSigners).toBe(3)
  })

  it('reports no independent signers at threshold 1 with the subject in the ring, and stays valid', () => {
    const result = verifyProof(eventAbout(memberSubject, [1]))
    expect(result.valid).toBe(true)
    expect(result.distinctSigners).toBe(1)
    expect(result.subjectInRing).toBe(true)
    expect(result.independentSigners).toBe(0)
  })

  it('reports subjectInRing false and no independent signers when the ring was never validated', () => {
    const event = eventAbout(memberSubject, [1, 2])
    event.tags = event.tags.filter(t => t[0] !== 'veil-ring')
    const missing = verifyProof(event)
    expect(missing.valid).toBe(false)
    expect(missing.subjectInRing).toBe(false)
    expect(missing.independentSigners).toBe(0)

    const unsorted = eventAbout(memberSubject, [1, 2])
    const ringIdx = unsorted.tags.findIndex(t => t[0] === 'veil-ring')
    unsorted.tags[ringIdx] = ['veil-ring', ...unsorted.tags[ringIdx].slice(1).reverse()]
    const result = verifyProof(unsorted)
    expect(result.valid).toBe(false)
    expect(result.subjectInRing).toBe(false)
    expect(result.independentSigners).toBe(0)
  })

  it('reports subjectInRing on a failure that comes after ring parsing', () => {
    const event = eventAbout(memberSubject, [1, 2])
    event.tags = event.tags.filter(t => t[0] !== 'veil-threshold')
    const result = verifyProof(event)
    expect(result.valid).toBe(false)
    expect(result.subjectInRing).toBe(true)
    expect(result.independentSigners).toBe(0)

    const noSigs = eventAbout(memberSubject, [1, 2])
    noSigs.tags = noSigs.tags.filter(t => t[0] !== 'veil-sig')
    const noSigsResult = verifyProof(noSigs)
    expect(noSigsResult.valid).toBe(false)
    expect(noSigsResult.subjectInRing).toBe(true)
    expect(noSigsResult.independentSigners).toBe(0)
  })

  it('reports subjectInRing false for a kind 30383 event, whose subject is an event id', () => {
    const eventId = 'e1'.repeat(32)
    const contributions = privKeys.map((pk, i) =>
      contributeEventAssertion(circle, eventId, { rank: 85 }, pk, circle.members.indexOf(pubKeys[i]), { proofVersion: 'v2' }),
    )
    const event = aggregateEventContributions(circle, eventId, contributions, { proofVersion: 'v2' })
    const result = verifyProof(event, { rejectSubjectInRing: true })
    expect(result.valid).toBe(true)
    expect(result.subjectInRing).toBe(false)
    expect(result.independentSigners).toBe(result.distinctSigners)
  })
})

describe('verifyProof aggregate and contribution policy', () => {
  const privKeys = ['01', '02', '03'].map(b => b.repeat(32))
  const pubKeys = privKeys.map(k => bytesToHex(schnorr.getPublicKey(hexToBytes(k))))
  const circle = createTrustCircle(pubKeys)
  const subject = 'dd'.repeat(32)

  describe('requireAggregate', () => {
    function eventWith(ranks: number[], aggregate: 'median' | 'mean' | 'sum' | 'min' | 'max') {
      const contributions = privKeys.map((pk, i) =>
        contributeAssertion(circle, subject, { rank: ranks[i] }, pk, circle.members.indexOf(pubKeys[i])),
      )
      return aggregateContributions(circle, subject, contributions, { aggregate })
    }

    it('accepts an event published with the required aggregate', () => {
      expect(verifyProof(eventWith([20, 20, 95], 'median'), { requireAggregate: 'median' }).valid).toBe(true)
      expect(verifyProof(eventWith([1, 1, 0], 'sum'), { requireAggregate: 'sum' }).valid).toBe(true)
    })

    it('rejects a valid proof republished under another aggregate', () => {
      // One high score among three. Under max the proof is still sound, and reads as 95.
      const swapped = eventWith([20, 20, 95], 'max')
      expect(swapped.tags.find(t => t[0] === 'rank')?.[1]).toBe('95')
      expect(verifyProof(swapped).valid).toBe(true)

      const result = verifyProof(swapped, { requireAggregate: 'median' })
      expect(result.valid).toBe(false)
      expect(result.errors).toContain('veil-agg is "max" but "median" is required')
      expect(result.distinctSigners).toBe(3)
    })

    it('reads an absent veil-agg tag as median', () => {
      const legacy = eventWith([70, 75, 95], 'median')
      legacy.tags = legacy.tags.filter(t => t[0] !== 'veil-agg')
      expect(verifyProof(legacy, { requireAggregate: 'median' }).valid).toBe(true)
      expect(verifyProof(legacy, { requireAggregate: 'sum' }).errors)
        .toContain('veil-agg is "median" but "sum" is required')
    })

    it('recomputes with the required built-in even when the caller supplies a function', () => {
      // A max-aggregated event with its veil-agg tag stripped reads as median.
      // The caller's own aggregateFn must not then be used to recompute it.
      const max = (values: number[]) => Math.max(...values)
      const contributions = privKeys.map((pk, i) =>
        contributeAssertion(circle, subject, { rank: [20, 20, 95][i] }, pk, circle.members.indexOf(pubKeys[i])),
      )
      const tagless = aggregateContributions(circle, subject, contributions, max)
      tagless.tags = tagless.tags.filter(t => t[0] !== 'veil-agg')
      expect(tagless.tags.find(t => t[0] === 'rank')?.[1]).toBe('95')

      // Without a requirement the legacy reading stands: no tag, caller's function
      expect(verifyProof(tagless, { aggregateFn: max }).valid).toBe(true)

      const result = verifyProof(tagless, { aggregateFn: max, requireAggregate: 'median' })
      expect(result.valid).toBe(false)
      expect(result.errors).toContain('Published metric "rank" (95) does not match signed contributions (20)')
    })

    it('requires custom to be named as well as the function to be supplied', () => {
      const max = (values: number[]) => Math.max(...values)
      const contributions = privKeys.map((pk, i) =>
        contributeAssertion(circle, subject, { rank: 85 }, pk, circle.members.indexOf(pubKeys[i])),
      )
      const custom = aggregateContributions(circle, subject, contributions, max)
      expect(verifyProof(custom, { aggregateFn: max, requireAggregate: 'custom' }).valid).toBe(true)
      expect(verifyProof(custom, { aggregateFn: max, requireAggregate: 'median' }).valid).toBe(false)
    })

    it('fails closed on an unknown required aggregate', () => {
      const result = verifyProof(eventWith([1, 1, 0], 'sum'), { requireAggregate: 'mode' as 'sum' })
      expect(result.valid).toBe(false)
      expect(result.errors[0]).toBe('requireAggregate must be one of median, mean, sum, min, max or custom')
    })
  })

  describe('contributionBounds', () => {
    const motion = 'e1'.repeat(32)
    const ballotBounds = { rank: { min: 0, max: 1, integer: true } }

    function tally(ballots: number[]) {
      const contributions = privKeys.map((pk, i) =>
        contributeEventAssertion(circle, motion, { rank: ballots[i] }, pk, circle.members.indexOf(pubKeys[i])),
      )
      return aggregateEventContributions(circle, motion, contributions, { aggregate: 'sum' })
    }

    it('accepts a tally whose ballots are all inside the bounds', () => {
      const result = verifyProof(tally([1, 1, 0]), { contributionBounds: ballotBounds, requireAggregate: 'sum' })
      expect(result.valid).toBe(true)
      expect(result.distinctSigners).toBe(3)
    })

    it('rejects a tally where one member signed a ballot worth more than one', () => {
      const stuffed = tally([1, 0, 3])
      expect(stuffed.tags.find(t => t[0] === 'rank')?.[1]).toBe('4')
      expect(verifyProof(stuffed).valid).toBe(true) // the proof is sound; the ballot is not

      const result = verifyProof(stuffed, { contributionBounds: ballotBounds })
      expect(result.valid).toBe(false)
      expect(result.errors).toContain(`Signature at index ${placeOfSigned(stuffed, { rank: 3 })} metric "rank" value 3 is above the contribution maximum 1`)
      expect(result.distinctSigners).toBe(2)
    })

    it('rejects a ballot below the minimum, and a fractional ballot when integers are required', () => {
      const below = tally([1, -2, 0])
      const fractional = tally([1, 0.5, 0])
      expect(verifyProof(below, { contributionBounds: ballotBounds }).errors)
        .toContain(`Signature at index ${placeOfSigned(below, { rank: -2 })} metric "rank" value -2 is below the contribution minimum 0`)
      expect(verifyProof(fractional, { contributionBounds: ballotBounds }).errors)
        .toContain(`Signature at index ${placeOfSigned(fractional, { rank: 0.5 })} metric "rank" value 0.5 is not an integer, as the contribution bounds require`)
    })

    it('leaves a metric with no bound alone', () => {
      expect(verifyProof(tally([1, 0, 3]), { contributionBounds: { comment_cnt: { max: 1 } } }).valid).toBe(true)
    })

    describe('required', () => {
      const requiredBallot = { rank: { min: 0, max: 1, integer: true, required: true } }

      /** The third member signs for the motion without casting a ballot. */
      function tallyWithAbstention() {
        const metrics = [{ rank: 1 }, { rank: 1 }, { comment_cnt: 1 }]
        const contributions = privKeys.map((pk, i) =>
          contributeEventAssertion(circle, motion, metrics[i], pk, circle.members.indexOf(pubKeys[i])),
        )
        return { contributions, event: aggregateEventContributions(circle, motion, contributions, { aggregate: 'sum' }) }
      }

      it('counts a signer who left the metric out unless the bound requires it', () => {
        const { event } = tallyWithAbstention()
        const loose = verifyProof(event, { contributionBounds: ballotBounds, requireAggregate: 'sum' })
        expect(loose.valid).toBe(true)
        expect(loose.distinctSigners).toBe(3) // three signers, two ballots

        const strict = verifyProof(event, { contributionBounds: requiredBallot, requireAggregate: 'sum' })
        expect(strict.valid).toBe(false)
        expect(strict.errors).toContain(`Signature at index ${placeOfSigned(event, { comment_cnt: 1 })} metric "rank" is missing, as the contribution bounds require`)
        expect(strict.distinctSigners).toBe(2)
      })

      it('accepts a tally in which every signer cast a ballot', () => {
        expect(verifyProof(tally([1, 1, 0]), { contributionBounds: requiredBallot, requireAggregate: 'sum' }).valid)
          .toBe(true)
      })

      it('makes aggregation throw on the contribution that left the metric out', () => {
        const { contributions } = tallyWithAbstention()
        expect(() => aggregateEventContributions(circle, motion, contributions, {
          aggregate: 'sum',
          contributionBounds: requiredBallot,
        })).toThrow('Contribution index 2 metric "rank" is missing, as the contribution bounds require')
      })
    })

    it('fails closed on malformed bounds', () => {
      for (const bad of [
        { rank: { min: 2, max: 1 } },
        { rank: { min: Number.NaN } },
        { rank: { integer: 'yes' } },
        { rank: { required: 'yes' } },
        { rank: 'none' },
        'rank',
      ]) {
        const result = verifyProof(tally([1, 1, 0]), { contributionBounds: bad as never })
        expect(result.valid, JSON.stringify(bad)).toBe(false)
        expect(result.errors[0], JSON.stringify(bad)).toMatch(/^contributionBounds/)
      }
    })
  })
})
