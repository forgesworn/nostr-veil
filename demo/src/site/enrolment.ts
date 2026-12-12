import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js'
import {
  aggregateEventContributions, contributeEventAssertion, createCircleManifest, createTrustCircle,
  signEvent, verifyCircleManifest, verifyProof, verifySignedEvent,
  type EventTemplate,
} from '../../../src/index.js'

export type Policy = 'newsroom' | 'conference' | 'community'

function practiceKey() {
  const secret = schnorr.utils.randomSecretKey()
  return { pub: bytesToHex(schnorr.getPublicKey(secret)), priv: bytesToHex(secret) }
}

// A closed role-play. The browser plays all parties, including the people
// responsible for checking eligibility. No real documents, tickets or accounts.
export function createExercise(policy: Policy) {
  const current = Array.from({ length: 5 }, practiceKey)
  const applicant = practiceKey()
  const reviewers = policy === 'community' ? current.slice(0, 2) : [practiceKey()]
  const settings = {
    name: 'Practice circle', purpose: 'Score a sample note',
    issuedAt: Math.floor(Date.now() / 1000), profileIds: ['event-claim-verification'],
  }
  const before = createCircleManifest({ ...settings, members: current.map(member => member.pub) })
  const challenge = JSON.stringify({
    policy, roster: before.circleId, key: applicant.pub, nonce: bytesToHex(randomBytes(32)),
  })
  const approvals = new Set<string>()
  let requestId: string | undefined
  let example: EventTemplate | undefined

  return {
    before, applicant: applicant.pub, required: reviewers.length,
    prove() {
      if (requestId) return false
      const request = signEvent({ kind: 1, content: challenge, tags: [], created_at: settings.issuedAt }, applicant.priv)
      if (!verifySignedEvent(request) || request.pubkey !== applicant.pub || request.content !== challenge) return false
      requestId = request.id
      return true
    },
    authorise(index: number, eligible: boolean) {
      const reviewer = reviewers[index]
      if (!requestId || !eligible || !reviewer || approvals.has(reviewer.pub)) return false
      const approval = signEvent({ kind: 1, content: requestId, tags: [], created_at: settings.issuedAt }, reviewer.priv)
      if (!verifySignedEvent(approval) || approval.pubkey !== reviewer.pub || approval.content !== requestId) return false
      approvals.add(approval.pubkey)
      return true
    },
    admit() {
      if (example || approvals.size !== reviewers.length) return
      const after = createCircleManifest({
        ...settings, members: [...before.members, applicant.pub], supersedes: [before.circleId],
      })
      if (!verifyCircleManifest(after).valid) return
      const circle = createTrustCircle([...after.members])
      const subject = bytesToHex(randomBytes(32))
      const options = { proofVersion: 'v2' } as const
      const scores = [applicant, ...current.slice(0, 2)].map(({ pub, priv }, index) =>
        contributeEventAssertion(circle, subject, { rank: 75 + index }, priv, circle.members.indexOf(pub), options))
      example = aggregateEventContributions(circle, subject, scores, options)
      return after
    },
    check(acceptedCircleId: string) {
      if (!example) return false
      const proof = verifyProof(example, {
        acceptedCircleIds: [acceptedCircleId], requireProofVersion: 'v2', expectedKind: 30383, requireAggregate: 'median',
      })
      return proof.valid && proof.distinctSigners >= 3
    },
  }
}
