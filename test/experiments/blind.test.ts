import { BlindRSA } from '@cloudflare/blindrsa-ts'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { runBlind, type BlindReport } from '../../examples/research/blind.js'

describe('Blind enrolment followed by a NIP-85 event rating', () => {
  let report: BlindReport
  let signatures: number

  beforeAll(async () => {
    const sign = vi.spyOn(BlindRSA.prototype, 'blindSign')
    try {
      report = await runBlind()
      signatures = sign.mock.calls.length
    } finally {
      sign.mockRestore()
    }
  }, 30_000)

  it('signs once per ticket across concurrent retries and refuses a different request', () => {
    expect(report.issued).toBe(3)
    expect(signatures).toBe(3)
    expect(report.retryMatched).toBe(true)
    expect(report.rejected.unknownTicket).toBe(true)
    expect(report.rejected.secondRequest).toBe(true)
  })

  it('keeps the roster key out of issuance and the ticket out of redemption', () => {
    expect(report.issuerFields).toEqual(['ticket', 'blinded'])
    expect(report.registrarFields).toEqual(['scope', 'expiresAt', 'pubkey', 'nonce', 'signature', 'possession'])
    expect(JSON.stringify(report)).not.toMatch(/[a-f0-9]{32}/i)
  })

  it('requires a current credential for this cohort and possession of the key', () => {
    expect(report.rejected.wrongScope).toBe(true)
    expect(report.rejected.expired).toBe(true)
    expect(report.rejected.wrongKey).toBe(true)
    expect(report.rejected.tamperedToken).toBe(true)
  })

  it('admits exactly one copy per credential when redemptions race', () => {
    expect(report.rejected.replay).toBe(true)
    expect(report.enrolled).toBe(3)
    expect(report.circleSize).toBe(3)
  })

  it('verifies the fresh members and a signed median rank with no enrolment tags', () => {
    expect(report.proofValid).toBe(true)
    expect(report.distinctSigners).toBe(3)
    expect(report.nip85).toEqual({
      kind: 30383, subjectType: 'event', metric: 'rank', value: 72,
      strict: true, signed: true, standardReader: true,
      tags: ['d', 'e', 'rank', 'veil-ring', 'veil-threshold', 'veil-agg', 'veil-version', 'veil-sig'],
    })
  })

  it('cannot build a rating if the registrar cannot verify any credential', async () => {
    const verify = vi.spyOn(BlindRSA.prototype, 'verify').mockResolvedValue(false)
    try {
      await expect(runBlind()).rejects.toThrow('Enrolment failed')
    } finally {
      verify.mockRestore()
    }
  })
})
