// Synthetic participants, statements and clocks. No room, device or listener data.
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { createAttestation, isValid, parseAttestation, validateAttestation } from 'nostr-attestations'
import { describe, expect, it } from 'vitest'
import {
  aggregateEventContributions,
  COALITION_HEAD_COUNTS_PROFILE,
  contributeEventAssertion,
  createDeploymentPolicy,
  createTrustCircle,
  signEvent,
  verifyDeploymentPolicy,
  verifyFederation,
  verifyProof,
  verifySignedEvent,
} from '../../src/index.js'
import type { TrustCircle } from '../../src/index.js'
import { supportRound } from './support-round.js'

function newKey() {
  const secret = schnorr.utils.randomSecretKey()
  return { secret: bytesToHex(secret), pub: bytesToHex(schnorr.getPublicKey(secret)) }
}

const host = newKey()
const members = Array.from({ length: 8 }, newKey)
const roster = members.map(member => member.pub)
const circle = createTrustCircle(roster)
const opens = 1_800_000_000
const closes = opens + 120
const recap = 'Call A, item 4. Ask the chair for a written recap in this room.'

// Hold the other fields constant when testing each change to a statement.
function trial(statement = recap, target = 3, nonce = 'trial-1') {
  return supportRound({ statement, nonce, target, circle, opens, closes, publisher: host.secret })
}

function support(id: string, member: number, ring = circle, metrics = { rank: 1 }) {
  const { pub, secret } = members[member]
  return contributeEventAssertion(ring, id, metrics, secret, ring.members.indexOf(pub))
}

function assertion(id: string, signers: number[], ring = circle, publisher = host) {
  const contributions = signers.map(i => support(id, i, ring))
  const template = aggregateEventContributions(ring, id, contributions, { aggregate: 'sum' })
  return signEvent({ ...template, created_at: opens + 5 }, publisher.secret)
}

describe('A meeting recap on request', () => {
  it('emits a proof only on the third distinct key', () => {
    const round = trial()
    const { id } = round.request
    expect(verifySignedEvent(round.request)).toBe(true)
    const first = support(id, 0)
    // The collector already sees this before the chair sees anything.
    expect(first.metrics).toEqual({ rank: 1 })
    expect(round.offer(first, opens)).toBeUndefined()
    expect(round.offer(support(id, 0), opens + 1)).toBeUndefined()
    expect(round.offer(support(id, 1), opens + 2)).toBeUndefined()
    const proof = round.offer(support(id, 2), opens + 3)!
    expect(round.confirmed(proof, opens + 4)).toBe(3)
    expect(round.offer(support(id, 3), opens + 4)).toBeUndefined()
    expect(round.confirmed(proof, closes)).toBeUndefined()
    expect(trial(recap, 3, 'trial-2').confirmed(proof, opens + 4)).toBeUndefined()
  })

  it('cannot reach three with two valid requests plus early, inflated, wrong-round or late contributions', () => {
    const round = trial()
    const { id } = round.request
    expect(round.offer(support(id, 0), opens - 1)).toBeUndefined()
    expect(round.offer(support(id, 1, circle, { rank: 2 }), opens)).toBeUndefined()
    expect(round.offer(support(trial(recap, 3, 'trial-2').request.id, 2), opens)).toBeUndefined()
    expect(round.offer(support(id, 3), opens)).toBeUndefined()
    expect(round.offer(support(id, 4), opens + 1)).toBeUndefined()
    expect(round.offer(support(id, 5), closes)).toBeUndefined()
  })

  it('checks the publisher, request ID, threshold, roster, scope and time independently of intake', () => {
    const round = trial()
    const { id } = round.request
    const valid = assertion(id, [0, 1, 2])
    const otherRoster = createTrustCircle(roster.slice(0, 6))
    const otherScope = createTrustCircle(roster, { scope: 'another-meeting' })
    expect(round.confirmed(valid, opens + 5)).toBe(3)
    for (const proof of [
      assertion(id, [0, 1]),
      assertion(id, [0, 1, 2], circle, newKey()),
      assertion(id, [0, 1, 2], otherRoster),
      assertion(id, [0, 1, 2], otherScope),
      assertion(trial('A different agenda item').request.id, [0, 1, 2]),
      signEvent({ ...valid, created_at: opens - 1 }, host.secret),
    ]) {
      expect(verifyProof(proof).valid).toBe(true)
      expect(round.confirmed(proof, opens + 6)).toBeUndefined()
    }
    expect(round.confirmed(valid, opens)).toBeUndefined()
    expect(round.confirmed({ ...valid, sig: '00'.repeat(64) }, opens + 6)).toBeUndefined()
  })

  it('proves a lower bound even if the publisher omits a valid submission', () => {
    const round = trial()
    const { id } = round.request
    const received = [0, 1, 2, 3].map(i => support(id, i))
    const counts = [received, received.slice(1)].map(included => {
      const template = aggregateEventContributions(circle, id, included, { aggregate: 'sum' })
      return round.confirmed(signEvent({ ...template, created_at: opens + 5 }, host.secret), opens + 6)
    })
    expect(counts).toEqual([4, 3])
  })
})

