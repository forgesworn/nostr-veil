// Synthetic signers for the local demonstration. Return only the public material.
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js'
import { aggregateEventContributions, contributeEventAssertion, createTrustCircle, signEvent, type TrustCircle } from 'nostr-veil'
import { workshopProposal, workshopScope, type WorkshopEvidence, type WorkshopPlan, type WorkshopRule } from './verify.js'
import { chairReport, type TrialCase } from './compare.js'

export type Sample = 'west-only' | 'short' | 'both' | 'overlap' | 'swapped'

function key() {
  const secret = schnorr.utils.randomSecretKey()
  return { priv: bytesToHex(secret), pub: bytesToHex(schnorr.getPublicKey(secret)) }
}

export function simulateWorkshop(rule: WorkshopRule, sample: Sample, opensAt: number): {
  plan: WorkshopPlan, evidence: WorkshopEvidence
} {
  const { plan, proofs } = makeRound(rule, sample, opensAt, false)
  return { plan, evidence: proofs }
}

export function makeComparison(sample: 'both' | 'short' | 'west-only', opensAt: number): TrialCase {
  return makeRound('chapters', sample, opensAt, true)
}

function makeRound(rule: WorkshopRule, sample: Sample, opensAt: number, withReports: boolean): TrialCase {
  const organiser = key(), west = key(), east = key()
  const members = Array.from({ length: 13 }, key)
  // Three public keys appear on both rosters in every case. Whether any of
  // them actually supported both chapters is a separate question.
  const westKeys = members.slice(0, 8).map(k => k.pub)
  const eastKeys = members.slice(5).map(k => k.pub)
  const plan: WorkshopPlan = {
    organiser: organiser.pub, opensAt, nonce: bytesToHex(randomBytes(32)), rule,
    agenda: 'Run a joint bicycle repair workshop at the community centre.',
    west: { publisher: west.pub, circleId: createTrustCircle(westKeys).circleId },
    east: { publisher: east.pub, circleId: createTrustCircle(eastKeys).circleId },
  }
  const proposal = signEvent(workshopProposal(plan), organiser.priv)
  const scope = workshopScope(plan)
  function publish(circle: TrustCircle, indices: number[], publisher: ReturnType<typeof key>) {
    const offers = indices.map(index => {
      const { priv, pub } = members[index]
      return contributeEventAssertion(circle, proposal.id, { rank: 1 }, priv, circle.members.indexOf(pub), { proofVersion: 'v2' })
    })
    const event = aggregateEventContributions(circle, proposal.id, offers, {
      proofVersion: 'v2', aggregate: 'sum', contributionBounds: { rank: { min: 1, max: 1, integer: true, required: true } },
    })
    return signEvent({ ...event, created_at: opensAt }, publisher.priv)
  }
  const [westSigners, eastSigners] = {
    'west-only': [[0, 1, 2, 3, 4, 5], []],
    short: [[0, 1, 2, 3], [8, 9]],
    both: [[0, 1, 2], [8, 9, 10]],
    overlap: [[0, 1, 5], [5, 8, 9]],
    swapped: [[0, 1, 2], [8, 9, 10]],
  }[sample]
  const evidence: WorkshopEvidence = {
    proposal, west: publish(createTrustCircle(westKeys, { scope }), westSigners, sample === 'swapped' ? east : west),
  }
  if (eastSigners.length) {
    evidence.east = publish(createTrustCircle(eastKeys, { scope }), eastSigners, sample === 'swapped' ? west : east)
  }
  const reports: TrialCase['reports'] = {}
  if (withReports) {
    reports.west = signEvent(chairReport(proposal, 'west', westSigners.length >= 3), west.priv)
    if (eastSigners.length) reports.east = signEvent(chairReport(proposal, 'east', eastSigners.length >= 3), east.priv)
  }
  return { plan, proofs: evidence, reports }
}
