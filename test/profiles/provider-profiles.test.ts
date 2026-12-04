import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { describe, expect, it } from 'vitest'
import { assertion as exchangeAssertion } from '../../examples/use-cases/exchange-custodian-review.js'
import { assertion as funderAssertion } from '../../examples/use-cases/funder-grant-programme-review.js'
import { assertion as providerAssertion } from '../../examples/use-cases/hardware-hosting-vpn-provider-review.js'
import { assertion as paperAssertion } from '../../examples/use-cases/research-paper-review.js'
import { assertion as venueAssertion } from '../../examples/use-cases/venue-safety-access-review.js'
import {
  EXCHANGE_CUSTODIAN_REVIEW_PROFILE,
  FUNDER_GRANT_PROGRAMME_REVIEW_PROFILE,
  HARDWARE_HOSTING_VPN_PROVIDER_REVIEW_PROFILE,
  RESEARCH_PAPER_REVIEW_PROFILE,
  VENUE_SAFETY_ACCESS_REVIEW_PROFILE,
  aggregateIdentifierContributions,
  canonicalDoiSubject,
  canonicalDomainSubject,
  canonicalGeoSubject,
  computeCircleId,
  contributeIdentifierAssertion,
  createDeploymentPolicy,
  createTrustCircle,
  getUseCaseProfile,
  signEvent,
  subjectMatchesFormat,
  validateUseCaseProfileDefinition,
  verifyDeploymentPolicy,
  verifyProof,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type {
  ContributionBounds,
  CreateDeploymentPolicyOptions,
  EventTemplate,
  UseCaseProfile,
  VerifyUseCaseProfileOptions,
} from '../../src/index.js'

const SCORE = [{ name: 'rank', direction: 'higher-is-better', contribution: { min: 0, max: 100, integer: true, required: true } }]
const GROUP = 'Providers, places, and papers'

// What a verifier relies on, for each profile added with the providers, places
// and papers use cases. Changing any of these changes what a published proof
// means to the profile, so it should fail here first.
const SETTINGS = [
  { id: 'exchange-custodian-review', kind: 30385, subjectTag: 'k', subjectTagValue: '40006', subjectFormats: ['domain'], aggregate: 'median', metrics: SCORE, group: GROUP },
  { id: 'hardware-hosting-vpn-provider-review', kind: 30385, subjectTag: 'k', subjectTagValue: '40007', subjectFormats: ['domain'], aggregate: 'median', metrics: SCORE, group: GROUP },
  { id: 'funder-grant-programme-review', kind: 30385, subjectTag: 'k', subjectTagValue: '40008', subjectFormats: ['domain'], aggregate: 'median', metrics: SCORE, group: GROUP },
  { id: 'venue-safety-access-review', kind: 30385, subjectTag: 'k', subjectTagValue: 'geo', subjectFormats: ['geo'], aggregate: 'median', metrics: SCORE, group: GROUP },
  { id: 'research-paper-review', kind: 30385, subjectTag: 'k', subjectTagValue: 'doi', subjectFormats: ['doi'], aggregate: 'median', metrics: SCORE, group: GROUP },
]

const EXAMPLES: Array<{ id: string, event: EventTemplate, profile: UseCaseProfile }> = [
  { id: 'exchange-custodian-review', event: exchangeAssertion, profile: EXCHANGE_CUSTODIAN_REVIEW_PROFILE },
  { id: 'hardware-hosting-vpn-provider-review', event: providerAssertion, profile: HARDWARE_HOSTING_VPN_PROVIDER_REVIEW_PROFILE },
  { id: 'funder-grant-programme-review', event: funderAssertion, profile: FUNDER_GRANT_PROGRAMME_REVIEW_PROFILE },
  { id: 'venue-safety-access-review', event: venueAssertion, profile: VENUE_SAFETY_ACCESS_REVIEW_PROFILE },
  { id: 'research-paper-review', event: paperAssertion, profile: RESEARCH_PAPER_REVIEW_PROFILE },
]

// The controls these five profiles share, word for word, added with them
const SHARED_CONTROLS = [
  {
    risk: 'A score names an organisation, a venue, or a paper, can read as an accusation against whoever runs or wrote it, and is personal data where that is an identifiable person, such as a sole trader or an author.',
    control: 'Present the score as the circle\'s opinion, not a finding. Keep the evidence behind it and any appeal in a governed process, publish on public relays only where that process decides to, and give whoever runs or wrote the subject a route to respond.',
  },
  {
    risk: 'A ring formed from those who dealt with one subject shows that each of its members did: that they trade on a platform, use a provider, applied to a funder, go to a venue, or read a paper.',
    control: 'Form the ring from a wider group that scores many subjects, such as a whole guild, panel, association, or society, say what membership of that group shows, and have each member score only the subjects they dealt with.',
  },
  {
    risk: 'A ring key is a receipt: it shows whether its holder scored and what they gave, so whoever is scored, or anyone else with power over the members, can press each of them to show theirs. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
    control: 'Have each member score with a fresh random key for each round, not one derived from a key they keep, and destroy it once the scores are collected. Destroying keys protects those who scored only while those who did not destroy theirs too, as a member who keeps one can clear themselves and narrow down the rest. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a ring key as retaliation.',
  },
  {
    risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or a rank between the steps such as 37, can single out its author, and shows whoever told a member which value to give whether they gave it.',
    control: 'Refuse a contribution that carries any metric but rank, or any rank but 0, 50, or 100, when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
  },
]

// Controls the five profiles take from the people in roles profiles, word for word
const REUSED_CONTROLS = [
  {
    risk: 'Under the profile\'s 300-second window a score goes stale five minutes after its created_at, and a NIP-40 expiration bounds its life only while the publisher is pinned, as the circle does not sign the tag.',
    control: 'Raise maxAgeSeconds in the deployment policy to how long a score should stand, and name the publisher in acceptedPublishers so that an expiration it sets holds.',
  },
  {
    risk: 'The ring is public, so a score from every member shows who took part, and a collector who sees each sender learns who gave each score.',
    control: 'Keep the ring well above the threshold, and collect scores over a channel that does not show the sender.',
  },
  {
    risk: 'A proof does not say which profile it was made for, so the circle gives it its meaning.',
    control: 'Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in acceptedPublishers.',
  },
]

// The controls each profile holds alone, word for word, and how many controls it holds in all
const SPECIFIC_CONTROLS: Array<{ id: string, total: number, controls: Array<{ risk: string, control: string }> }> = [
  {
    id: 'exchange-custodian-review',
    total: 14,
    controls: [
      {
        risk: 'A platform knows its customers and how it dealt with each of them, so a score from the few members who trade on it points at those few, and it can match a low value to whoever it held funds back from.',
        control: 'Publish a score only once well more members have dealt with the platform than the threshold, and treat every value as visible to it: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      {
        risk: 'The subject is a domain, so the verifier cannot tell when a ring key belongs to the platform\'s owners or staff, and sets no signature aside.',
        control: 'Keep the owners and staff of a platform out of the ring that scores it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'A domain can change hands, and a platform can trade under several domains, each of which may be a separate business that holds funds under its own terms.',
        control: 'Pass canonicalDomainSubject the bare host the platform uses for its website and customer accounts, in its xn-- form where it is in another script, score each domain it trades under as a subject of its own, and check over HTTPS that the domain is still the platform\'s before acting.',
      },
    ],
  },
  {
    id: 'hardware-hosting-vpn-provider-review',
    total: 15,
    controls: [
      {
        risk: 'A provider knows its customers, and a reviewer who tested it as a customer is one of them, so a score from the few reviewers who tested it points at those few, and it can match a low value to whichever of them reported a fault to it.',
        control: 'Publish a score only once well more reviewers have tested the provider than the threshold, and treat every value as visible to it: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      {
        risk: 'One publisher\'s score of a domain replaces its last one on relays, the proof does not say which checklist the circle used, and one ring that scores a domain twice gives each member the same key image in both, which ties their two scores together.',
        control: 'Name the class of product and the checklist in the circle manifest\'s purpose before anyone scores, score each class from a ring of its own, with keys used in that ring only, and publish its scores under a publisher key of its own, named in acceptedPublishers.',
      },
      {
        risk: 'The subject is a domain, so the verifier cannot tell when a ring key belongs to the provider\'s owners or staff, or to anyone it pays, and sets no signature aside.',
        control: 'Keep the owners and staff of a provider, and anyone it pays, out of the ring that scores it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'A domain can change hands, and a provider can sell under several brands, each with a domain of its own.',
        control: 'Pass canonicalDomainSubject the bare host the provider sells under, in its xn-- form where it is in another script, score each brand\'s domain as a subject of its own, and check over HTTPS that the domain is still the provider\'s before acting.',
      },
    ],
  },
  {
    id: 'funder-grant-programme-review',
    total: 15,
    controls: [
      {
        risk: 'A funder knows who applied to it, whom it turned down, and how it dealt with each of them, and can turn a member\'s next application down, so a score from the few members who applied points at those few, and it can match a low value to an applicant it refused.',
        control: 'Collect a member\'s score only once the funder has decided the member\'s application, publish a score only once well more members have applied than the threshold, and treat every value as visible to the funder: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      {
        risk: 'One domain can run several programmes with their own criteria and terms, and a score of the domain reads as a score of all of them.',
        control: 'Score a programme on its own only where it runs on a host of its own, such as a subdomain; otherwise score the funder by the domain it runs its programmes from, and name the programmes the members applied to beside the score.',
      },
      {
        risk: 'The subject is a domain, so the verifier cannot tell when a ring key belongs to the funder\'s staff or assessors, and sets no signature aside.',
        control: 'Keep the funder\'s staff and assessors out of the ring that scores it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'A domain can change hands, and a funder can run programmes under several domains.',
        control: 'Pass canonicalDomainSubject the bare host the funder runs its programmes from, in its xn-- form where it is in another script, score each domain as a subject of its own, and check over HTTPS that the domain is still the funder\'s before acting.',
      },
    ],
  },
  {
    id: 'venue-safety-access-review',
    total: 17,
    controls: [
      {
        risk: 'A geohash locates whatever is in its cell, so a score of a private home, or of a place whose location is kept from the public, such as a refuge, would locate the people there.',
        control: 'Score only a venue open to the public whose location is already public. Never score a private home, a place whose location is kept from the public, or anywhere else a score would locate a private person.',
      },
      {
        risk: 'A score from a local group shows that its members know the place, and a venue\'s staff can know its regulars and what each of them found, so a score from the few members who go there points at those few.',
        control: 'Score only venues where being known to go there puts no member at risk, publish a score only once well more members have visited the venue than the threshold, and treat every value as visible to the venue.',
      },
      {
        risk: 'A geohash names a cell, not a venue: two venues can share a cell, and members who work out a cell from where they stand can write different ones.',
        control: 'Publish, before anyone scores, the list of venues the circle scores, each with the precision 8 cell that holds its main public entrance. Give two listed venues that share a cell the precision 9 cells that hold their entrances, and score neither by cell where precision 9 does not separate them. Members take each subject from the list, never from their own position, and the verifier pins it as the expected subject.',
      },
      {
        risk: 'One publisher\'s score of a cell replaces its last one on relays, the proof does not say which checklist the circle used, and one ring that scores a cell twice gives each member the same key image in both, which ties their two scores together.',
        control: 'Name the checklist in the circle manifest\'s purpose before anyone scores, score each checklist from a ring of its own, with keys used in that ring only, and publish its scores under a publisher key of its own, named in acceptedPublishers.',
      },
      {
        risk: 'The subject is a cell, so the verifier cannot tell when a ring key belongs to the venue\'s owners or staff, and sets no signature aside.',
        control: 'Keep the owners and staff of a venue out of the ring that scores it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'A cell stays the same when the venue in it closes, moves, or changes hands, so an old score can be read as a score of whatever is there now.',
        control: 'Name the venue beside its cell in the circle\'s list, raise maxAgeSeconds only as far as the venue is likely to stay as it was scored, and score a new venue in the cell in a new round.',
      },
    ],
  },
  {
    id: 'research-paper-review',
    total: 15,
    controls: [
      {
        risk: 'A society knows its members and an editorial board is named, and the authors of a paper can know who in their field read it and who objects to it, so a score from the few members in its field points at those few, and a senior author can act against a junior one.',
        control: 'Publish a score only once well more members have read the paper than the threshold, and treat every value as visible to the authors: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      {
        risk: 'A DOI can name every version of a work, resolving to the latest, or one version, and the verifier cannot tell which, so a score of a DOI that names every version carries to versions the members never read.',
        control: 'Score only a DOI that names one version, such as the version DOI a repository registers beside a DOI for every version, and pin it as the expected subject.',
      },
      {
        risk: 'A paper can be retracted, corrected, or replaced by a new version after it is scored, and the score does not change; one ring that scores the same DOI again gives each member the same key image both times, which ties their two scores together.',
        control: 'Check the version\'s current status with its registration agency before showing a score, show a retraction or a correction in place of the score, treat a new version as a new subject that stays unscored until the circle scores it, and score a version again only in a new round, from a new ring.',
      },
      {
        risk: 'The subject is a DOI, so the verifier cannot tell when a ring key belongs to an author or to anyone else with a conflict, and sets no signature aside.',
        control: 'Form the ring for each round from members who declare no conflict with the papers scored in it, leaving the authors out. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
    ],
  },
]

const RANK_POLICY = { rank: { required: true, min: 0, max: 100, integer: true } }
const DAY = 24 * 60 * 60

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

function createdAt(event: EventTemplate): number {
  if (event.created_at === undefined) throw new Error('missing created_at')
  return event.created_at
}

function verifyUnder(event: EventTemplate, profile: UseCaseProfile, options: VerifyUseCaseProfileOptions = {}) {
  return verifyUseCaseProfile(event, profile, {
    acceptedCircleIds: [computeCircleId(ring(event))],
    now: createdAt(event),
    expectedSubject: tagValue(event, 'd'),
    ...options,
  })
}

function key(byte: string): { priv: string, pub: string } {
  const priv = byte.repeat(32)
  return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
}

/** Members of a ring of five contribute the given metrics about a subject, under the profile's own k. */
function scoredUnder(
  profile: UseCaseProfile,
  subject: string,
  metrics: Array<Record<string, number>>,
  contributionBounds?: ContributionBounds,
  ringBytes: string[] = ['e1', 'e2', 'e3', 'e4', 'e5'],
): EventTemplate {
  const members = ringBytes.map(key)
  const circle = createTrustCircle(members.map(member => member.pub))
  const namespace = profile.subjectTagValue
  if (namespace === undefined) throw new Error(`${profile.id} has no k`)
  const contributions = members.slice(0, metrics.length).map((member, i) => contributeIdentifierAssertion(
    circle,
    subject,
    namespace,
    metrics[i],
    member.priv,
    circle.members.indexOf(member.pub),
    { proofVersion: 'v2' },
  ))
  return {
    ...aggregateIdentifierContributions(circle, subject, namespace, contributions, { proofVersion: 'v2', contributionBounds }),
    created_at: 1_778_000_000,
  }
}

/** The deployment policy each page shows, around the example's own circle and subject. */
function pagePolicy(event: EventTemplate, profile: UseCaseProfile, options: Partial<CreateDeploymentPolicyOptions> = {}) {
  return createDeploymentPolicy(profile, {
    acceptedCircleIds: [computeCircleId(ring(event))],
    expectedSubject: tagValue(event, 'd'),
    metricPolicies: RANK_POLICY,
    ...options,
  })
}

describe('providers, places, and papers profiles', () => {
  it.each(SETTINGS)('$id keeps its kind, subject tag, k, subject formats, aggregate, metrics and group', expected => {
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
      group: profile.group,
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

  it.each(SETTINGS)('$id states its rank in three coarse steps', ({ id }) => {
    const meaning = getUseCaseProfile(id)?.metrics[0]?.meaning ?? ''

    expect(meaning).toMatch(/in coarse steps because every contributed value is public: 100 [^,]+, 50 [^,]+, 0 [^,]+\.$/)
  })

  it.each(SETTINGS)('$id carries the shared controls word for word', ({ id }) => {
    const controls = getUseCaseProfile(id)?.requiredControls ?? []

    for (const control of [...SHARED_CONTROLS, ...REUSED_CONTROLS]) expect(controls).toContainEqual(control)
  })
})

describe('providers, places, and papers profile controls', () => {
  it.each(SPECIFIC_CONTROLS)('$id holds its own controls word for word, $total controls in all', ({ id, total, controls }) => {
    const held = getUseCaseProfile(id)?.requiredControls ?? []

    for (const control of controls) expect(held).toContainEqual(control)
    expect(held).toHaveLength(total)
  })
})

describe('providers, places, and papers examples', () => {
  it.each(EXAMPLES)('the $id example verifies under its own profile', ({ event, profile }) => {
    const verification = verifyUnder(event, profile)

    expect(verification.errors).toStrictEqual([])
    expect(verification.valid).toBe(true)
  })

  it.each(EXAMPLES)('the $id example has three signers from a ring of eight', ({ event }) => {
    const proof = verifyProof(event, { requireProofVersion: 'v2', requireAggregate: 'median' })

    expect(proof.valid, proof.errors.join('; ')).toBe(true)
    expect([proof.distinctSigners, proof.circleSize]).toStrictEqual([3, 8])
    expect(proof.distinctSigners).toBeLessThan(proof.circleSize)
    expect(event.tags.find(tag => tag[0] === 'veil-threshold')).toStrictEqual(['veil-threshold', '3', '8'])
  })

  it.each(EXAMPLES)('the $id example publishes rank and no other metric', ({ event }) => {
    const metrics = event.tags.map(tag => tag[0]).filter(name => !['d', 'p', 'e', 'a', 'k'].includes(name) && !name.startsWith('veil-'))

    expect(metrics).toStrictEqual(['rank'])
  })

  it.each(EXAMPLES)('the $id example publishes under its profile\'s k', ({ event, profile }) => {
    expect(tagValue(event, 'k')).toBe(profile.subjectTagValue)
  })

  it('writes each example subject as its page says', () => {
    for (const event of [exchangeAssertion, providerAssertion, funderAssertion]) {
      const subject = tagValue(event, 'd')
      expect(subject).toMatch(/^domain:[a-z0-9-]+\.example$/)
      expect(canonicalDomainSubject(subject)).toBe(subject)
    }
    const cell = tagValue(venueAssertion, 'd')
    expect(cell).toMatch(/^geo:[0-9b-hjkmnp-z]{8}$/)
    expect(canonicalGeoSubject(cell)).toBe(cell)
    const version = tagValue(paperAssertion, 'd')
    expect(version.startsWith('doi:10.88888/')).toBe(true)
    expect(canonicalDoiSubject(version)).toBe(version)
  })

  it('turns an example away when the verifier expects another subject', () => {
    const others: Array<[EventTemplate, UseCaseProfile, string]> = [
      [exchangeAssertion, EXCHANGE_CUSTODIAN_REVIEW_PROFILE, canonicalDomainSubject('other-exchange.example')],
      [providerAssertion, HARDWARE_HOSTING_VPN_PROVIDER_REVIEW_PROFILE, canonicalDomainSubject('other-provider.example')],
      [funderAssertion, FUNDER_GRANT_PROGRAMME_REVIEW_PROFILE, canonicalDomainSubject('other-funder.example')],
      [venueAssertion, VENUE_SAFETY_ACCESS_REVIEW_PROFILE, canonicalGeoSubject('1r23bn79')],
      [paperAssertion, RESEARCH_PAPER_REVIEW_PROFILE, canonicalDoiSubject('10.88888/veil-example-4k7q3')],
    ]

    for (const [event, profile, other] of others) {
      const verification = verifyUnder(event, profile, { expectedSubject: other })

      expect(verification.valid).toBe(false)
      expect((verification.issues ?? []).map(issue => issue.code)).toContain('profile.subject_mismatch')
    }
  })
})

describe('providers, places, and papers profiles count each signer\'s rank', () => {
  it.each(EXAMPLES)('the $id profile counts three signers who each gave a rank', ({ event, profile }) => {
    const verification = verifyUnder(scoredUnder(profile, tagValue(event, 'd'), [{ rank: 100 }, { rank: 50 }, { rank: 0 }]), profile)

    expect(verification.errors).toStrictEqual([])
    expect(verification.valid).toBe(true)
  })

  it.each(EXAMPLES)('the $id profile turns away a proof in which a signer gave no rank', ({ event, profile }) => {
    const verification = verifyUnder(scoredUnder(profile, tagValue(event, 'd'), [{ rank: 100 }, { rank: 100 }, {}]), profile)

    expect(verification.valid).toBe(false)
    expect(verification.errors.join('; ')).toContain('rank')
  })

  it.each(EXAMPLES)('the $id profile\'s bound checks the range, not the steps', ({ event, profile }) => {
    const verification = verifyUnder(scoredUnder(profile, tagValue(event, 'd'), [{ rank: 100 }, { rank: 37 }, { rank: 50 }]), profile)

    expect(verification.errors).toStrictEqual([])
    expect(verification.valid).toBe(true)
  })

  it.each(EXAMPLES)('aggregating under the $id profile\'s bound refuses a contribution without a rank', ({ event, profile }) => {
    const bound = profile.metrics[0]?.contribution
    if (bound === undefined) throw new Error(`${profile.id} has no bound on rank`)

    expect(() => scoredUnder(profile, tagValue(event, 'd'), [{ rank: 100 }, { rank: 100 }, {}], { rank: bound }))
      .toThrow('Contribution index 2 metric "rank" is missing, as the contribution bounds require')
  })
})

describe('the deployment policy each page shows', () => {
  const publisher = key('f1')
  const otherPublisher = key('f2')

  it.each(EXAMPLES)('the $id example passes the page\'s policy at the profile\'s threshold', ({ event, profile }) => {
    const decision = verifyDeploymentPolicy(event, pagePolicy(event, profile), { now: createdAt(event) })

    expect(decision.errors).toStrictEqual([])
    expect(decision.decision).toBe('accept')
  })

  it.each(EXAMPLES)('the $id example\'s three signers fail a policy that raises the threshold to five', ({ event, profile }) => {
    const decision = verifyDeploymentPolicy(event, pagePolicy(event, profile, { minDistinctSigners: 5 }), { now: createdAt(event) })

    expect(decision.decision).toBe('reject')
    expect(decision.errors.join('; ')).toContain('fewer than 5 distinct signers')
  })

  it.each(EXAMPLES)('the $id policy accepts the publisher it names and refuses another', ({ event, profile }) => {
    const signed = signEvent({ ...event, created_at: createdAt(event) }, publisher.priv)
    const named = verifyDeploymentPolicy(signed, pagePolicy(event, profile, { acceptedPublishers: [publisher.pub] }), { now: createdAt(event) })
    const other = verifyDeploymentPolicy(signed, pagePolicy(event, profile, { acceptedPublishers: [otherPublisher.pub] }), { now: createdAt(event) })

    expect(named.errors).toStrictEqual([])
    expect(named.decision).toBe('accept')
    expect(other.decision).toBe('reject')
    expect((other.issues ?? []).map(issue => issue.code)).toContain('event.publisher_unaccepted')
  })

  it.each(EXAMPLES)('the $id score goes stale after five minutes unless the policy raises maxAgeSeconds', ({ event, profile }) => {
    const at = createdAt(event)
    const inWindow = verifyDeploymentPolicy(event, pagePolicy(event, profile), { now: at + 300 })
    const stale = verifyDeploymentPolicy(event, pagePolicy(event, profile), { now: at + 301 })
    const raised = verifyDeploymentPolicy(event, pagePolicy(event, profile, { maxAgeSeconds: 30 * DAY }), { now: at + 29 * DAY })

    expect(inWindow.decision).toBe('accept')
    expect(stale.decision).toBe('reject')
    expect(raised.errors).toStrictEqual([])
    expect(raised.decision).toBe('accept')
  })
})

/** The key image is the third element of each veil-sig tag */
function keyImages(event: EventTemplate): string[] {
  return event.tags.filter(tag => tag[0] === 'veil-sig').map(tag => tag[2])
}

describe('a ring of its own for each class of product, checklist, or round', () => {
  it.each([
    ['hardware-hosting-vpn-provider-review', providerAssertion],
    ['venue-safety-access-review', venueAssertion],
    ['research-paper-review', paperAssertion],
  ] as const)('%s: one ring that scores a subject twice repeats each key image, and a ring of fresh keys repeats none', (id, example) => {
    const profile = getUseCaseProfile(id)
    if (profile === undefined) throw new Error(`no profile ${id}`)
    const subject = tagValue(example, 'd')
    const first = scoredUnder(profile, subject, [{ rank: 100 }, { rank: 50 }, { rank: 0 }])
    const again = scoredUnder(profile, subject, [{ rank: 0 }, { rank: 100 }, { rank: 50 }])
    const ownRing = scoredUnder(profile, subject, [{ rank: 0 }, { rank: 100 }, { rank: 50 }], undefined, ['c1', 'c2', 'c3', 'c4', 'c5'])

    expect(keyImages(again)).toStrictEqual(keyImages(first))
    expect(keyImages(ownRing).filter(image => keyImages(first).includes(image))).toStrictEqual([])
  })
})

describe('venue and paper subjects outside their format', () => {
  it('the venue profile turns away a geohash not written in lower case', () => {
    const cell = tagValue(venueAssertion, 'd')
    const upper = `geo:${cell.slice('geo:'.length).toUpperCase()}`
    const verification = verifyUnder(scoredUnder(VENUE_SAFETY_ACCESS_REVIEW_PROFILE, upper, [{ rank: 100 }, { rank: 50 }, { rank: 50 }]), VENUE_SAFETY_ACCESS_REVIEW_PROFILE)

    expect(verification.valid).toBe(false)
    expect((verification.issues ?? []).map(issue => issue.code)).toContain('profile.subject_format_invalid')
  })

  it('the paper profile turns away a DOI not written as canonicalDoiSubject writes it', () => {
    const upper = 'doi:10.88888/VEIL-EXAMPLE-4K7Q2'
    const bare = '10.88888/veil-example-4k7q2'

    for (const subject of [upper, bare]) {
      const verification = verifyUnder(scoredUnder(RESEARCH_PAPER_REVIEW_PROFILE, subject, [{ rank: 100 }, { rank: 50 }, { rank: 50 }]), RESEARCH_PAPER_REVIEW_PROFILE)

      expect(verification.valid, subject).toBe(false)
      expect((verification.issues ?? []).map(issue => issue.code), subject).toContain('profile.subject_format_invalid')
    }
  })
})

describe('canonicalDoiSubject', () => {
  it('writes a DOI name with doi: and the letters A to Z in lower case', () => {
    expect(canonicalDoiSubject('10.88888/veil-example-4k7q2')).toBe('doi:10.88888/veil-example-4k7q2')
    expect(canonicalDoiSubject('doi:10.88888/veil-example-4k7q2')).toBe('doi:10.88888/veil-example-4k7q2')
    expect(canonicalDoiSubject('DOI:10.88888/VEIL-Example-4K7Q2')).toBe('doi:10.88888/veil-example-4k7q2')
  })

  it('keeps a letter in another script as written, as the DOI Handbook folds only A to Z', () => {
    expect(canonicalDoiSubject('10.88888/ÁB.Cd')).toBe('doi:10.88888/Áb.cd')
    expect(canonicalDoiSubject('10.88888/áb.cd')).toBe('doi:10.88888/áb.cd')
    expect(canonicalDoiSubject('10.88888/K')).toBe('doi:10.88888/K')
  })

  it('keeps a registrant code with more than one group, and a suffix holding a solidus or a number sign', () => {
    expect(canonicalDoiSubject('10.88888.1/a/b#c')).toBe('doi:10.88888.1/a/b#c')
  })

  it('folds only the letters A to Z, and leaves the characters beside them in the code table as written', () => {
    expect(canonicalDoiSubject('10.1000/Z')).toBe('doi:10.1000/z')
    expect(canonicalDoiSubject('10.1000/@AZ[`az{')).toBe('doi:10.1000/@az[`az{')
  })

  it('takes a SICI suffix, with its brackets, colons, angle brackets, semicolon and number sign, as written but for its letters', () => {
    expect(canonicalDoiSubject('10.1002/(SICI)1097-4636(199709)36:3<269::AID-JBM1>3.0.CO;2-#'))
      .toBe('doi:10.1002/(sici)1097-4636(199709)36:3<269::aid-jbm1>3.0.co;2-#')
  })

  it('keeps a combining mark as written, as nothing is normalised', () => {
    const combined = canonicalDoiSubject('10.1000/e\u0301')
    const precomposed = canonicalDoiSubject('10.1000/\u00e9')

    expect(combined).toBe('doi:10.1000/e\u0301')
    expect(precomposed).toBe('doi:10.1000/\u00e9')
    expect(combined).not.toBe(precomposed)
  })

  it('keeps a percent sign that two hex digits do not follow, and refuses one they do', () => {
    expect(canonicalDoiSubject('10.1000/100%')).toBe('doi:10.1000/100%')
    expect(canonicalDoiSubject('10.1000/%zz')).toBe('doi:10.1000/%zz')
    expect(() => canonicalDoiSubject('10.1000/100%25')).toThrow('DOI must be written as its name, not percent-encoded')
  })

  it.each([
    ['empty', ''],
    ['doi: alone', 'doi:'],
    ['a URL', 'https://doi.org/10.88888/veil-example-4k7q2'],
    ['a percent-encoded name', 'doi:10.88888/%C3%A1b'],
    ['a percent-encoded solidus', '10.88888%2Fveil'],
    ['a URN', 'urn:doi:10.88888/veil'],
    ['leading whitespace', ' 10.88888/veil'],
    ['trailing whitespace', '10.88888/veil '],
    ['a space in the suffix', '10.88888/ve il'],
    ['a no-break space in the suffix', '10.88888/ve il'],
    ['a line break', '10.88888/veil\n'],
    ['no suffix', '10.88888/'],
    ['no solidus', '10.88888'],
    ['no registrant code', '10/veil'],
    ['an empty registrant code', '10./veil'],
    ['a registrant code that ends in a full stop', '10.1000./x'],
    ['an empty group in the registrant code', '10..1000/x'],
    ['another directory indicator', '11.88888/veil'],
    ['digits from another script', '１０.88888/veil'],
    ['a format character', '10.88888/ve‍il'],
    ['a lone surrogate', '10.88888/\ud800'],
    ['doi: twice', 'doi:doi:10.88888/veil'],
  ])('refuses %s', (_label, input) => {
    expect(() => canonicalDoiSubject(input)).toThrow()
  })

  it('matches the doi format only in the form it writes', () => {
    expect(subjectMatchesFormat('doi:10.88888/veil-example-4k7q2', 'doi')).toBe(true)
    expect(subjectMatchesFormat('doi:10.88888/Áb', 'doi')).toBe(true)
    expect(subjectMatchesFormat('doi:10.88888/VEIL', 'doi')).toBe(false)
    expect(subjectMatchesFormat('DOI:10.88888/veil', 'doi')).toBe(false)
    expect(subjectMatchesFormat('10.88888/veil', 'doi')).toBe(false)
    expect(subjectMatchesFormat('doi:10.88888/veil ', 'doi')).toBe(false)
  })
})

describe('canonicalGeoSubject', () => {
  it('writes a geohash with geo: in lower case', () => {
    expect(canonicalGeoSubject('1r23bn78')).toBe('geo:1r23bn78')
    expect(canonicalGeoSubject('geo:1r23bn78')).toBe('geo:1r23bn78')
    expect(canonicalGeoSubject('GEO:1R23BN78')).toBe('geo:1r23bn78')
    expect(canonicalGeoSubject(' 1r23bn78 ')).toBe('geo:1r23bn78')
  })

  it('takes a geohash of 1 to 12 characters', () => {
    expect(canonicalGeoSubject('1')).toBe('geo:1')
    expect(canonicalGeoSubject('1r23bn78y0zz')).toBe('geo:1r23bn78y0zz')
  })

  it.each([
    ['empty', ''],
    ['geo: alone', 'geo:'],
    ['the letter a', '1r23bn7a'],
    ['the letter i', '1r23bn7i'],
    ['the letter l', '1r23bn7l'],
    ['the letter o', '1r23bn7o'],
    ['13 characters', '1r23bn78y0zzz'],
    ['coordinates', '-48.87671,-123.39346'],
    ['a space after geo:', 'geo: 1r23bn78'],
    ['a letter from another script', '1r23bn7K'],
  ])('refuses %s', (_label, input) => {
    expect(() => canonicalGeoSubject(input)).toThrow()
  })

  it('matches the geo format only in the form it writes', () => {
    expect(subjectMatchesFormat('geo:1r23bn78', 'geo')).toBe(true)
    expect(subjectMatchesFormat('geo:1R23BN78', 'geo')).toBe(false)
    expect(subjectMatchesFormat('GEO:1r23bn78', 'geo')).toBe(false)
    expect(subjectMatchesFormat('1r23bn78', 'geo')).toBe(false)
    expect(subjectMatchesFormat('geo:1r23bn78 ', 'geo')).toBe(false)
  })
})
