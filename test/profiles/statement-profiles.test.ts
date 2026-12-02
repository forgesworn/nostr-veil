import { computeKeyImage } from '@forgesworn/ring-sig'
import { describe, expect, it } from 'vitest'
import { exampleKeys, memberIndex } from '../../examples/use-cases/_shared.js'
import { assertion as advisoryAssertion } from '../../examples/use-cases/co-signed-advisories-statements.js'
import { assertion as reportAssertion } from '../../examples/use-cases/field-incident-confirmations.js'
import { assertion as leakAssertion } from '../../examples/use-cases/leak-authentication.js'
import { assertion as claimAssertion } from '../../examples/use-cases/multi-source-confirmation.js'
import { assertion as letterAssertion } from '../../examples/use-cases/petitions-open-letters.js'
import {
  CO_SIGNED_ADVISORIES_STATEMENTS_PROFILE,
  FIELD_INCIDENT_CONFIRMATIONS_PROFILE,
  LEAK_AUTHENTICATION_PROFILE,
  MULTI_SOURCE_CONFIRMATION_PROFILE,
  NIP85_KINDS,
  PETITIONS_OPEN_LETTERS_PROFILE,
  aggregateEventContributions,
  computeCircleId,
  contributeEventAssertion,
  createCircleManifest,
  createDeploymentPolicy,
  createSignedDeploymentBundle,
  createTrustCircle,
  electionIdV2,
  signEvent,
  validateUseCaseProfileDefinition,
  verifyDeploymentPolicy,
  verifyProductionDeployment,
  verifyProof,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { AggregateName, EventTemplate, UseCaseProfile, VerifyUseCaseProfileOptions } from '../../src/index.js'

const BUNDLE_PUBLISHER_KEY = '44'.repeat(32)
const RELAY_PUBLISHER_KEY = '55'.repeat(32)
const OTHER_PUBLISHER_KEY = '77'.repeat(32)
const EXACTLY_ONE = { rank: { min: 1, max: 1, integer: true, required: true } }

const STATEMENT_PROFILES = [
  PETITIONS_OPEN_LETTERS_PROFILE,
  CO_SIGNED_ADVISORIES_STATEMENTS_PROFILE,
  LEAK_AUTHENTICATION_PROFILE,
  MULTI_SOURCE_CONFIRMATION_PROFILE,
  FIELD_INCIDENT_CONFIRMATIONS_PROFILE,
] as const

const EXAMPLES = [
  [letterAssertion, PETITIONS_OPEN_LETTERS_PROFILE],
  [advisoryAssertion, CO_SIGNED_ADVISORIES_STATEMENTS_PROFILE],
  [leakAssertion, LEAK_AUTHENTICATION_PROFILE],
  [claimAssertion, MULTI_SOURCE_CONFIRMATION_PROFILE],
  [reportAssertion, FIELD_INCIDENT_CONFIRMATIONS_PROFILE],
] as const

/** The leak example's ring, in the order the example lists it */
const LEAK_RING = exampleKeys(['d1', 'd2', 'd3', 'd4', 'd5', 'd6'])
const LEAK_CIRCLE = createTrustCircle(LEAK_RING.map(member => member.pub))

function tagValue(event: EventTemplate, name: string): string {
  const value = event.tags.find(tag => tag[0] === name)?.[1]
  if (value === undefined) throw new Error(`missing ${name} tag`)
  return value
}

function ring(event: EventTemplate): string[] {
  const members = event.tags.find(tag => tag[0] === 'veil-ring')?.slice(1)
  if (members === undefined) throw new Error('missing veil-ring tag')
  return members
}

function keyImages(event: EventTemplate): Set<string> {
  return new Set(event.tags.filter(tag => tag[0] === 'veil-sig').map(tag => tag[2]))
}

function codes(verification: { issues?: Array<{ code: string }> }): string[] {
  return (verification.issues ?? []).map(issue => issue.code)
}

function verifyUnder(event: EventTemplate, profile: UseCaseProfile, options: VerifyUseCaseProfileOptions = {}) {
  return verifyUseCaseProfile(event, profile, {
    acceptedCircleIds: [computeCircleId(ring(event))],
    now: event.created_at ?? 0,
    ...options,
  })
}

/** Members of the leak example's ring contribute to its statement, each with the metrics given */
function leakContributions(signers: Array<[number, Record<string, number>]>) {
  const subject = tagValue(leakAssertion, 'd')
  return signers.map(([index, metrics]) => contributeEventAssertion(
    LEAK_CIRCLE,
    subject,
    metrics,
    LEAK_RING[index].priv,
    memberIndex(LEAK_CIRCLE, LEAK_RING[index].pub),
    { proofVersion: 'v2' },
  ))
}

/** Members of the leak example's ring sign its statement, aggregated as given */
function leakStatementSignedBy(
  signers: Array<[number, Record<string, number>]>,
  options: { bounded?: boolean, aggregate?: AggregateName, expiration?: number } = {},
): EventTemplate & { created_at: number } {
  const event = aggregateEventContributions(LEAK_CIRCLE, tagValue(leakAssertion, 'd'), leakContributions(signers), {
    proofVersion: 'v2',
    aggregate: options.aggregate ?? 'sum',
    ...(options.bounded === false ? {} : { contributionBounds: EXACTLY_ONE }),
    ...(options.expiration === undefined ? {} : { expiration: options.expiration }),
  })
  return { ...event, created_at: leakAssertion.created_at }
}

describe('statement profiles', () => {
  it('count signers on an event subject, with no k namespace and no definition warning', () => {
    for (const profile of STATEMENT_PROFILES) {
      expect(profile.kind, profile.id).toBe(NIP85_KINDS.EVENT)
      expect(profile.subjectTag, profile.id).toBe('e')
      expect(profile.subjectFormats, profile.id).toEqual(['event'])
      expect(profile.subjectTagValue, profile.id).toBeUndefined()
      expect(profile.aggregate, profile.id).toBe('sum')
      expect(profile.metrics, profile.id).toEqual([expect.objectContaining({ name: 'rank', contribution: EXACTLY_ONE.rank })])
      expect(profile.minDistinctSigners, profile.id).toBe(3)
      expect(profile.maxAgeSeconds, profile.id).toBe(300)
      expect(validateUseCaseProfileDefinition(profile), profile.id).toEqual({ valid: true, errors: [], warnings: [] })
    }
  })

  it('publish a count equal to the distinct signers, from a ring larger than the turnout', () => {
    for (const [event, profile] of EXAMPLES) {
      const proof = verifyProof(event, { requireProofVersion: 'v2', requireAggregate: 'sum', contributionBounds: EXACTLY_ONE })

      expect(proof.valid, `${profile.id}: ${proof.errors.join('; ')}`).toBe(true)
      expect(Number(tagValue(event, 'rank')), profile.id).toBe(proof.distinctSigners)
      expect(proof.distinctSigners, profile.id).toBe(profile.minDistinctSigners)
      expect(proof.circleSize, profile.id).toBeGreaterThan(proof.distinctSigners)
      expect(event.tags.find(tag => tag[0] === 'veil-threshold'), profile.id)
        .toEqual(['veil-threshold', String(proof.distinctSigners), String(proof.circleSize)])
    }
  })

  it('turn a statement away under another statement\'s circle or subject', () => {
    for (const [event, own] of EXAMPLES) {
      for (const [other] of EXAMPLES) {
        if (other === event) continue
        const wrongCircle = verifyUnder(event, own, { acceptedCircleIds: [computeCircleId(ring(other))] })
        const wrongSubject = verifyUnder(event, own, { expectedSubject: tagValue(other, 'd') })

        expect(wrongCircle.valid, own.id).toBe(false)
        expect(codes(wrongCircle), own.id).toContain('circle.unaccepted')
        expect(wrongSubject.valid, own.id).toBe(false)
        expect(codes(wrongSubject), own.id).toContain('profile.subject_mismatch')
      }
    }
  })

  it('hold a NIP-40 expiration only where the publisher is pinned', () => {
    const now = leakAssertion.created_at
    const subject = tagValue(leakAssertion, 'd')
    const signers: Array<[number, Record<string, number>]> = [[0, { rank: 1 }], [3, { rank: 1 }], [5, { rank: 1 }]]
    const lapsed = signEvent(leakStatementSignedBy(signers, { expiration: now }), RELAY_PUBLISHER_KEY)
    const current = signEvent(leakStatementSignedBy(signers, { expiration: now + 600 }), RELAY_PUBLISHER_KEY)
    // The lapsed event's tags without its expiration tag, signed by another key
    const resigned = signEvent({
      kind: lapsed.kind,
      tags: lapsed.tags.filter(tag => tag[0] !== 'expiration'),
      content: lapsed.content,
      created_at: lapsed.created_at,
    }, OTHER_PUBLISHER_KEY)

    expect(codes(verifyUnder(lapsed, LEAK_AUTHENTICATION_PROFILE))).toContain('assertion.expired')
    expect(verifyUnder(resigned, LEAK_AUTHENTICATION_PROFILE).valid).toBe(true)

    const policy = createDeploymentPolicy(LEAK_AUTHENTICATION_PROFILE, {
      acceptedCircleIds: [LEAK_CIRCLE.circleId],
      acceptedPublishers: [lapsed.pubkey],
      expectedSubject: subject,
      now,
    })
    const pinnedLapsed = verifyDeploymentPolicy(lapsed, policy, { now })
    const pinnedResigned = verifyDeploymentPolicy(resigned, policy, { now })
    const pinnedCurrent = verifyDeploymentPolicy(current, policy, { now })

    expect(codes(pinnedLapsed)).toContain('assertion.expired')
    expect(pinnedResigned.valid).toBe(false)
    expect(codes(pinnedResigned)).toContain('event.publisher_unaccepted')
    expect(pinnedCurrent.valid, pinnedCurrent.errors.join('; ')).toBe(true)
  })

  it('refuse a signature of 0 or 2 under each statement profile', () => {
    STATEMENT_PROFILES.forEach((profile, index) => {
      const members = exampleKeys(['a', 'b', 'c', 'd', 'e'].map(letter => `${letter}${index}`))
      const circle = createTrustCircle(members.map(member => member.pub))
      const subject = `${index}f`.repeat(32)
      const signed = (last: number) => {
        const contributions = [1, 1, last].map((value, signer) => contributeEventAssertion(
          circle, subject, { rank: value }, members[signer].priv, memberIndex(circle, members[signer].pub), { proofVersion: 'v2' },
        ))
        return { ...aggregateEventContributions(circle, subject, contributions, { proofVersion: 'v2', aggregate: 'sum' }), created_at: leakAssertion.created_at }
      }

      expect(verifyUnder(signed(1), profile).valid, profile.id).toBe(true)
      for (const last of [0, 2]) {
        const verification = verifyUnder(signed(last), profile)
        expect(verification.valid, `${profile.id} with ${last}`).toBe(false)
        expect(codes(verification), `${profile.id} with ${last}`).toContain('proof.contribution_out_of_bounds')
      }
    })
  })

  it('reject the same signatures published under any aggregate but sum', () => {
    for (const aggregate of ['median', 'max', 'min', 'mean'] as const) {
      const event = leakStatementSignedBy([[0, { rank: 1 }], [3, { rank: 1 }], [5, { rank: 1 }]], { aggregate, bounded: false })

      // The same three signatures read as 1 under any of them
      expect(tagValue(event, 'rank'), aggregate).toBe('1')
      for (const profile of STATEMENT_PROFILES) {
        const verification = verifyUnder(event, profile)
        expect(verification.valid, `${profile.id} ${aggregate}`).toBe(false)
        expect(verification.errors, `${profile.id} ${aggregate}`)
          .toContain(`event[0] proof: veil-agg is "${aggregate}" but "sum" is required`)
      }
    }
  })

  it('refuse a signature of 0 or 2, and a signer who left the count out', () => {
    expect(() => leakStatementSignedBy([[0, { rank: 1 }], [3, { rank: 1 }], [5, { rank: 2 }]]))
      .toThrow('Contribution index 2')

    const heavy = leakStatementSignedBy([[0, { rank: 1 }], [3, { rank: 1 }], [5, { rank: 2 }]], { bounded: false })
    expect(verifyProof(heavy, { requireAggregate: 'sum' }).valid).toBe(true)
    expect(tagValue(heavy, 'rank')).toBe('4')
    const heavyVerification = verifyUnder(heavy, LEAK_AUTHENTICATION_PROFILE)
    expect(heavyVerification.valid).toBe(false)
    expect(codes(heavyVerification)).toContain('proof.contribution_out_of_bounds')

    const zero = leakStatementSignedBy([[0, { rank: 1 }], [3, { rank: 1 }], [5, { rank: 0 }]], { bounded: false })
    expect(verifyProof(zero, { requireAggregate: 'sum' }).distinctSigners).toBe(3)
    const zeroVerification = verifyUnder(zero, LEAK_AUTHENTICATION_PROFILE)
    expect(zeroVerification.valid).toBe(false)
    expect(codes(zeroVerification)).toContain('proof.contribution_out_of_bounds')

    const silent = leakStatementSignedBy([[0, { rank: 1 }], [3, { rank: 1 }], [5, { comment_cnt: 1 }]], { bounded: false })
    expect(verifyProof(silent, { requireAggregate: 'sum' }).distinctSigners).toBe(3)
    const silentVerification = verifyUnder(silent, LEAK_AUTHENTICATION_PROFILE)
    expect(silentVerification.valid).toBe(false)
    expect(codes(silentVerification)).toContain('proof.contribution_out_of_bounds')
  })

  it('accept one signature only where the deployment lowers the threshold to one', () => {
    const lone = leakStatementSignedBy([[3, { rank: 1 }]])
    const subject = tagValue(lone, 'd')

    const strict = verifyUnder(lone, LEAK_AUTHENTICATION_PROFILE)
    expect(strict.valid).toBe(false)
    expect(codes(strict)).toContain('proof.threshold_not_met')
    expect(verifyUnder(lone, LEAK_AUTHENTICATION_PROFILE, { minDistinctSigners: 1 }).valid).toBe(true)

    const now = lone.created_at
    const manifest = createCircleManifest({
      issuedAt: now,
      expiresAt: now + 600,
      members: ring(lone),
      name: 'Insider ring',
      profileIds: [LEAK_AUTHENTICATION_PROFILE.id],
      purpose: 'Leak authentication',
    })
    const bundleFor = (minDistinctSigners?: number) => createSignedDeploymentBundle(
      createDeploymentPolicy(LEAK_AUTHENTICATION_PROFILE, {
        circleManifests: [manifest],
        expectedSubject: subject,
        ...(minDistinctSigners === undefined ? {} : { minDistinctSigners }),
        now,
        requireNostrSignature: true,
      }),
      { expiresAt: now + 600, id: 'leak-gate', issuedAt: now, privateKey: BUNDLE_PUBLISHER_KEY },
    )
    const signed = signEvent(lone, RELAY_PUBLISHER_KEY)
    const lowered = bundleFor(1)
    const profileDefault = bundleFor()

    const accepted = verifyProductionDeployment(signed, lowered, { now, trustedPublishers: [lowered.signer] })
    expect(accepted.valid, accepted.errors.join('; ')).toBe(true)
    expect(verifyProductionDeployment(signed, profileDefault, { now, trustedPublishers: [profileDefault.signer] }).valid).toBe(false)

    // A custom profile with that threshold draws the definition warning
    expect(validateUseCaseProfileDefinition({ ...LEAK_AUTHENTICATION_PROFILE, minDistinctSigners: 1 }).warnings)
      .toContain('profile.minDistinctSigners is below 3; production deployments should justify the weaker threshold')
  })

  it('accept two confirmations only where the deployment lowers the threshold to two', () => {
    const sources = exampleKeys(['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7'])
    const circle = createTrustCircle(sources.map(member => member.pub))
    const subject = tagValue(claimAssertion, 'd')
    const contributions = [sources[1], sources[5]].map(source => contributeEventAssertion(
      circle,
      subject,
      { rank: 1 },
      source.priv,
      memberIndex(circle, source.pub),
      { proofVersion: 'v2' },
    ))
    const two = {
      ...aggregateEventContributions(circle, subject, contributions, { proofVersion: 'v2', aggregate: 'sum', contributionBounds: EXACTLY_ONE }),
      created_at: claimAssertion.created_at,
    }

    expect(verifyUnder(two, MULTI_SOURCE_CONFIRMATION_PROFILE).valid).toBe(false)
    expect(verifyUnder(two, MULTI_SOURCE_CONFIRMATION_PROFILE, { minDistinctSigners: 2 }).valid).toBe(true)
    expect(validateUseCaseProfileDefinition({ ...MULTI_SOURCE_CONFIRMATION_PROFILE, minDistinctSigners: 2 }).warnings)
      .toContain('profile.minDistinctSigners is below 3; production deployments should justify the weaker threshold')
  })

  it('give one member\'s signatures on two letters key images that differ', () => {
    const roster = exampleKeys(['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'])
    const circle = createTrustCircle(roster.map(member => member.pub))
    const sign = (letter: string) => contributeEventAssertion(
      circle,
      letter,
      { rank: 1 },
      roster[4].priv,
      memberIndex(circle, roster[4].pub),
      { proofVersion: 'v2' },
    ).keyImage

    expect(sign('b1'.repeat(32))).not.toBe(sign('b6'.repeat(32)))
    expect(sign('b1'.repeat(32))).toBe(sign('b1'.repeat(32)))
  })

  it('match each ring key\'s key image to its signature in the event', () => {
    const subject = tagValue(leakAssertion, 'd')
    const electionId = electionIdV2(LEAK_CIRCLE.circleId, subject, {
      kind: NIP85_KINDS.EVENT,
      subjectTag: 'e',
      subjectTagValue: subject,
    })
    const signedIn = (event: EventTemplate) => LEAK_RING.map(member =>
      keyImages(event).has(computeKeyImage(member.priv, member.pub, electionId)))

    // The example's signers are the first, fourth and sixth keys it lists
    expect(signedIn(leakAssertion)).toEqual([true, false, false, true, false, true])

    // At full turnout the threshold tag names the ring size, and every key has signed
    const full = leakStatementSignedBy(LEAK_RING.map((_member, index) => [index, { rank: 1 }]))
    expect(full.tags.find(tag => tag[0] === 'veil-threshold')).toEqual(['veil-threshold', '6', '6'])
    expect(signedIn(full)).toEqual([true, true, true, true, true, true])
  })

  it('publish each contribution\'s key image with its signature', () => {
    const contributions = leakContributions([[0, { rank: 1 }], [3, { rank: 1 }], [5, { rank: 1 }]])
    const event = aggregateEventContributions(LEAK_CIRCLE, tagValue(leakAssertion, 'd'), contributions, {
      proofVersion: 'v2',
      aggregate: 'sum',
      contributionBounds: EXACTLY_ONE,
    })

    expect(contributions.map(contribution => keyImages(event).has(contribution.keyImage))).toEqual([true, true, true])
  })
})