describe('Hardware acceptance reports', () => {
  it('keeps a named organiser endorsement of the brief separate from anonymous results', () => {
    const round = trial('Board A. Test cold boot after a network change.')
    const coordinator = newKey()
    const endorsement = signEvent({
      ...createAttestation({ assertion: { id: round.request.id }, expiration: closes }),
      created_at: opens,
    }, coordinator.secret)
    expect(verifySignedEvent(endorsement)).toBe(true)
    expect(validateAttestation(endorsement).valid).toBe(true)
    expect(parseAttestation(endorsement)).toMatchObject({ assertionId: round.request.id, pubkey: coordinator.pub })
    expect(isValid(endorsement, opens + 1).valid).toBe(true)
    expect(isValid(endorsement, closes + 1).valid).toBe(false)
    expect(round.confirmed(endorsement, opens + 1)).toBeUndefined()
  })

  it('counts four reports on each revision even when the same four keys tested all three', () => {
    const brief = (board: string, firmware = 'ab', procedure = 'cd') =>
      trial(`Passed on ${board}. Image SHA-256 ${firmware.repeat(32)}. Procedure SHA-256 ${procedure.repeat(32)}.`, 4)
    const rounds = ['A', 'B', 'C'].map(board => brief(board))
    const reports = rounds.map(round => assertion(round.request.id, [0, 1, 2, 3]))
    expect(rounds.map((round, i) => round.confirmed(reports[i], opens + 6))).toEqual([4, 4, 4])
    for (const other of [rounds[1], brief('A', 'ee'), brief('A', 'ab', 'ff')]) {
      expect(other.confirmed(reports[0], opens + 6)).toBeUndefined()
    }
    // Even assigning a shared scope cannot give a cross-revision head-count.
    const scoped = createTrustCircle(roster, { scope: 'board-trial' })
    const separate = rounds.map(round => assertion(round.request.id, [0, 1, 2, 3], scoped))
    const federation = verifyFederation(separate)
    expect(federation.valid).toBe(false)
    expect(federation.errors).toContain('Federation events are about different subjects')
  })
})

describe('Music', () => {
  it('counts an enrolled DJ once per recording and week regardless of plays', () => {
    const week = trial('Reported airing mix A during week 14')
    const { id } = week.request
    expect(week.offer(support(id, 0), opens)).toBeUndefined()
    expect(week.offer(support(id, 0), opens + 1)).toBeUndefined()
    expect(week.offer(support(id, 1), opens + 2)).toBeUndefined()
    const proof = week.offer(support(id, 2), opens + 3)!
    expect(week.confirmed(proof, opens + 4)).toBe(3)
    expect(trial('Reported airing mix B during week 14').confirmed(proof, opens + 4)).toBeUndefined()
    expect(trial('Reported airing mix A during week 15').confirmed(proof, opens + 4)).toBeUndefined()
  })

  it('counts five interested keys across two fan clubs with six signatures on one proposal', () => {
    const scope = 'gig-042'
    const clubs = [roster.slice(0, 6), roster.slice(2)].map(keys => createTrustCircle(keys, { scope }))
    const publishers = [newKey(), newKey()]
    const ids = clubs.map(club => club.circleId)
    const proposal = signEvent({
      kind: 1, created_at: opens, tags: [],
      content: JSON.stringify({ gig: 'York, 4 May 2027', scope, ids, target: 6 }),
    }, host.secret)
    const reports = [
      assertion(proposal.id, [0, 1, 2], clubs[0], publishers[0]),
      assertion(proposal.id, [2, 3, 4], clubs[1], publishers[1]),
    ]
    function check(minDistinctSigners: number) {
      const policy = createDeploymentPolicy(COALITION_HEAD_COUNTS_PROFILE, {
        expectedSubject: proposal.id, acceptedCircleIds: ids, requiredCircleIds: ids,
        acceptedPublishers: publishers.map(key => key.pub), minDistinctSigners,
      })
      return verifyDeploymentPolicy(reports, policy, { now: opens + 6 })
    }
    // Compare a diagnostic count at five with the actual target of six.
    const diagnostic = check(5)
    expect(diagnostic.valid).toBe(true)
    expect(diagnostic.profileVerification.federation).toMatchObject({ scope, totalSignatures: 6, distinctSigners: 5 })
    for (const [i, event] of diagnostic.profileVerification.events.entries()) {
      expect(event.circleId).toBe(ids[i])
      expect(reports[i].pubkey).toBe(publishers[i].pub)
    }
    const decision = check(6)
    expect(decision.valid).toBe(false)
    expect(decision.issues).toContainEqual(expect.objectContaining({ code: 'federation.threshold_not_met' }))
  })
})
