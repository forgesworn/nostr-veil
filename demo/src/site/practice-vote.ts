import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import {
  buildAdvisoryMotion, contributeEventAssertion, createAdvisoryVote, createTrustCircle, signEvent,
  type RecordedAdvisoryBallot,
} from 'nostr-veil'

export const question = 'Make our next meetup free?'
function key() {
  const secret = schnorr.utils.randomSecretKey()
  return { pubkey: bytesToHex(schnorr.getPublicKey(secret)), secret: bytesToHex(secret) }
}

// The worker simulates all devices and a closed voting window. It returns
// public material only. A fresh election and fresh keys for every round.
export async function runPracticeVote(yes: boolean) {
  const organiser = key()
  const keys = Array.from({ length: 6 }, key)
  const circle = createTrustCircle(keys.map(k => k.pubkey))
  const now = Math.floor(Date.now() / 1000)
  const motion = signEvent(buildAdvisoryMotion({
    roundId: 'meetup', question, circleId: circle.circleId, quorum: 3, opensAt: now - 60, closesAt: now,
  }), organiser.secret)
  const vote = createAdvisoryVote(motion, circle, organiser.pubkey)
  const ballots = new Map<string, RecordedAdvisoryBallot>()
  for (const [index, rank] of [1, 0, Number(yes)].entries()) {
    const member = keys[index]
    const ballot = contributeEventAssertion(circle, motion.id, { rank }, member.secret,
      circle.members.indexOf(member.pubkey), { proofVersion: 'v2' })
    const receipt = await vote.acceptBallot(ballot, record => {
      const image = record.contribution.keyImage
      if (ballots.has(image)) return false
      ballots.set(image, record)
      return true
    }, now - 1)
    if (!receipt.accepted) throw new Error('Practice ballot declined')
  }

  const template = vote.buildTally([...ballots.values()], now)
  const tally = signEvent(template, organiser.secret)
  const result = vote.verifyTally(tally, now)
  if (!result.valid) throw new Error('Practice tally failed verification')

  // Even an organiser who signs a different total cannot change the ballots.
  const changed = structuredClone(template)
  const sum = changed.tags.find(t => t[0] === 'rank')
  if (!sum) throw new Error('Missing tally')
  sum[1] = String(result.noes)
  const altered = signEvent(changed, organiser.secret)
  if (vote.verifyTally(altered, now).valid) throw new Error('Unexpectedly accepted altered tally')
  return { packet: { motion, members: circle.members, tally }, result, altered }
}

export type PracticeVote = Awaited<ReturnType<typeof runPracticeVote>>
