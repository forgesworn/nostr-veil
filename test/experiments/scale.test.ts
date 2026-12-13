import { describe, expect, it } from 'vitest'
import { checkCount, runScale } from '../../examples/research/scale.js'
import { createRound } from '../../examples/research/scale/generate.js'

describe('bounded round participation', () => {
  it('checks all 2,048 participants, withholds partial totals and checks a compact proof comparison', () => {
    const report = runScale()
    expect(report).toMatchObject({ accepted: 2048, chunks: 64, missingRejected: true,
      duplicateRejected: true, alteredRejected: true, budgetRejected: true, priorRoundRejected: true })
    expect(report.privateSample).toMatchObject({ accepted: 9, eligible: 2048, missingRejected: true })
    expect(report.largestBytes).toBeLessThan(8192)
    expect(report.totalBytes).toBeLessThan(430000)
    expect(report.checkMs).toBeGreaterThan(0)
  })

  it('accepts abstentions under an agreed final digest, checks the signatures even with a matching digest', () => {
    const round = createRound(33, 29)
    const { policy, packets } = round
    expect(checkCount(policy, packets)).toBe(29)
    const altered = packets.slice()
    const rows = JSON.parse(altered[0])
    rows[0][1] = rows[1][1]
    altered[0] = JSON.stringify(rows)
    expect(checkCount({ ...policy, close: round.close(altered) }, altered)).toBeUndefined()
    expect(checkCount({ ...policy, close: round.close(packets), round: 'c'.repeat(64) }, packets)).toBeUndefined()
    expect(checkCount({ ...policy, roster: 'f'.repeat(64) }, packets)).toBeUndefined()
    expect(checkCount(policy, [...packets].reverse())).toBeUndefined()
    expect(checkCount(policy, [packets[0]])).toBeUndefined()
    expect(checkCount(policy, [packets[0], ...packets])).toBeUndefined()
    for (const budget of [32, 0, NaN, -1, Infinity, '33', undefined]) {
      expect(checkCount({ ...policy, maxChecks: budget as number }, packets)).toBeUndefined()
    }
    for (const malformed of ['[', 'null', '[]', 'x'.repeat(8193)]) {
      const bad = [malformed, packets[1]]
      expect(checkCount({ ...policy, close: round.close(bad) }, bad)).toBeUndefined()
    }
  })
})
