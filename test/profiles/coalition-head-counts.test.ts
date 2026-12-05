import { describe, expect, it } from 'vitest'
import { exampleKeys, exampleNow } from '../../examples/use-cases/_shared.js'
import { events, policy, result, rollCall, signCount, verifyCoalitionHeadCount } from '../../examples/use-cases/coalition-head-counts.js'
import {
  createTrustCircle,
  getUseCaseProfile,
  signEvent,
  validateUseCaseProfileDefinition,
  verifyDeploymentPolicy,
  verifySignedEvent,
} from '../../src/index.js'

const members = exampleKeys(['81', '82', '83', '84', '85', '86', '87', '88', '89', '8a', '8b'])
const [westPublisher, eastPublisher] = exampleKeys(['8c', '8d'])
const scope = 'coalition.example.roll-call-01'

describe('coalition head-counts', () => {
  it('defines a scoped count of distinct signers with a threshold per circle', () => {
    const profile = getUseCaseProfile('coalition-head-counts')

    expect(profile).toMatchObject({
      kind: 30383,
      subjectTag: 'e',
      subjectFormats: ['event'],
      proofVersion: 'v2',
      aggregate: 'sum',
      minDistinctSigners: 5,
      federation: { minCircles: 2, requireScope: true, minSignersPerCircle: 3 },
    })
    expect(profile?.metrics.map(({ name, direction, contribution }) => ({ name, direction, contribution })))
      .toStrictEqual([{ name: 'rank', direction: 'count', contribution: { min: 1, max: 1, integer: true, required: true } }])
    expect(validateUseCaseProfileDefinition(profile!).valid).toBe(true)
  })

  it('counts the shared participant once across the two authenticated rosters', () => {
    expect(verifySignedEvent(rollCall)).toBe(true)
    expect(policy.expectedSubject).toBe(rollCall.id)
    expect(events.map(event => event.tags.find(tag => tag[0] === 'rank')?.[1])).toEqual(['4', '4'])
    expect(new Set(events.map(event => event.pubkey)).size).toBe(2)
    expect(result.proof).toMatchObject({
      valid: true,
      subject: rollCall.id,
      scope,
      circleCount: 2,
      totalSignatures: 8,
      distinctSigners: 7,
    })
  })

  it('requires all named circles and one assertion from each', () => {
    const partial = verifyDeploymentPolicy(events.slice(0, 1), policy, { now: exampleNow })

    expect(partial.issues?.map(issue => issue.code)).toContain('federation.circle_missing')
    expect(verifyCoalitionHeadCount(events.slice(0, 1), exampleNow)).toBeUndefined()
    expect(verifyCoalitionHeadCount([...events, events[0]], exampleNow)).toBeUndefined()
  })

  it('requires the publisher appointed to each circle', () => {
    const fromWest = signEvent(events[1], westPublisher.priv)
    const assertions = [events[0], fromWest]

    expect(verifyDeploymentPolicy(assertions, policy, { now: exampleNow }).valid).toBe(true)
    expect(verifyCoalitionHeadCount(assertions, exampleNow)).toBeUndefined()
  })

  it('requires the minimum in each circle even when the federation meets its total', () => {
    const east = createTrustCircle(members.slice(4).map(member => member.pub), { scope })
    const short = signCount(east, [members[7], members[8]], eastPublisher)
    const assertions = [events[0], short]
    const verification = verifyDeploymentPolicy(assertions, policy, { now: exampleNow })

    expect(verification.profileVerification.federation?.distinctSigners).toBe(6)
    expect(verification.issues).toContainEqual(expect.objectContaining({ code: 'proof.threshold_not_met', path: 'event[1]' }))
    expect(verifyCoalitionHeadCount(assertions, exampleNow)).toBeUndefined()
  })

  it('requires the appointed scope even when both organisations agree on another', () => {
    const otherScope = 'coalition.example.other-roll-call'
    const west = createTrustCircle(members.slice(0, 7).map(member => member.pub), { scope: otherScope })
    const east = createTrustCircle(members.slice(4).map(member => member.pub), { scope: otherScope })
    const assertions = [
      signCount(west, [members[0], members[1], members[2], members[4]], westPublisher),
      signCount(east, [members[4], members[7], members[8], members[9]], eastPublisher),
    ]

    expect(verifyDeploymentPolicy(assertions, policy, { now: exampleNow }).valid).toBe(true)
    expect(verifyCoalitionHeadCount(assertions, exampleNow)).toBeUndefined()
  })

  it('withholds a count after the verification window', () => {
    expect(verifyCoalitionHeadCount(events, exampleNow + 301)).toBeUndefined()
  })
})
