import { field } from '../field.js'
import { aggregateEventContributions } from '../proof/aggregate.js'
import { createTrustCircle } from '../proof/circle.js'
import { verifySignedEvent } from '../signing.js'
import { isProblem, plainCopy, plainRules } from './plain-data.js'
import { createDeploymentPolicy, verifyDeploymentPolicy } from './policy.js'
import { ANONYMOUS_GROUP_DECISIONS_PROFILE } from './profiles.js'
import { nowSeconds } from './time.js'
import type { EventTemplate } from '../nip85/types.js'
import type { Contribution, TrustCircle } from '../proof/types.js'
import type { SignedEvent } from '../signing.js'

const MOTION_KIND = 30078
const MOTION_PREFIX = 'nostr-veil:advisory-motion:'
const MAX_ELECTORATE = 100
const ROUND_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/u
const CIRCLE_ID = /^[0-9a-f]{64}$/u
const VOTE_DATA = plainRules({ root: 'advisory vote', nullPrototype: true })
const BALLOT_OPTIONS = {
  proofVersion: 'v2',
  aggregate: 'sum',
  contributionBounds: { rank: { min: 0, max: 1, integer: true, required: true } },
} as const

export interface AdvisoryMotionOptions {
  roundId: string
  question: string
  circleId: string
  quorum: number
  /** Opening time in Unix seconds. Defaults to the current time. */
  opensAt?: number
  /** Exclusive closing time in Unix seconds. */
  closesAt: number
}

export interface RecordedAdvisoryBallot {
  motionId: string
  /** The collector's receipt time, in Unix seconds. */
  receivedAt: number
  contribution: Contribution
}

export type AdvisoryBallotAcceptance = { accepted: true; keyImage: string } | {
  accepted: false
  reason: 'vote-not-open' | 'invalid-ballot' | 'ballot-not-recorded' | 'ballot-store-unavailable'
}

export type AdvisoryTallyVerification = {
  valid: true
  ayes: number
  noes: number
  turnout: number
  notVoting: number
  outcome: 'aye-majority' | 'nay-majority' | 'tie'
} | { valid: false; errors: string[] }

/**
 * Commit the ballot only while the vote is open and its motion id and key
 * image are unused. Check the deadline and uniqueness in the same transaction.
 */
export type RecordAdvisoryBallot = (ballot: Readonly<RecordedAdvisoryBallot>, closesAt: number) => boolean | Promise<boolean>

