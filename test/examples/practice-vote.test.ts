import { expect, it } from 'vitest'
import { createAdvisoryVote, createTrustCircle, verifySignedEvent } from 'nostr-veil'
import { runPracticeVote, question } from '../../demo/src/site/practice-vote.js'

it.each([true, false])('creates a fresh, independently verifiable practice vote for %s', async choice => {
  const { packet, altered, result } = await runPracticeVote(choice)
  const { motion, members, tally } = JSON.parse(JSON.stringify(packet))
  expect(Object.keys(packet).sort()).toEqual(['members', 'motion', 'tally'])
  expect(members).toHaveLength(6)
  expect(motion.content).toEqual(question)
  const vote = createAdvisoryVote(motion, createTrustCircle(members), motion.pubkey)
  expect(vote.verifyTally(tally)).toEqual(result)
  expect(result).toMatchObject({valid:true, turnout:3, ayes:choice ? 2 : 1, noes:choice ? 1 : 2, notVoting:3})
  expect(verifySignedEvent(altered)).toBe(true)
  expect(altered.pubkey).toBe(tally.pubkey)
  expect(altered.tags.filter(t => t[0] === 'veil-sig')).toEqual(tally.tags.filter((t: string[]) => t[0] === 'veil-sig'))
  expect(vote.verifyTally(altered).valid).toBe(false)
  const next = (await runPracticeVote(choice)).packet
  expect(next.members.some(member => members.includes(member))).toBe(false)
  expect(next.motion.id).not.toBe(motion.id)
  expect(vote.verifyTally(next.tally).valid).toBe(false)
})
