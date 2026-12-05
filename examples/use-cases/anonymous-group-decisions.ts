import {
  NIP85_KINDS,
  buildAdvisoryMotion,
  contributeEventAssertion,
  createAdvisoryVote,
  createTrustCircle,
  signEvent,
} from 'nostr-veil'
import type { RecordAdvisoryBallot, RecordedAdvisoryBallot } from 'nostr-veil'
import {
  exampleKeys,
  exampleNow,
  memberIndex,
  proofVersion,
  verifyUseCaseAssertion,
} from './_shared.js'

const slug = 'anonymous-group-decisions'
export const [organiser, ...members] = exampleKeys(['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'])
export const circle = createTrustCircle(members.map(member => member.pub))
export const motion = signEvent(buildAdvisoryMotion({
  roundId: 'committee-example-01',
  question: 'Should the committee recommend a monthly open forum?',
  circleId: circle.circleId,
  quorum: 3,
  opensAt: exampleNow - 60,
  closesAt: exampleNow,
}), organiser.priv)
export const vote = createAdvisoryVote(motion, circle, organiser.pub)

const receivedAt = exampleNow - 10
const acceptedBallots = new Map<string, RecordedAdvisoryBallot>()
// The fixture store inserts once in a single process. Production collectors
// enforce the same uniqueness and deadline in a shared transaction.
const recordBallot: RecordAdvisoryBallot = (ballot, closesAt) => {
  const key = `${ballot.motionId}:${ballot.contribution.keyImage}`
  if (receivedAt >= closesAt || acceptedBallots.has(key)) return false
  acceptedBallots.set(key, ballot)
  return true
}

for (const [index, rank] of [1, 1, 0].entries()) {
  const member = members[index]
  const ballot = contributeEventAssertion(circle, motion.id, { rank }, member.priv, memberIndex(circle, member.pub), { proofVersion })
  if (!(await vote.acceptBallot(ballot, recordBallot, receivedAt)).accepted) {
    throw new Error(`${slug}: valid ballot was refused`)
  }
}

export const ballots = [...acceptedBallots.values()]
export const assertion = signEvent(vote.buildTally(ballots, exampleNow), organiser.priv)
const tally = vote.verifyTally(assertion, exampleNow)
if (!tally.valid || tally.ayes !== 2 || tally.noes !== 1 || tally.notVoting !== 3) {
  throw new Error(`${slug}: advisory tally did not match the accepted ballots`)
}

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: motion.id,
  subjectTag: 'e',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: { rank: { min: 0, max: 1, integer: true, required: true } },
})
