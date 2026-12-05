import { describe, expect, it, vi } from 'vitest'
import { assertion, ballots, circle, members, motion, organiser, vote } from '../../examples/use-cases/anonymous-group-decisions.js'
import { memberIndex } from '../../examples/use-cases/_shared.js'
import {
  aggregateEventContributions, buildAdvisoryMotion, contributeEventAssertion, createAdvisoryVote, createTrustCircle, signEvent,
} from '../../src/index.js'
import type { RecordAdvisoryBallot, RecordedAdvisoryBallot } from '../../src/index.js'

const receivedAt = vote.closesAt - 1

function anotherMotion(quorum = vote.quorum) {
  return signEvent(buildAdvisoryMotion({
    roundId: 'committee-example-02',
    question: vote.question,
    circleId: circle.circleId,
    quorum,
    opensAt: vote.opensAt,
    closesAt: vote.closesAt,
  }), organiser.priv)
}

function ballotFor(motionId: string, index: number, rank: number) {
  const member = members[index]
  return contributeEventAssertion(circle, motionId, { rank }, member.priv, memberIndex(circle, member.pub), { proofVersion: 'v2' })
}

describe('advisory voting', () => {
  it('accepts the signed advisory tally and keeps non-voters separate from noes', () => {
    const expected = { valid: true, ayes: 2, noes: 1, turnout: 3, notVoting: 3, outcome: 'aye-majority' }

    expect(vote.motionId).toBe(motion.id)
    expect(vote.verifyTally(assertion, vote.closesAt)).toEqual(expected)
    expect(vote.verifyTally(assertion, vote.closesAt + 86400)).toEqual(expected)
  })

  it('requires the expected organiser, unique motion fields and its fixed unscoped electorate', () => {
    const duplicateQuorum = signEvent({ ...motion, tags: [...motion.tags, ['quorum', '1']] }, organiser.priv)
    const otherCircle = createTrustCircle(members.slice(1).map(member => member.pub))
    const scopedCircle = createTrustCircle(circle.members, { scope: 'advisory.example' })

    expect(() => createAdvisoryVote(motion, circle, members[0].pub)).toThrow('expected organiser')
    expect(() => createAdvisoryVote(duplicateQuorum, circle, organiser.pub)).toThrow('Invalid advisory motion')
    expect(() => createAdvisoryVote(motion, otherCircle, organiser.pub)).toThrow('does not match the electorate')
    expect(() => createAdvisoryVote(motion, scopedCircle, organiser.pub)).toThrow('unscoped circle')
    expect(() => createAdvisoryVote(anotherMotion(circle.size + 1), circle, organiser.pub)).toThrow('does not match the electorate')
  })

  it('refuses submissions before opening, at closing and after closing', async () => {
    const recordBallot = vi.fn(() => true)
    for (const now of [vote.opensAt - 1, vote.closesAt, vote.closesAt + 1]) {
      await expect(vote.acceptBallot(ballots[0].contribution, recordBallot, now)).resolves.toEqual({
        accepted: false, reason: 'vote-not-open',
      })
    }
    expect(recordBallot).not.toHaveBeenCalled()

    await expect(vote.acceptBallot(ballots[0].contribution, recordBallot, vote.opensAt)).resolves.toMatchObject({ accepted: true })
    expect(recordBallot).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ receivedAt: vote.opensAt }), vote.closesAt)
  })

  it('checks motion, ballot value, electorate and signature version before reserving a key image', async () => {
    const recordBallot = vi.fn(() => true)
    const scoped = createTrustCircle(circle.members, { scope: 'advisory.example' })
    const member = members[0]
    const scopedBallot = contributeEventAssertion(scoped, motion.id, { rank: 1 }, member.priv, memberIndex(scoped, member.pub), { proofVersion: 'v2' })
    const olderBallot = contributeEventAssertion(circle, motion.id, { rank: 1 }, member.priv, memberIndex(circle, member.pub), { proofVersion: 'v1' })

    for (const ballot of [ballotFor(anotherMotion().id, 0, 1), ballotFor(motion.id, 0, 2), scopedBallot, olderBallot]) {
      await expect(vote.acceptBallot(ballot, recordBallot, receivedAt)).resolves.toEqual({ accepted: false, reason: 'invalid-ballot' })
    }
    expect(recordBallot).not.toHaveBeenCalled()
  })

  it('records exactly one of two concurrent votes with the same key image', async () => {
    const recorded = new Map<string, RecordedAdvisoryBallot>()
    const recordBallot: RecordAdvisoryBallot = async (ballot, deadline) => {
      await Promise.resolve()
      const key = `${ballot.motionId}:${ballot.contribution.keyImage}`
      if (receivedAt >= deadline || recorded.has(key)) return false
      recorded.set(key, ballot)
      return true
    }
    const aye = ballotFor(motion.id, 0, 1)
    const noe = ballotFor(motion.id, 0, 0)

    expect(aye.keyImage).toBe(noe.keyImage)
    const results = await Promise.all([vote.acceptBallot(aye, recordBallot, receivedAt), vote.acceptBallot(noe, recordBallot, receivedAt)])
    expect(results).toEqual([{ accepted: true, keyImage: aye.keyImage }, { accepted: false, reason: 'ballot-not-recorded' }])
    expect(recorded.size).toBe(1)
  })

  it('requires acknowledgement from the ballot store before accepting a ballot', async () => {
    await expect(vote.acceptBallot(ballots[0].contribution, () => false, receivedAt))
      .resolves.toEqual({ accepted: false, reason: 'ballot-not-recorded' })
    await expect(vote.acceptBallot(ballots[0].contribution, async () => { throw new Error('store offline') }, receivedAt))
      .resolves.toEqual({ accepted: false, reason: 'ballot-store-unavailable' })
  })

  it('builds a tally only after closing, with quorum and unique receipts from the voting window', () => {
    expect(() => vote.buildTally(ballots, receivedAt)).toThrow('still open')
    expect(() => vote.buildTally(ballots.slice(0, 2), vote.closesAt)).toThrow('quorum')
    expect(() => vote.buildTally([ballots[0], ballots[0], ballots[2]], vote.closesAt)).toThrow('Duplicate key image')
    expect(() => vote.buildTally([{ ...ballots[0], receivedAt: vote.closesAt }, ...ballots.slice(1)], vote.closesAt))
      .toThrow('within its voting window')
    expect(() => vote.buildTally([{ ...ballots[0], motionId: anotherMotion().id }, ...ballots.slice(1)], vote.closesAt))
      .toThrow('for this motion')
  })

  it('refuses a well-signed tally with too few voters, a wrong motion or a premature timestamp', () => {
    const premature = signEvent({ ...assertion, created_at: receivedAt }, organiser.priv)
    const otherVote = createAdvisoryVote(anotherMotion(), circle, organiser.pub)
    const short = signEvent({
      ...aggregateEventContributions(circle, motion.id, ballots.slice(0, 2).map(ballot => ballot.contribution), {
        proofVersion: 'v2', aggregate: 'sum',
      }),
      created_at: vote.closesAt,
    }, organiser.priv)

    expect(vote.verifyTally(short, vote.closesAt).valid).toBe(false)
    expect(otherVote.verifyTally(assertion, vote.closesAt).valid).toBe(false)
    expect(vote.verifyTally(premature, vote.closesAt).valid).toBe(false)
    expect(vote.verifyTally(assertion, receivedAt).valid).toBe(false)
    expect(vote.verifyTally(signEvent(assertion, members[0].priv), vote.closesAt).valid).toBe(false)
  })

  it('reports a tie distinctly when the signed quorum is met', () => {
    const tieVote = createAdvisoryVote(anotherMotion(2), circle, organiser.pub)
    const records = [1, 0].map((rank, index) => ({
      motionId: tieVote.motionId,
      receivedAt,
      contribution: ballotFor(tieVote.motionId, index, rank),
    }))
    const tally = signEvent(tieVote.buildTally(records, vote.closesAt), organiser.priv)

    expect(tieVote.verifyTally(tally, vote.closesAt)).toEqual({ valid: true, ayes: 1, noes: 1, turnout: 2, notVoting: 4, outcome: 'tie' })
  })
})
