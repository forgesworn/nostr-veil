import { describe, expect, it } from 'vitest'
import { exampleNow, signScopedCount } from '../../examples/use-cases/_shared.js'
import * as rolling from '../../examples/use-cases/rolling-rosters.js'
import * as sharded from '../../examples/use-cases/sharded-counts.js'
import { createTrustCircle, signEvent, verifyDeploymentPolicy, verifySignedEvent } from '../../src/index.js'
import type { SignedEvent } from '../../src/index.js'

function eventBytes(event: SignedEvent): number {
  return new TextEncoder().encode(JSON.stringify(event)).length
}

describe('sharded counts', () => {
  it('fits the signed assertions in the byte budget and deduplicates across one full ring', () => {
    const unsplit = signScopedCount(sharded.circle, sharded.subject, sharded.members.slice(0, 7), sharded.firstPublisher)

    expect(verifySignedEvent(sharded.round)).toBe(true)
    expect(eventBytes(unsplit)).toBeGreaterThan(sharded.maxEventBytes)
    expect(sharded.events.every(event => eventBytes(event) <= sharded.maxEventBytes)).toBe(true)
    expect(sharded.result.proof).toMatchObject({
      valid: true,
      subject: sharded.round.id,
      scope: sharded.scope,
      circleCount: 1,
      totalSignatures: 8,
      distinctSigners: 7,
    })
    expect(sharded.verifyShardedCount([...sharded.events].reverse(), exampleNow)?.distinctSigners).toBe(7)
  })

  it('requires a complete set of distinct approved publishers even if one shard meets the global threshold', () => {
    const completeTurnout = signScopedCount(sharded.circle, sharded.subject, sharded.members.slice(0, 5), sharded.firstPublisher)

    expect(verifyDeploymentPolicy([completeTurnout], sharded.policy, { now: exampleNow }).valid).toBe(true)
    expect(verifyDeploymentPolicy([completeTurnout, completeTurnout], sharded.policy, { now: exampleNow }).valid).toBe(true)
    expect(sharded.verifyShardedCount([completeTurnout], exampleNow)).toBeUndefined()
    expect(sharded.verifyShardedCount([completeTurnout, completeTurnout], exampleNow)).toBeUndefined()

    const wrongPublisher = signEvent(sharded.events[1], sharded.organiser.priv)
    expect(sharded.verifyShardedCount([sharded.events[0], wrongPublisher], exampleNow)).toBeUndefined()
  })

  it('requires every shard to meet its own minimum turnout', () => {
    const short = signScopedCount(sharded.circle, sharded.subject, [sharded.members[5]], sharded.secondPublisher)
    const assertions = [sharded.events[0], short]
    const verification = verifyDeploymentPolicy(assertions, sharded.policy, { now: exampleNow })

    expect(verification.profileVerification.federation?.distinctSigners).toBe(5)
    expect(verification.issues).toContainEqual(expect.objectContaining({ code: 'proof.threshold_not_met', path: 'event[1]' }))
    expect(sharded.verifyShardedCount(assertions, exampleNow)).toBeUndefined()
  })

  it('withholds a count when a correctly signed shard exceeds the byte budget', () => {
    const oversized = signEvent({ ...sharded.events[0], content: 'x'.repeat(sharded.maxEventBytes) }, sharded.firstPublisher.priv)
    const assertions = [oversized, sharded.events[1]]

    expect(verifyDeploymentPolicy(assertions, sharded.policy, { now: exampleNow }).valid).toBe(true)
    expect(sharded.verifyShardedCount(assertions, exampleNow)).toBeUndefined()
  })

  it('checks the expected scope and freshness even when the publishers agree', () => {
    const otherCircle = createTrustCircle(sharded.circle.members, { scope: 'sharded-counts.example.round-02' })
    const assertions = [
      signScopedCount(otherCircle, sharded.subject, sharded.members.slice(0, 4), sharded.firstPublisher),
      signScopedCount(otherCircle, sharded.subject, sharded.members.slice(3, 7), sharded.secondPublisher),
    ]

    expect(verifyDeploymentPolicy(assertions, sharded.policy, { now: exampleNow }).valid).toBe(true)
    expect(sharded.verifyShardedCount(assertions, exampleNow)).toBeUndefined()
    expect(sharded.verifyShardedCount(sharded.events, exampleNow + 301)).toBeUndefined()
  })
})

describe('rolling rosters', () => {
  it('counts a retained key once after a member joins the approved roster', () => {
    expect(verifySignedEvent(rolling.round)).toBe(true)
    expect(rolling.expanded.members).toHaveLength(rolling.initial.members.length + 1)
    expect(rolling.policy.requiredCircleIds).toEqual([rolling.initial.circleId, rolling.expanded.circleId])
    expect(rolling.result.proof).toMatchObject({
      valid: true,
      subject: rolling.round.id,
      scope: rolling.scope,
      circleCount: 2,
      totalSignatures: 6,
      distinctSigners: 5,
    })
    expect(rolling.verifyRollingRosterCount([...rolling.events].reverse(), exampleNow)?.distinctSigners).toBe(5)
  })

  it('requires both approved snapshots and the publisher appointed to each one', () => {
    const swapped = [
      signEvent(rolling.events[0], rolling.expandedPublisher.priv),
      signEvent(rolling.events[1], rolling.initialPublisher.priv),
    ]

    expect(verifyDeploymentPolicy(swapped, rolling.policy, { now: exampleNow }).valid).toBe(true)
    expect(rolling.verifyRollingRosterCount(swapped, exampleNow)).toBeUndefined()
    expect(rolling.verifyRollingRosterCount(rolling.events.slice(1), exampleNow)).toBeUndefined()

    const repeated = signEvent(rolling.events[0], rolling.expandedPublisher.priv)
    expect(verifyDeploymentPolicy([rolling.events[0], repeated], rolling.policy, { now: exampleNow }).issues)
      .toContainEqual(expect.objectContaining({ code: 'federation.circle_missing' }))
    expect(rolling.verifyRollingRosterCount([rolling.events[0], repeated], exampleNow)).toBeUndefined()
  })

  it('refuses an unapproved expansion and an agreed count about another round', () => {
    const replacement = createTrustCircle(rolling.members.slice(1).map(member => member.pub), { scope: rolling.scope })
    const wrongRoster = signScopedCount(replacement, rolling.subject, rolling.members.slice(4, 7), rolling.expandedPublisher)
    const otherSubject = 'aa'.repeat(32)
    const otherRound = [
      signScopedCount(rolling.initial, otherSubject, rolling.members.slice(0, 3), rolling.initialPublisher),
      signScopedCount(rolling.expanded, otherSubject, [rolling.members[2], rolling.members[5], rolling.members[8]], rolling.expandedPublisher),
    ]

    expect(rolling.verifyRollingRosterCount([rolling.events[0], wrongRoster], exampleNow)).toBeUndefined()
    expect(rolling.verifyRollingRosterCount(otherRound, exampleNow)).toBeUndefined()
    expect(rolling.verifyRollingRosterCount(rolling.events, exampleNow + 901)).toBeUndefined()
  })
})