export interface AdvisoryVote {
  readonly motionId: string
  readonly question: string
  readonly quorum: number
  readonly opensAt: number
  readonly closesAt: number
  acceptBallot(ballot: Contribution, recordBallot: RecordAdvisoryBallot, now?: number): Promise<AdvisoryBallotAcceptance>
  buildTally(ballots: readonly RecordedAdvisoryBallot[], now?: number): EventTemplate
  verifyTally(tally: SignedEvent, now?: number): AdvisoryTallyVerification
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function validMotion(options: AdvisoryMotionOptions & { opensAt: number }): boolean {
  const { roundId, question, circleId, quorum, opensAt, closesAt } = options
  return typeof roundId === 'string' && roundId.trim() === roundId && ROUND_ID.test(roundId)
    && typeof question === 'string' && question.trim() !== ''
    && typeof circleId === 'string' && circleId.length === 64 && CIRCLE_ID.test(circleId)
    && Number.isSafeInteger(quorum) && quorum >= 1 && quorum <= MAX_ELECTORATE
    && isTimestamp(opensAt) && isTimestamp(closesAt) && opensAt < closesAt
}

/** Build a NIP-78 app motion for the organiser to sign. */
export function buildAdvisoryMotion(options: AdvisoryMotionOptions): EventTemplate {
  const motion = { ...options, opensAt: field(options, 'opensAt') ?? nowSeconds() }
  if (!validMotion(motion)) throw new Error('Invalid advisory motion')
  return {
    kind: MOTION_KIND,
    created_at: motion.opensAt,
    content: motion.question,
    tags: [
      ['d', MOTION_PREFIX + motion.roundId],
      ['circle', motion.circleId],
      ['quorum', String(motion.quorum)],
      ['endsAt', String(motion.closesAt)],
    ],
  }
}

function plainRecord<T>(input: unknown): T | undefined {
  try {
    const result = plainCopy(input, 'advisory vote', new Set(), 0, VOTE_DATA)
    if (!isProblem(result) && result.copy !== null && typeof result.copy === 'object' && !Array.isArray(result.copy)) {
      return result.copy as unknown as T
    }
  } catch {
    // The vote workflow takes plain signed records.
  }
  return undefined
}

function uniqueTag(event: SignedEvent, name: string): string | undefined {
  const tags = event.tags.filter(tag => tag[0] === name)
  return tags.length === 1 && tags[0].length === 2 ? tags[0][1] : undefined
}

function numericTag(event: SignedEvent, name: string): number {
  const value = uniqueTag(event, name)
  const parsed = Number(value)
  return value === String(parsed) ? parsed : NaN
}

function readMotion(motion: SignedEvent | undefined, organiserPubkey: string) {
  if (motion === undefined || motion.kind !== MOTION_KIND || motion.pubkey !== organiserPubkey
    || !Array.isArray(motion.tags) || !motion.tags.every(tag => Array.isArray(tag) && tag.every(value => typeof value === 'string'))
    || !verifySignedEvent(motion)) {
    throw new Error('Advisory motion must be signed by the expected organiser')
  }
  const dTag = uniqueTag(motion, 'd')
  const result = {
    roundId: dTag?.startsWith(MOTION_PREFIX) ? dTag.slice(MOTION_PREFIX.length) : '',
    question: motion.content,
    circleId: uniqueTag(motion, 'circle') ?? '',
    quorum: numericTag(motion, 'quorum'),
    opensAt: motion.created_at,
    closesAt: numericTag(motion, 'endsAt'),
  }
  if (!validMotion(result)) throw new Error('Invalid advisory motion')
  return { ...result, id: motion.id }
}

function isBinaryBallot(ballot: Contribution | undefined): ballot is Contribution {
  const metrics = ballot?.metrics
  return metrics != null && (metrics.rank === 0 || metrics.rank === 1) && Object.keys(metrics).length === 1
}

/** Open a signed advisory motion against the appointed organiser and fixed electorate. */
export function createAdvisoryVote(motion: SignedEvent, circle: TrustCircle, organiserPubkey: string): AdvisoryVote {
  const { id, question, quorum, opensAt, closesAt, circleId } = readMotion(plainRecord<SignedEvent>(motion), organiserPubkey)
  if (field(circle, 'scope') !== undefined || field(circle, 'members').length > MAX_ELECTORATE) {
    throw new Error('Advisory votes require one unscoped circle of up to 100 members')
  }
  const electorate = createTrustCircle(field(circle, 'members'))
  if (electorate.circleId !== circleId || quorum > electorate.size) {
    throw new Error('Advisory motion circle or quorum does not match the electorate')
  }

  const policy = createDeploymentPolicy(ANONYMOUS_GROUP_DECISIONS_PROFILE, {
    expectedSubject: id,
    acceptedCircleIds: [circleId],
    acceptedPublishers: [organiserPubkey],
    minDistinctSigners: quorum,
    maxAgeSeconds: 0,
    aggregate: BALLOT_OPTIONS.aggregate,
    contributionBounds: BALLOT_OPTIONS.contributionBounds,
    metricPolicies: { rank: { min: 0, max: MAX_ELECTORATE, integer: true, required: true } },
  })
  const withinWindow = (time: number): boolean => isTimestamp(time) && time >= opensAt && time < closesAt

  return Object.freeze<AdvisoryVote>({
    motionId: id,
    question,
    quorum,
    opensAt,
    closesAt,
    async acceptBallot(input, recordBallot, now = nowSeconds()) {
      if (!withinWindow(now)) return { accepted: false, reason: 'vote-not-open' }
      const contribution = plainRecord<Contribution>(input)
      if (!isBinaryBallot(contribution)) return { accepted: false, reason: 'invalid-ballot' }
      try {
        // The same verifier checks the ballot on entry and when building the tally.
        aggregateEventContributions(electorate, id, [contribution], BALLOT_OPTIONS)
      } catch {
        return { accepted: false, reason: 'invalid-ballot' }
      }
      const { keyImage } = contribution
      try {
        const ballot = Object.freeze({ motionId: id, receivedAt: now, contribution })
        return await recordBallot(ballot, closesAt) === true
          ? { accepted: true, keyImage }
          : { accepted: false, reason: 'ballot-not-recorded' }
      } catch {
        return { accepted: false, reason: 'ballot-store-unavailable' }
      }
    },
    buildTally(ballots, now = nowSeconds()) {
      if (!isTimestamp(now) || now < closesAt) throw new Error('Advisory vote is still open')
      if (ballots.length < quorum) throw new Error('Advisory vote did not reach quorum')
      if (ballots.length > electorate.size) throw new Error('Advisory vote has more ballots than members')
      const contributions = ballots.map(input => {
        const ballot = plainRecord<RecordedAdvisoryBallot>(input)
        if (ballot === undefined || ballot.motionId !== id || !withinWindow(ballot.receivedAt) || !isBinaryBallot(ballot.contribution)) {
          throw new Error('Advisory ballot was not recorded for this motion within its voting window')
        }
        return ballot.contribution
      })
      return { ...aggregateEventContributions(electorate, id, contributions, BALLOT_OPTIONS), created_at: now }
    },
    verifyTally(input, now = nowSeconds()) {
      const tally = plainRecord<SignedEvent>(input)
      if (!isTimestamp(now) || !isTimestamp(tally?.created_at) || tally.created_at < closesAt || tally.created_at > now) {
        return { valid: false, errors: ['Advisory tally must be published after the vote closes'] }
      }
      if (!Array.isArray(tally.tags) || tally.tags.some(tag => Array.isArray(tag) && tag[0] === 'veil-scope')) {
        return { valid: false, errors: ['Advisory tally requires an unscoped circle'] }
      }
      const verification = verifyDeploymentPolicy(tally, policy, { now, limits: { maxRingSize: MAX_ELECTORATE } })
      if (!verification.valid) return { valid: false, errors: verification.errors }
      const ayes = verification.metrics.rank[0]
      const turnout = verification.profileVerification.events[0].proof.distinctSigners
      const noes = turnout - ayes
      const outcome = ayes === noes ? 'tie' : ayes > noes ? 'aye-majority' : 'nay-majority'
      return { valid: true, ayes, noes, turnout, notVoting: electorate.size - turnout, outcome }
    },
  })
}
