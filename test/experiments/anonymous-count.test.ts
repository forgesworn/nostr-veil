import { it, expect, describe } from 'vitest'
import { checkAnonymousCount, packProofs, closingHash } from '../../examples/research/scale/anonymous.js'
import example from '../../examples/research/scale/anonymous.json'

describe('anonymous participation from a fixed roster', () => {
  it('counts nine different members of a 2,048-place group without receiving their keys', () => {
    expect(example.opening.roster.size).toBe(2048)
    expect(example.packets).toHaveLength(2)
    expect(checkAnonymousCount(example.opening, example.packets, 9)).toBe(9)
    const proofs = example.packets.flatMap(p => JSON.parse(p))
    expect(packProofs(proofs.reverse())).toEqual(example.packets)
    for (const row of proofs) expect(Object.keys(row).sort()).toEqual(['points', 'signals'])
  })

  it('withholds a missing, altered, repeated, non-canonical or unaffordable count even under a new close', () => {
    const { opening, packets } = example
    const first = JSON.parse(packets[0])
    const last = JSON.parse(packets[1])
    const altered = structuredClone(last)
    altered[0].points[0] = '42'
    const pin = (p: string[]) => ({ ...opening, close: closingHash(opening, p) })
    expect(checkAnonymousCount(opening, packets.slice(0, 1), 9)).toBeUndefined()
    for (const wrong of [[packets[0], JSON.stringify(altered)], [packets[0], JSON.stringify([first[7]])],
      [packets[0], ' ' + packets[1]], ['a'.repeat(8193)], [], [...packets].reverse(), [packets[0], '[]']]) {
      expect(checkAnonymousCount(pin(wrong), wrong, 40)).toBeUndefined()
    }
    for (const budget of [8, NaN, Infinity, 9.1]) expect(checkAnonymousCount(opening, packets, budget)).toBeUndefined()
    for (const change of [{ question: 'A different decision?' }, { round: '0'.repeat(64) },
      { roster: { ...opening.roster, revision: 18 } }]) {
      const edited = { ...opening, ...change }
      expect(checkAnonymousCount({ ...edited, close: closingHash(edited, packets) }, packets, 9)).toBeUndefined()
    }
  })
})
