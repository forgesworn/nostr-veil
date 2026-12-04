import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { useCaseResults } from '../../examples/use-cases/_all.js'
import { defaultMembers, keys, memberIndex } from '../../examples/use-cases/_shared.js'
import type { ExampleKey } from '../../examples/use-cases/_shared.js'
import { assertion as sightingAssertion } from '../../examples/use-cases/censorship-outage-sightings.js'
import { assertion as productAssertion } from '../../examples/use-cases/counterfeit-product-safety-reports.js'
import { assertion as hazardAssertion } from '../../examples/use-cases/hazard-near-miss-reports.js'
import { assertion as misconductAssertion } from '../../examples/use-cases/misconduct-reports-threshold.js'
import { assertion as payeeAssertion } from '../../examples/use-cases/scam-payee-flags.js'
import {
  CENSORSHIP_OUTAGE_SIGHTINGS_PROFILE,
  COUNTERFEIT_PRODUCT_SAFETY_REPORTS_PROFILE,
  HAZARD_NEAR_MISS_REPORTS_PROFILE,
  MISCONDUCT_REPORTS_THRESHOLD_PROFILE,
  NIP05_DOMAIN_SERVICE_PROVIDER_TRUST_PROFILE,
  NIP85_KINDS,
  SCAM_PAYEE_FLAGS_PROFILE,
  USE_CASE_PROFILES,
  aggregateContributions,
  aggregateIdentifierContributions,
  computeCircleId,
  contributeAssertion,
  contributeIdentifierAssertion,
  createTrustCircle,
  verifyProof,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { EventTemplate, UseCaseProfile, VerifyUseCaseProfileOptions } from '../../src/index.js'

const NOW = misconductAssertion.created_at
const circle = createTrustCircle(defaultMembers.map(member => member.pub))
const oneFlag = { min: 1, max: 1, integer: true, required: true }

const IDENTIFIER_FLAGS = [
  [payeeAssertion, SCAM_PAYEE_FLAGS_PROFILE],
  [hazardAssertion, HAZARD_NEAR_MISS_REPORTS_PROFILE],
  [productAssertion, COUNTERFEIT_PRODUCT_SAFETY_REPORTS_PROFILE],
  [sightingAssertion, CENSORSHIP_OUTAGE_SIGHTINGS_PROFILE],
] as const

function tagValue(event: EventTemplate, name: string): string {
  const value = event.tags.find(tag => tag[0] === name)?.[1]
  if (value === undefined) throw new Error(`missing ${name} tag`)
  return value
}

function namespaceOf(profile: UseCaseProfile): string {
  if (profile.subjectTagValue === undefined) throw new Error(`${profile.id} has no k namespace`)
  return profile.subjectTagValue
}

function ring(event: EventTemplate): string[] {
  const members = event.tags.find(tag => tag[0] === 'veil-ring')?.slice(1)
  if (members === undefined) throw new Error('missing veil-ring tag')
  return members
}

function keyImages(event: EventTemplate): string[] {
  return event.tags.filter(tag => tag[0] === 'veil-sig').map(tag => tag[2]).sort()
}

function withTag(event: EventTemplate, name: string, value: string): EventTemplate {
  return { ...event, tags: event.tags.map(tag => (tag[0] === name ? [name, value] : [...tag])) }
}

function verifyUnder(event: EventTemplate, profile: UseCaseProfile, options: VerifyUseCaseProfileOptions = {}) {
  return verifyUseCaseProfile(event, profile, {
    acceptedCircleIds: [computeCircleId(ring(event))],
    now: event.created_at ?? 0,
    ...options,
  })
}

/**
 * The example circle's members each contribute the given metrics about an
 * identifier, aggregated without contribution bounds, so the profile is what
 * checks them.
 */
function identifierEvent(
  subject: string,
  kTag: string,
  metrics: Array<Record<string, number>>,
  aggregate: 'sum' | 'median',
): EventTemplate {
  const contributions = defaultMembers.map((member, index) =>
    contributeIdentifierAssertion(
      circle,
      subject,
      kTag,
      metrics[index],
      member.priv,
      memberIndex(circle, member.pub),
      { proofVersion: 'v2' },
    ),
  )
  return {
    ...aggregateIdentifierContributions(circle, subject, kTag, contributions, { proofVersion: 'v2', aggregate }),
    created_at: NOW,
  }
}

function exampleKey(byte: string): ExampleKey {
  const priv = byte.repeat(32)
  return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
}

/** The tests that run every identifier example under every identifier profile grow with the atlas. */
const EVERY_IDENTIFIER_TIMEOUT = Math.max(60_000, USE_CASE_PROFILES.length * 1_500)

describe('flag profile settings', () => {
  it('pins the kind, k, subject formats, aggregate, bounds, threshold and freshness window of each flag profile', () => {
    const pinned = [
      [MISCONDUCT_REPORTS_THRESHOLD_PROFILE, NIP85_KINDS.USER, undefined, ['pubkey'], 'sum', 'reports_cnt_recd', oneFlag],
      [SCAM_PAYEE_FLAGS_PROFILE, NIP85_KINDS.IDENTIFIER, '9734', ['lnurlp'], 'sum', 'reaction_cnt', oneFlag],
      [HAZARD_NEAR_MISS_REPORTS_PROFILE, NIP85_KINDS.IDENTIFIER, '1984', ['identifier'], 'median', 'rank', { min: 0, max: 75, integer: true, required: true }],
      [COUNTERFEIT_PRODUCT_SAFETY_REPORTS_PROFILE, NIP85_KINDS.IDENTIFIER, 'web', ['identifier'], 'sum', 'reaction_cnt', oneFlag],
      [CENSORSHIP_OUTAGE_SIGHTINGS_PROFILE, NIP85_KINDS.IDENTIFIER, '30166', ['identifier'], 'sum', 'reaction_cnt', oneFlag],
    ] as const

    for (const [profile, kind, namespace, formats, aggregate, metric, bound] of pinned) {
      expect(profile.kind, profile.id).toBe(kind)
      expect(profile.subjectTagValue, profile.id).toBe(namespace)
      expect(profile.subjectFormats, profile.id).toEqual(formats)
      expect(profile.aggregate, profile.id).toBe(aggregate)
      expect(profile.metrics.map(entry => [entry.name, entry.contribution]), profile.id).toEqual([[metric, bound]])
      expect(profile.minDistinctSigners, profile.id).toBe(3)
      expect(profile.maxAgeSeconds, profile.id).toBe(300)
    }
  })

  it('publishes each flag example from a ring larger than its count', () => {
    for (const event of [misconductAssertion, ...IDENTIFIER_FLAGS.map(([example]) => example)]) {
      const threshold = event.tags.find(tag => tag[0] === 'veil-threshold')
      if (threshold === undefined) throw new Error('missing veil-threshold tag')

      expect(Number(threshold[2])).toBe(ring(event).length)
      expect(Number(threshold[1])).toBeLessThan(ring(event).length)
    }
  })
})

describe('flag profile namespaces', () => {
  it('gives each flag identifier profile a k that no other built-in profile uses', () => {
    const namespaces = USE_CASE_PROFILES
      .filter(profile => profile.kind === NIP85_KINDS.IDENTIFIER)
      .map(profile => profile.subjectTagValue)

    for (const [, profile] of IDENTIFIER_FLAGS) {
      expect(namespaces.filter(value => value === namespaceOf(profile)), profile.id).toHaveLength(1)
    }
  })

  it('accepts each flag example under its own profile and no other identifier profile', { timeout: EVERY_IDENTIFIER_TIMEOUT }, () => {
    const identifierProfiles = USE_CASE_PROFILES.filter(profile => profile.kind === NIP85_KINDS.IDENTIFIER)

    for (const [event, own] of IDENTIFIER_FLAGS) {
      for (const profile of identifierProfiles) {
        expect(verifyUnder(event, profile).valid, `${own.id} example under ${profile.id}`).toBe(profile.id === own.id)
      }
    }
  })

  it('accepts no other identifier example under a flag profile', { timeout: EVERY_IDENTIFIER_TIMEOUT }, () => {
    const flagIds = new Set<string>(IDENTIFIER_FLAGS.map(([, profile]) => profile.id))
    const others = useCaseResults.flatMap(result =>
      'assertion' in result && result.assertion.kind === NIP85_KINDS.IDENTIFIER && !flagIds.has(result.slug)
        ? [[result.slug, result.assertion] as const]
        : [],
    )
    expect(others.length).toBeGreaterThan(0)

    for (const [slug, event] of others) {
      for (const [, profile] of IDENTIFIER_FLAGS) {
        expect(verifyUnder(event, profile).valid, `${slug} example under ${profile.id}`).toBe(false)
      }
    }
  })

  it('fails the proof of a flag whose k tag differs from the one it was signed under', () => {
    const namespaces = new Set(
      USE_CASE_PROFILES
        .filter(profile => profile.kind === NIP85_KINDS.IDENTIFIER)
        .map(namespaceOf),
    )

    for (const [event, own] of IDENTIFIER_FLAGS) {
      expect(verifyProof(event, { requireProofVersion: 'v2' }).valid, own.id).toBe(true)
      for (const namespace of namespaces) {
        if (namespace === namespaceOf(own)) continue
        expect(
          verifyProof(withTag(event, 'k', namespace), { requireProofVersion: 'v2' }).valid,
          `${own.id} with k ${namespace}`,
        ).toBe(false)
      }
    }
  })

  it('keeps a scam flag and a provider trust score of the same Lightning address apart', () => {
    const payee = tagValue(payeeAssertion, 'd')
    const providerScore = identifierEvent(
      payee,
      namespaceOf(NIP05_DOMAIN_SERVICE_PROVIDER_TRUST_PROFILE),
      [{ rank: 70 }, { rank: 72 }, { rank: 74 }],
      'median',
    )

    expect(verifyUnder(providerScore, NIP05_DOMAIN_SERVICE_PROVIDER_TRUST_PROFILE, { expectedSubject: payee }).valid).toBe(true)
    expect(verifyUnder(providerScore, SCAM_PAYEE_FLAGS_PROFILE, { expectedSubject: payee }).valid).toBe(false)
    expect(verifyUnder(payeeAssertion, NIP05_DOMAIN_SERVICE_PROVIDER_TRUST_PROFILE, { expectedSubject: payee }).valid).toBe(false)

    // The same members scoring and flagging one address leave unrelated key images
    expect(keyImages(providerScore).some(image => keyImages(payeeAssertion).includes(image))).toBe(false)
  })

  it('needs the expected subject pinned where the identifier format accepts any string', () => {
    const others = [
      [HAZARD_NEAR_MISS_REPORTS_PROFILE, hazardAssertion, 'hazard:plant.example.com:loading-bay-2:2026-04', [{ rank: 25 }, { rank: 25 }, { rank: 50 }], 'median'],
      [COUNTERFEIT_PRODUCT_SAFETY_REPORTS_PROFILE, productAssertion, 'https://id.gs1.org/01/09506000134352/10/XYZ999', [{ reaction_cnt: 1 }, { reaction_cnt: 1 }, { reaction_cnt: 1 }], 'sum'],
      [CENSORSHIP_OUTAGE_SIGHTINGS_PROFILE, sightingAssertion, 'unreachable:2026-05-04:as64500:relay:wss://relay.example.com', [{ reaction_cnt: 1 }, { reaction_cnt: 1 }, { reaction_cnt: 1 }], 'sum'],
    ] as const

    for (const [profile, example, subject, metrics, aggregate] of others) {
      const other = identifierEvent(subject, namespaceOf(profile), [...metrics], aggregate)

      expect(verifyUnder(other, profile).valid, profile.id).toBe(true)
      expect(verifyUnder(other, profile, { expectedSubject: tagValue(example, 'd') }).valid, profile.id).toBe(false)
    }
  })

  it('signs the month or the day with each report, so a changed d tag fails the proof', () => {
    const lastMonth = withTag(hazardAssertion, 'd', 'hazard:plant.example.com:loading-bay-2:2026-04')
    const yesterday = withTag(sightingAssertion, 'd', 'unreachable:2026-05-04:as64500:relay:wss://relay.example.com')

    expect(verifyProof(lastMonth, { requireProofVersion: 'v2' }).valid).toBe(false)
    expect(verifyProof(yesterday, { requireProofVersion: 'v2' }).valid).toBe(false)
  })
})

describe('misconduct reports', () => {
  const subject = tagValue(misconductAssertion, 'd')

  /** The example circle's members each give reports_cnt_recd 1 about the subject, aggregated as asked. */
  function aggregatedReports(aggregate: 'sum' | 'median' | 'max' | 'min' | 'mean', extra: Record<string, number> = {}): EventTemplate {
    const contributions = defaultMembers.map((member, index) =>
      contributeAssertion(
        circle,
        subject,
        { reports_cnt_recd: 1, ...(extra.rank === undefined ? {} : { rank: extra.rank + index }) },
        member.priv,
        memberIndex(circle, member.pub),
        { proofVersion: 'v2' },
      ),
    )
    return { ...aggregateContributions(circle, subject, contributions, { proofVersion: 'v2', aggregate }), created_at: NOW }
  }

  it('rejects the same reports published under any aggregate but sum', () => {
    expect(verifyUnder(aggregatedReports('sum'), MISCONDUCT_REPORTS_THRESHOLD_PROFILE).valid).toBe(true)

    for (const aggregate of ['median', 'max', 'min', 'mean'] as const) {
      const verification = verifyUnder(aggregatedReports(aggregate), MISCONDUCT_REPORTS_THRESHOLD_PROFILE)
      expect(verification.valid, aggregate).toBe(false)
      expect(verification.errors, aggregate).toEqual([`event[0] proof: veil-agg is "${aggregate}" but "sum" is required`])
    }
  })

  it('needs one more report when the person reported is in the ring', () => {
    // A roster of five that includes the person reported
    const extra = exampleKey('bb')
    const person = keys[3]
    const roster = createTrustCircle([...keys, extra].map(member => member.pub))
    const reporters = [keys[0], keys[1], keys[2], extra]
    const reportsFrom = (members: ExampleKey[]): EventTemplate => {
      const contributions = members.map(member =>
        contributeAssertion(
          roster,
          person.pub,
          { reports_cnt_recd: 1 },
          member.priv,
          memberIndex(roster, member.pub),
          { proofVersion: 'v2' },
        ),
      )
      return {
        ...aggregateContributions(roster, person.pub, contributions, {
          proofVersion: 'v2',
          aggregate: 'sum',
          contributionBounds: { reports_cnt_recd: oneFlag },
        }),
        created_at: NOW,
      }
    }

    const three = verifyUnder(reportsFrom(reporters.slice(0, 3)), MISCONDUCT_REPORTS_THRESHOLD_PROFILE)
    expect(three.valid).toBe(false)
    expect(three.errors.join('; ')).toContain('once one is set aside, as the subject is a ring member')

    expect(verifyUnder(reportsFrom(reporters), MISCONDUCT_REPORTS_THRESHOLD_PROFILE).valid).toBe(true)
  })
})

describe('a flag counts only as raised', () => {
  const payee = tagValue(payeeAssertion, 'd')
  const payeeNamespace = namespaceOf(SCAM_PAYEE_FLAGS_PROFILE)

  it('refuses to aggregate a flag of 0 or 2, or one that leaves the metric out', () => {
    for (const odd of [{ reaction_cnt: 0 }, { reaction_cnt: 2 }, { rank: 50 }]) {
      const contributions = defaultMembers.map((member, index) =>
        contributeIdentifierAssertion(
          circle,
          payee,
          payeeNamespace,
          index === 2 ? odd : { reaction_cnt: 1 },
          member.priv,
          memberIndex(circle, member.pub),
          { proofVersion: 'v2' },
        ),
      )

      expect(() => aggregateIdentifierContributions(circle, payee, payeeNamespace, contributions, {
        proofVersion: 'v2',
        aggregate: 'sum',
        contributionBounds: { reaction_cnt: oneFlag },
      }), JSON.stringify(odd)).toThrow(/contribution/)
    }
  })

  it('rejects a count that a member who raised nothing helped to reach', () => {
    // Without bounds, a 0 is a sound proof: three signers, two flags
    const padded = identifierEvent(payee, payeeNamespace, [{ reaction_cnt: 1 }, { reaction_cnt: 1 }, { reaction_cnt: 0 }], 'sum')
    expect(verifyProof(padded, { requireProofVersion: 'v2', requireAggregate: 'sum' }).valid).toBe(true)

    const result = verifyUnder(padded, SCAM_PAYEE_FLAGS_PROFILE)
    expect(result.valid).toBe(false)
    expect(result.issues?.map(issue => issue.code)).toContain('proof.contribution_out_of_bounds')
  })

  it('rejects a hazard report that reads as no hazard', () => {
    const entry = tagValue(hazardAssertion, 'd')
    const padded = identifierEvent(entry, namespaceOf(HAZARD_NEAR_MISS_REPORTS_PROFILE), [{ rank: 25 }, { rank: 25 }, { rank: 100 }], 'median')
    expect(verifyProof(padded, { requireProofVersion: 'v2', requireAggregate: 'median' }).valid).toBe(true)

    const result = verifyUnder(padded, HAZARD_NEAR_MISS_REPORTS_PROFILE)
    expect(result.valid).toBe(false)
    expect(result.issues?.map(issue => issue.code)).toContain('proof.contribution_out_of_bounds')
  })
})
