import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import {
  aggregateEventContributions, contributeEventAssertion, createTrustCircle, signEvent,
} from 'nostr-veil'
import { simulateWorkshop } from '../../examples/workshop/simulate.js'
import { verifyWorkshop, workshopProposal, workshopScope, type WorkshopPlan } from '../../examples/workshop/verify.js'

const now = 1_800_000_000

describe('the joint workshop', () => {
  it.each(['chapters', 'six-keys'] as const)('keeps missing and insufficient chapters separate under %s', rule => {
    const one = simulateWorkshop(rule, 'west-only', now)
    expect(verifyWorkshop(one.plan, one.evidence, now)).toEqual({
      decision: 'waiting', west: 'met', east: 'missing',
    })
    const split = simulateWorkshop(rule, 'short', now)
    expect(verifyWorkshop(split.plan, split.evidence, now)).toEqual({
      decision: 'below-threshold', west: 'met', east: 'below-threshold',
    })
    expect(verifyWorkshop(split.plan, { proposal: split.evidence.proposal }, now)).toEqual({
      decision: 'waiting', west: 'missing', east: 'missing',
    })
  })

  it('keeps a separate chapter decision free of a combined count, even with a common signer', () => {
    for (const sample of ['both', 'overlap'] as const) {
      const { plan, evidence } = simulateWorkshop('chapters', sample, now)
      expect(verifyWorkshop(plan, JSON.parse(JSON.stringify(evidence)), now + 299)).toEqual({
        decision: 'approved', west: 'met', east: 'met',
      })
    }
  })

  it('counts the same signing key once only when both groups agreed to a shared scope', () => {
    const six = simulateWorkshop('six-keys', 'both', now)
    const five = simulateWorkshop('six-keys', 'overlap', now)
    expect(verifyWorkshop(six.plan, six.evidence, now)).toEqual({
      decision: 'approved', west: 'met', east: 'met', distinctKeys: 6,
    })
    expect(verifyWorkshop(five.plan, five.evidence, now)).toEqual({
      decision: 'too-few-keys', west: 'met', east: 'met', distinctKeys: 5,
    })
  })

  it('rejects swapped publishers, a repeated result, an unsigned result and an unapproved roster', () => {
    const swapped = simulateWorkshop('six-keys', 'swapped', now)
    expect(verifyWorkshop(swapped.plan, swapped.evidence, now)).toEqual({
      decision: 'invalid', west: 'invalid', east: 'invalid',
    })
    const { plan, evidence } = simulateWorkshop('chapters', 'both', now)
    for (const east of [evidence.west, { ...evidence.east!, sig: '' }, null]) {
      expect(verifyWorkshop(plan, { ...evidence, east }, now)).toEqual({
        decision: 'invalid', west: 'met', east: 'invalid',
      })
    }
    expect(verifyWorkshop({ ...plan, east: plan.west }, evidence, now).decision).toBe('invalid')
  })

  it('pins the agenda, deadline, organiser, mode and round independently of the submitted events', () => {
    const { plan, evidence } = simulateWorkshop('chapters', 'both', now)
    for (const changes of [
      { agenda: 'Another booking' }, { opensAt: now + 1 }, { organiser: plan.west.publisher },
      { rule: 'six-keys' as const }, { nonce: '0'.repeat(64) },
    ]) expect(verifyWorkshop({ ...plan, ...changes }, evidence, now + 2).decision).toBe('invalid')
    for (const bad of [null, {}, { proposal: { ...evidence.proposal, sig: '' } }, { ...evidence, third: evidence.west }]) {
      expect(verifyWorkshop(plan, bad, now).decision).toBe('invalid')
    }
    expect(verifyWorkshop(plan, evidence, now - 1).decision).toBe('not-open')
    expect(verifyWorkshop(plan, evidence, now + 300).decision).toBe('expired')
    expect(verifyWorkshop(plan, evidence, NaN).decision).toBe('invalid')
  })

  it('refuses unrecognised rules in an independently supplied plan', () => {
    const { plan, evidence } = simulateWorkshop('chapters', 'both', now)
    const stronger = { ...plan, minimumPerChapter: 4 }
    const extra = { ...plan, east: { ...plan.east, veto: true } }
    for (const other of [stronger, extra]) expect(verifyWorkshop(other, evidence, now).decision).toBe('invalid')
  })
})

// Make real, correctly signed statements that differ in just one independent constraint.
function key() {
  const secret = schnorr.utils.randomSecretKey()
  return { priv: bytesToHex(secret), pub: bytesToHex(schnorr.getPublicKey(secret)) }
}
const organiser = key(), publisher = key(), members = Array.from({ length: 8 }, key)
const roster = members.map(k => k.pub)
const base: WorkshopPlan = {
  agenda: 'Workshop', nonce: 'a1'.repeat(32), opensAt: now, organiser: organiser.pub, rule: 'chapters',
  west: { circleId: createTrustCircle(roster).circleId, publisher: publisher.pub },
  east: { circleId: 'b2'.repeat(32), publisher: key().pub },
}

it.each(['chapters', 'six-keys'] as const)('checks an individual proof under %s before counting it', rule => {
  const plan = { ...base, rule }
  const proposal = signEvent(workshopProposal(plan), organiser.priv)
  const scope = workshopScope(plan)
  function report(options: {
    scope?: string, time?: number, rank?: number, alternate?: boolean, otherSubject?: boolean
  }) {
    const circle = createTrustCircle(options.alternate ? roster.slice(1) : roster, { scope: options.scope })
    const id = options.otherSubject ? '91'.repeat(32) : proposal.id
    const offers = members.slice(1, 4).map(k => contributeEventAssertion(circle, id, { rank: options.rank ?? 1 },
      k.priv, circle.members.indexOf(k.pub), { proofVersion: 'v2' }))
    const west = signEvent({
      ...aggregateEventContributions(circle, id, offers, { proofVersion: 'v2', aggregate: 'sum' }),
      created_at: options.time ?? now,
    }, publisher.priv)
    return verifyWorkshop(plan, { proposal, west }, now)
  }
  expect(report({ scope }).west).toBe('met')
  for (const changes of [
    { scope: 'different' }, { scope: scope ? undefined : 'shared' }, { time: now - 1 },
    { time: now + 1 }, { rank: 2 }, { alternate: true }, { otherSubject: true },
  ]) expect(report({ scope, ...changes }).west).toBe('invalid')
})
