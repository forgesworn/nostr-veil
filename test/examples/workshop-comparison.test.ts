import { expect, it } from 'vitest'
import { makeComparison } from '../../examples/workshop/simulate.js'
import { reviewCase, schedule, type TrialCase } from '../../examples/workshop/compare.js'
import { verifyWorkshop, workshopSeconds } from '../../examples/workshop/verify.js'

const start = 1_768_478_400

it('checks matching signed reports and Veil proofs for the same three fictional proposals', () => {
  for (const [sample, east] of [['both', 'met'], ['short', 'below-threshold'], ['west-only', 'missing']] as const) {
    const packet = makeComparison(sample, start)
    const copy: TrialCase = JSON.parse(JSON.stringify(packet))
    for (const method of ['reports', 'proofs'] as const) {
      expect(reviewCase(copy, method)).toEqual({ west: 'met', east })
    }
    expect(JSON.stringify(copy)).not.toMatch(/"(priv|privateKey|secret|answer|decision|sample)":/)
    expect(verifyWorkshop(copy.plan, copy.proofs, start + workshopSeconds).decision).toBe('expired')
  }
})

it('checks each method independently and refuses a changed report, wrong chapter or different proposal', () => {
  const packet = makeComparison('both', start)
  for (const east of [packet.reports.west, { ...packet.reports.east!, sig: '' }, makeComparison('both', start).reports.east]) {
    const changed = { ...packet, reports: { ...packet.reports, east } }
    expect(reviewCase(changed, 'reports').east).toBe('invalid')
    expect(reviewCase(changed, 'proofs').east).toBe('met')
  }
  const changed = { ...packet, proofs: { ...packet.proofs, east: packet.proofs.west } }
  expect(reviewCase(changed, 'reports').east).toBe('met')
  expect(reviewCase(changed, 'proofs').east).toBe('invalid')
  const different = { ...packet, plan: { ...packet.plan, agenda: 'Book the hall twice' } }
  expect(reviewCase(different, 'reports').west).toBe('invalid')
  expect(reviewCase(different, 'proofs').west).toBe('invalid')
})

it('shows each case once per method and reverses which method comes first', () => {
  for (const reader of ['A', 'B'] as const) {
    const order = schedule(reader)
    expect(order.map(item => item.index)).toEqual([0, 1, 2, 0, 1, 2])
    expect(order.slice(0, 3).every(item => item.method === (reader === 'A' ? 'reports' : 'proofs'))).toBe(true)
    expect(order.slice(3).every(item => item.method === (reader === 'A' ? 'proofs' : 'reports'))).toBe(true)
  }
})
