import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { describe, expect, it } from 'vitest'
import { assertion as listingAssertion } from '../../examples/use-cases/classified-listing-review.js'
import { assertion as clientAssertion } from '../../examples/use-cases/job-bounty-client-reputation.js'
import { assertion as communityAssertion } from '../../examples/use-cases/moderated-community-review.js'
import { assertion as proposalAssertion, proposalPatch } from '../../examples/use-cases/protocol-proposal-review.js'
import { assertion as wikiAssertion } from '../../examples/use-cases/wiki-entry-fork-review.js'
import {
  CLASSIFIED_LISTING_REVIEW_PROFILE,
  JOB_BOUNTY_CLIENT_REPUTATION_PROFILE,
  MODERATED_COMMUNITY_REVIEW_PROFILE,
  PROTOCOL_PROPOSAL_REVIEW_PROFILE,
  WIKI_ENTRY_FORK_REVIEW_PROFILE,
  aggregateContributions,
  canonicalAddressSubject,
  computeCircleId,
  computeEventId,
  contributeAssertion,
  createTrustCircle,
  getUseCaseProfile,
  validateUseCaseProfileDefinition,
  verifyProof,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { EventTemplate, UseCaseProfile, VerifyUseCaseProfileOptions } from '../../src/index.js'

const SCORE = [{ name: 'rank', direction: 'higher-is-better', contribution: null }]

// What a verifier relies on, for each profile added with the Nostr-native
// subject use cases. Changing any of these changes what a published proof
// means to the profile, so it should fail here first.
const SETTINGS = [
  { id: 'classified-listing-review', kind: 30384, subjectTag: 'a', subjectTagValue: null, subjectFormats: ['address'], aggregate: 'median', metrics: SCORE },
  { id: 'job-bounty-client-reputation', kind: 30382, subjectTag: 'p', subjectTagValue: null, subjectFormats: ['pubkey'], aggregate: 'median', metrics: SCORE },
  { id: 'moderated-community-review', kind: 30384, subjectTag: 'a', subjectTagValue: null, subjectFormats: ['address'], aggregate: 'median', metrics: SCORE },
  { id: 'wiki-entry-fork-review', kind: 30384, subjectTag: 'a', subjectTagValue: null, subjectFormats: ['address'], aggregate: 'median', metrics: SCORE },
  { id: 'protocol-proposal-review', kind: 30383, subjectTag: 'e', subjectTagValue: null, subjectFormats: ['event'], aggregate: 'median', metrics: SCORE },
]

const EXAMPLES: Array<{ id: string, event: EventTemplate, profile: UseCaseProfile }> = [
  { id: 'classified-listing-review', event: listingAssertion, profile: CLASSIFIED_LISTING_REVIEW_PROFILE },
  { id: 'job-bounty-client-reputation', event: clientAssertion, profile: JOB_BOUNTY_CLIENT_REPUTATION_PROFILE },
  { id: 'moderated-community-review', event: communityAssertion, profile: MODERATED_COMMUNITY_REVIEW_PROFILE },
  { id: 'wiki-entry-fork-review', event: wikiAssertion, profile: WIKI_ENTRY_FORK_REVIEW_PROFILE },
  { id: 'protocol-proposal-review', event: proposalAssertion, profile: PROTOCOL_PROPOSAL_REVIEW_PROFILE },
]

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

function verifyUnder(event: EventTemplate, profile: UseCaseProfile, options: VerifyUseCaseProfileOptions = {}) {
  return verifyUseCaseProfile(event, profile, {
    acceptedCircleIds: [computeCircleId(ring(event))],
    now: event.created_at ?? 0,
    expectedSubject: tagValue(event, 'd'),
    ...options,
  })
}

function key(byte: string): { priv: string, pub: string } {
  const priv = byte.repeat(32)
  return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
}

describe('Nostr-native subject profiles', () => {
  it.each(SETTINGS)('$id keeps its kind, subject tag, k, subject formats, aggregate and metrics', expected => {
    const profile = getUseCaseProfile(expected.id)
    if (profile === undefined) throw new Error(`no profile ${expected.id}`)

    expect({
      id: profile.id,
      kind: profile.kind,
      subjectTag: profile.subjectTag,
      subjectTagValue: profile.subjectTagValue ?? null,
      subjectFormats: profile.subjectFormats,
      aggregate: profile.aggregate,
      metrics: profile.metrics.map(({ name, direction, contribution }) => ({ name, direction, contribution: contribution ?? null })),
    }).toStrictEqual(expected)
  })

  it.each(SETTINGS)('$id asks for proof v2, three signers and a 300-second window', ({ id }) => {
    const profile = getUseCaseProfile(id)

    expect([profile?.status, profile?.proofVersion, profile?.minDistinctSigners, profile?.maxAgeSeconds])
      .toStrictEqual(['supported', 'v2', 3, 300])
  })

  it.each(SETTINGS)('$id passes the definition check with no warnings', ({ id }) => {
    const profile = getUseCaseProfile(id)
    if (profile === undefined) throw new Error(`no profile ${id}`)

    expect(validateUseCaseProfileDefinition(profile)).toStrictEqual({ valid: true, errors: [], warnings: [] })
  })

  it.each([
    ['classified-listing-review', 'Markets', true],
    ['job-bounty-client-reputation', 'Markets', true],
    ['moderated-community-review', 'Governance', false],
    ['wiki-entry-fork-review', 'Content', true],
    ['protocol-proposal-review', 'Governance', true],
  ] as const)('%s sits in the %s group and carries the circle controls', (id, group, publicRing) => {
    const profile = getUseCaseProfile(id)
    const controls = profile?.requiredControls ?? []
    const ownCircle = {
      risk: 'A proof does not say which profile it was made for, so the circle gives it its meaning.',
      control: 'Give the circle member keys that no other circle uses, such as per-circle keys derived with nsec-tree, and publish under a key used for this profile only, named in acceptedPublishers.',
    }
    const publicRingControl = {
      risk: 'The ring is public, so a score from every member shows who took part, and a collector who sees each sender learns who gave each score.',
      control: 'Keep the ring well above the threshold, and collect scores over a channel that does not show the sender.',
    }

    expect(profile?.group).toBe(group)
    expect(controls).toContainEqual(ownCircle)
    expect(controls.some(control => control.risk === publicRingControl.risk && control.control === publicRingControl.control)).toBe(publicRing)
  })
})

describe('Nostr-native subject examples', () => {
  it.each(EXAMPLES)('the $id example verifies under its own profile', ({ event, profile }) => {
    const verification = verifyUnder(event, profile)

    expect(verification.errors).toStrictEqual([])
    expect(verification.valid).toBe(true)
  })

  it.each(EXAMPLES)('the $id example has three signers from a ring of five', ({ event }) => {
    const proof = verifyProof(event, { requireProofVersion: 'v2', requireAggregate: 'median' })

    expect(proof.valid, proof.errors.join('; ')).toBe(true)
    expect([proof.distinctSigners, proof.circleSize]).toStrictEqual([3, 5])
    expect(proof.distinctSigners).toBeLessThan(proof.circleSize)
    expect(event.tags.find(tag => tag[0] === 'veil-threshold')).toStrictEqual(['veil-threshold', '3', '5'])
  })

  it('keeps the key behind each example subject out of its ring', () => {
    const addressAuthor = (event: EventTemplate) => tagValue(event, 'd').split(':')[1]
    const keysBehindSubjects: Array<[EventTemplate, string]> = [
      [listingAssertion, addressAuthor(listingAssertion)],
      [communityAssertion, addressAuthor(communityAssertion)],
      [wikiAssertion, addressAuthor(wikiAssertion)],
      [clientAssertion, tagValue(clientAssertion, 'd')],
      [proposalAssertion, proposalPatch.pubkey],
    ]

    for (const [event, keyBehindSubject] of keysBehindSubjects) {
      expect(keyBehindSubject).toMatch(/^[0-9a-f]{64}$/)
      expect(ring(event)).not.toContain(keyBehindSubject)
    }
    expect(verifyProof(clientAssertion, { requireProofVersion: 'v2', requireAggregate: 'median' }).subjectInRing).toBe(false)
  })

  it('names each addressable subject by the kind its page scores', () => {
    expect(tagValue(listingAssertion, 'd')).toMatch(/^30402:[0-9a-f]{64}:/)
    expect(tagValue(communityAssertion, 'd')).toMatch(/^34550:[0-9a-f]{64}:/)
    expect(tagValue(wikiAssertion, 'd')).toMatch(/^30818:[0-9a-f]{64}:/)
    for (const event of [listingAssertion, communityAssertion, wikiAssertion]) {
      expect(tagValue(event, 'a')).toBe(tagValue(event, 'd'))
    }
  })

  it('scores the event id of a kind 1617 patch sent to a repository announcement', () => {
    expect(proposalPatch.kind).toBe(1617)
    expect(proposalPatch.tags.find(tag => tag[0] === 'a')?.[1]).toMatch(/^30617:[0-9a-f]{64}:/)
    expect(tagValue(proposalAssertion, 'd')).toBe(computeEventId(proposalPatch))
    expect(tagValue(proposalAssertion, 'e')).toBe(tagValue(proposalAssertion, 'd'))
  })

  it('turns an example away when the verifier expects another address of the same kind', () => {
    const [kind, , dTag] = tagValue(listingAssertion, 'd').split(':')
    const otherListing = canonicalAddressSubject(kind, key('99').pub, dTag)

    const verification = verifyUnder(listingAssertion, CLASSIFIED_LISTING_REVIEW_PROFILE, { expectedSubject: otherListing })

    expect(verification.valid).toBe(false)
    expect((verification.issues ?? []).map(issue => issue.code)).toContain('profile.subject_mismatch')
  })
})

describe('subject spellings the pages describe', () => {
  it('canonicalAddressSubject lower-cases the pubkey and trims the d tag without changing its case', () => {
    const author = key('99').pub

    expect(canonicalAddressSubject(30818, author.toUpperCase(), ' Bitcoin ')).toBe(`30818:${author}:Bitcoin`)
    expect(canonicalAddressSubject(30818, author, 'Bitcoin')).not.toBe(canonicalAddressSubject(30818, author, 'bitcoin'))
  })
})

describe('a client who is a member of the freelancer circle', () => {
  const client = key('a1')
  const others = ['a2', 'a3', 'a4', 'a5'].map(key)
  const circle = createTrustCircle([client, ...others].map(member => member.pub))

  function scoredBy(signers: Array<{ priv: string, pub: string }>): EventTemplate {
    const contributions = signers.map(member => contributeAssertion(
      circle,
      client.pub,
      { rank: 100 },
      member.priv,
      circle.members.indexOf(member.pub),
      { proofVersion: 'v2' },
    ))
    return { ...aggregateContributions(circle, client.pub, contributions, { proofVersion: 'v2' }), created_at: 1_778_000_000 }
  }

  it('needs one signer more than the threshold, as one signature is set aside', () => {
    const three = verifyUnder(scoredBy(others.slice(0, 3)), JOB_BOUNTY_CLIENT_REPUTATION_PROFILE)
    const four = verifyUnder(scoredBy(others), JOB_BOUNTY_CLIENT_REPUTATION_PROFILE)

    expect(three.valid).toBe(false)
    expect(three.errors.join('; ')).toContain('once one is set aside')
    expect(four.errors).toStrictEqual([])
    expect(four.valid).toBe(true)
  })
})
