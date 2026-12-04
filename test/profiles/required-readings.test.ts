import { describe, expect, it } from 'vitest'
import {
  EVALUATOR_PANELS_PROFILE,
  RELAY_PROBE_COMMITTEES_PROFILE,
  aggregateEventContributions,
  aggregateIdentifierContributions,
  contributeEventAssertion,
  contributeIdentifierAssertion,
  createDeploymentPolicy,
  createSignedDeploymentBundle,
  createTrustCircle,
  signEvent,
  verifyProductionDeployment,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { EventTemplate, TrustCircle, UseCaseProfile } from '../../src/index.js'

// The probe committee and the evaluator panel read their turnout from
// distinctSigners, so every key counted must have given a reading: each
// profile requires rank of every contribution, and a key that gives none
// fails the proof. The range of a reading is left as it was.

const NOW = 1_778_000_000
const OPERATOR_KEY = '44'.repeat(32)
const PUBLISHER_KEY = '55'.repeat(32)

type Member = { priv: string; pub: string }
type Metrics = Record<string, number>

function member(byte: string): Member {
  const priv = byte.repeat(32)
  return { priv, pub: signEvent({ kind: 1, tags: [], content: '', created_at: 1 }, priv).pubkey }
}

const members = ['11', '22', '33', '66', '77'].map(member)
const circle = createTrustCircle(members.map(item => item.pub))
const relayHour = 'probe:2026-05-05T16:relay:wss://relay.example.com'
const output = 'cd'.repeat(32)

function probeReadings(metrics: Metrics[], ring: TrustCircle = circle): EventTemplate {
  const contributions = metrics.map((given, index) => contributeIdentifierAssertion(
    ring, relayHour, '10166', given, members[index].priv, ring.members.indexOf(members[index].pub), { proofVersion: 'v2' },
  ))
  return { ...aggregateIdentifierContributions(ring, relayHour, '10166', contributions, { proofVersion: 'v2' }), created_at: NOW }
}

function panelScores(metrics: Metrics[], ring: TrustCircle = circle): EventTemplate {
  const contributions = metrics.map((given, index) => contributeEventAssertion(
    ring, output, given, members[index].priv, ring.members.indexOf(members[index].pub), { proofVersion: 'v2' },
  ))
  return { ...aggregateEventContributions(ring, output, contributions, { proofVersion: 'v2' }), created_at: NOW }
}

const PROFILES: Array<[string, UseCaseProfile, string, (metrics: Metrics[]) => EventTemplate]> = [
  ['relay-probe-committees', RELAY_PROBE_COMMITTEES_PROFILE, relayHour, probeReadings],
  ['evaluator-panels', EVALUATOR_PANELS_PROFILE, output, panelScores],
]

describe.each(PROFILES)('%s', (_id, profile, subject, build) => {
  const gate = { acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW }
  const codes = (event: EventTemplate) => (verifyUseCaseProfile(event, profile, gate).issues ?? []).map(issue => issue.code)

  it('requires rank of every contribution, and sets no range for it', () => {
    expect(profile.metrics.map(metric => [metric.name, metric.contribution])).toEqual([['rank', { required: true }]])
  })

  it('refuses four keys of which one gives no reading', () => {
    expect(codes(build([{ rank: 100 }, { rank: 75 }, { rank: 100 }, {}]))).toEqual(['proof.contribution_out_of_bounds', 'proof.invalid'])
  })

  it('refuses three keys of which one gives no reading', () => {
    expect(codes(build([{ rank: 100 }, { rank: 75 }, {}]))).toContain('proof.contribution_out_of_bounds')
  })

  it('refuses it through verifyProductionDeployment', () => {
    const policy = createDeploymentPolicy(profile, { acceptedCircleIds: [circle.circleId], expectedSubject: subject, requireNostrSignature: true })
    const bundle = createSignedDeploymentBundle(policy, { expiresAt: NOW + 600, id: 'required-readings', issuedAt: NOW - 10, privateKey: OPERATOR_KEY })
    const result = verifyProductionDeployment(
      signEvent(build([{ rank: 100 }, { rank: 75 }, { rank: 100 }, {}]), PUBLISHER_KEY),
      bundle,
      { now: NOW, trustedPublishers: [bundle.signer] },
    )

    expect(result.decision).toBe('reject')
    expect((result.issues ?? []).map(issue => issue.code)).toContain('proof.contribution_out_of_bounds')
  })

  // Guards, which hold on the parent too
  it('accepts three keys that each give a reading', () => {
    expect(codes(build([{ rank: 100 }, { rank: 75 }, { rank: 100 }]))).toEqual([])
  })

  it('accepts four keys that each give a reading, at any value from 0 to 100', () => {
    expect(codes(build([{ rank: 0 }, { rank: 37 }, { rank: 100 }, { rank: 50 }]))).toEqual([])
  })
})
