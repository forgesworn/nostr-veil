import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { describe, expect, it } from 'vitest'
import { assertion as moderatorAssertion } from '../../examples/use-cases/community-moderator-review.js'
import { assertion as courseAssertion } from '../../examples/use-cases/course-run-review.js'
import { assertion as employerAssertion } from '../../examples/use-cases/employer-staff-review.js'
import { assertion as eventAssertion } from '../../examples/use-cases/event-talk-review.js'
import { assertion as lettingAssertion } from '../../examples/use-cases/letting-agent-contractor-review.js'
import {
  NIP85_KINDS,
  COMMUNITY_MODERATOR_REVIEW_PROFILE,
  COURSE_RUN_REVIEW_PROFILE,
  EMPLOYER_STAFF_REVIEW_PROFILE,
  EVENT_TALK_REVIEW_PROFILE,
  LETTING_AGENT_CONTRACTOR_REVIEW_PROFILE,
  aggregateAddressableContributions,
  aggregateContributions,
  aggregateIdentifierContributions,
  canonicalAddressSubject,
  canonicalDomainSubject,
  canonicalPubkeySubject,
  computeCircleId,
  contributeAddressableAssertion,
  contributeAssertion,
  contributeIdentifierAssertion,
  createDeploymentPolicy,
  createTrustCircle,
  getUseCaseProfile,
  validateUseCaseProfileDefinition,
  verifyDeploymentPolicy,
  verifyProof,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { ContributionBounds, EventTemplate, UseCaseProfile, VerifyUseCaseProfileOptions } from '../../src/index.js'

const SCORE = [{ name: 'rank', direction: 'higher-is-better', contribution: { min: 0, max: 100, integer: true, required: true } }]
const GROUP = 'People in roles'

// What a verifier relies on, for each profile added with the people in roles
// use cases. Changing any of these changes what a published proof means to the
// profile, so it should fail here first.
const SETTINGS = [
  { id: 'community-moderator-review', kind: 30382, subjectTag: 'p', subjectTagValue: null, subjectFormats: ['pubkey'], aggregate: 'median', metrics: SCORE, group: GROUP },
  { id: 'employer-staff-review', kind: 30385, subjectTag: 'k', subjectTagValue: '40004', subjectFormats: ['domain'], aggregate: 'median', metrics: SCORE, group: GROUP },
  { id: 'letting-agent-contractor-review', kind: 30385, subjectTag: 'k', subjectTagValue: '40005', subjectFormats: ['domain'], aggregate: 'median', metrics: SCORE, group: GROUP },
  { id: 'course-run-review', kind: 30384, subjectTag: 'a', subjectTagValue: null, subjectFormats: ['address'], aggregate: 'median', metrics: SCORE, group: GROUP },
  { id: 'event-talk-review', kind: 30384, subjectTag: 'a', subjectTagValue: null, subjectFormats: ['address'], aggregate: 'median', metrics: SCORE, group: GROUP },
]

const EXAMPLES: Array<{ id: string, event: EventTemplate, profile: UseCaseProfile }> = [
  { id: 'community-moderator-review', event: moderatorAssertion, profile: COMMUNITY_MODERATOR_REVIEW_PROFILE },
  { id: 'employer-staff-review', event: employerAssertion, profile: EMPLOYER_STAFF_REVIEW_PROFILE },
  { id: 'letting-agent-contractor-review', event: lettingAssertion, profile: LETTING_AGENT_CONTRACTOR_REVIEW_PROFILE },
  { id: 'course-run-review', event: courseAssertion, profile: COURSE_RUN_REVIEW_PROFILE },
  { id: 'event-talk-review', event: eventAssertion, profile: EVENT_TALK_REVIEW_PROFILE },
]

// The controls the people in roles profiles share, word for word
const ROLE_CONTROLS = [
  {
    risk: 'A score names a person or an organisation and can read as an accusation, and a score about an identifiable person is personal data.',
    control: 'Present the score as the circle\'s opinion, not a finding. Keep the evidence behind it and any appeal in a governed process, publish on public relays only where that process decides to, and give the subject a route to respond.',
  },
  {
    risk: 'The subject usually knows who dealt with it and how it treated each of them, so a score from a few of them points at those few, and it can match a low value to whoever it treated badly.',
    control: 'Publish a score only once well more members have dealt with the subject than the threshold, and treat every value as visible to the subject: coarse steps hide a value only from those who do not know the facts behind it.',
  },
  {
    risk: 'A ring key is a receipt: it shows whether its holder scored and what they gave, so a subject with power over the members can press each of them to show theirs. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
    control: 'Have each member score with a fresh random key for each round, not one derived from a key they keep, and destroy it once the scores are collected. Destroying keys protects those who scored only while those who did not destroy theirs too, as a member who keeps one can clear themselves and narrow down the rest. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a ring key as retaliation.',
  },
  {
    risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or a rank between the steps such as 37, can single out its author, and shows a subject that told a member which value to give whether they gave it.',
    control: 'Refuse a contribution that carries any metric but rank, or any rank but 0, 50, or 100, and set rejectUnknownMetrics: true in the deployment policy with rank named in metricPolicies.',
  },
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

// The control of the four profiles whose ring is formed for one subject
const SUBJECT_RING_CONTROL = {
  risk: 'A ring formed for one subject is the list of members who dealt with it, so it shows how many there are, and a key it shares with another ring links the two.',
  control: 'Accept only the circle formed for the subject in hand, in a deployment policy for that subject, and have members enrol keys used in that ring only.',
}

// The controls each profile holds alone, word for word, and how many controls it holds in all
const SPECIFIC_CONTROLS: Array<{ id: string, total: number, controls: Array<{ risk: string, control: string }> }> = [
  {
    id: 'community-moderator-review',
    total: 13,
    controls: [
      {
        risk: 'A moderator is usually a member of the community too, and could score their own key. Where members score with fresh random keys, as the key control asks, the verifier cannot tell which ring key is the moderator\'s.',
        control: 'Keep the moderators and admins out of the circle that scores them: with fresh random keys only the curator can. A ring of members\' own keys cannot follow the key control, as an own key cannot be destroyed and stays a receipt; where a curator admits own keys anyway and the moderator\'s is among them, verify through the profile, which sets one signature aside, so a score needs one signer more than the threshold and the ring at least three members more than the threshold.',
      },
      {
        risk: 'A moderator can serve several communities, and a score from one community\'s circle says nothing about the others.',
        control: 'Accept only the circle formed for the community the moderator serves, in a deployment policy that names the moderator\'s key as the expected subject.',
      },
    ],
  },
  {
    id: 'employer-staff-review',
    total: 15,
    controls: [
      {
        risk: 'The subject is a domain, so the verifier cannot tell when a ring key belongs to the employer\'s owners or to staff who decide pay, hiring, or discipline, and sets no signature aside.',
        control: 'Have a curator the staff trust, not the employer, admit keys to the ring, and keep owners and staff who decide pay, hiring, or discipline out of it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'A small employer\'s domain can stand for one person, and a score of any employer can be read as a score of its managers.',
        control: 'Name no manager or other person in the subject, the scale, or the assertion, and treat a score of an employer run by one person as a score of that person.',
      },
      {
        risk: 'A domain can change hands, an employer can trade under several, and canonicalDomainSubject keeps a www. prefix and a path given without a scheme, and keeps a host in another script as written but gives its xn-- form when given a URL.',
        control: 'Pass canonicalDomainSubject the bare host the employer uses for its website and staff email, in its xn-- form where it is in another script, check over HTTPS that the domain is still the employer\'s before acting, and score each domain it trades under as a subject of its own.',
      },
    ],
  },
  {
    id: 'letting-agent-contractor-review',
    total: 15,
    controls: [
      {
        risk: 'A private landlord is a person, and a name or a property address in a subject or an assertion would locate them and their tenants.',
        control: 'Score only a business, by the domain it trades under, and put no name or property address in the subject, the content, or the tags.',
      },
      {
        risk: 'The subject is a domain, so the verifier cannot tell when a ring key belongs to the business\'s owners or staff, and sets no signature aside.',
        control: 'Have a curator the tenants trust, such as a tenants\' union, admit keys to the ring, and keep the business\'s owners and staff out of it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'A domain can change hands, a business can trade under several, and canonicalDomainSubject keeps a www. prefix and a path given without a scheme, and keeps a host in another script as written but gives its xn-- form when given a URL.',
        control: 'Pass canonicalDomainSubject the bare host the business uses for its website and email, in its xn-- form where it is in another script, check over HTTPS that the domain is still the business\'s before acting, and score each domain it trades under as a subject of its own.',
      },
    ],
  },
  {
    id: 'course-run-review',
    total: 15,
    controls: [
      {
        risk: 'The teacher marks the cohort and writes its references, and can act against a member it believes scored it low.',
        control: 'Collect scores only once the run\'s marks are final, and leave out one-to-one supervision and any cohort too small for its ring to stay well above the threshold.',
      },
      {
        risk: 'The verifier sets no signature aside for an address subject. It does not look for the calendar\'s publisher among the ring keys, though the builders let that publisher score their own calendar, and it cannot tell when a ring key belongs to a marker or a teaching assistant.',
        control: 'Have a curator the cohort trusts, such as its elected representatives, admit keys to the ring, and keep everyone who teaches or marks the run out of it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'The calendar is addressable, so its publisher can change it after the run is scored, a revision pins its list of sessions but not the session events it lists, and the address format accepts an address of any kind.',
        control: 'Pin the run\'s exact 31924 address as the expected subject, record the event id of the calendar revision the cohort scored, keep a copy of that revision, ask more than one relay for the current one, and treat a later revision as unscored.',
      },
    ],
  },
  {
    id: 'event-talk-review',
    total: 15,
    controls: [
      {
        risk: 'A talk\'s score names its speaker, and a session record the organiser publishes is not an identifier the speaker published.',
        control: 'Score a talk only by a calendar event its speaker publishes, never by the organiser\'s record of the session.',
      },
      {
        risk: 'The verifier sets no signature aside for an address subject. It does not look for the calendar event\'s publisher, the organiser of an event or the speaker of a talk, among the ring keys, though the builders let that publisher score their own calendar event, and it cannot tell when a ring key belongs to anyone else who ran the event, such as the organiser\'s crew.',
        control: 'Have a curator other than the organiser check tickets and admit keys to the ring, and keep the organiser, its crew, and a talk\'s speaker out of the ring that scores it. Where one of them may hold a ring key, raise minDistinctSigners by one for each such key.',
      },
      {
        risk: 'The calendar event is addressable, so its publisher can change it after it is scored, and the address format accepts an address of any kind.',
        control: 'Pin the exact 31922 or 31923 address as the expected subject, record the event id of the revision the attendees scored, keep a copy of that revision, ask more than one relay for the current one, and treat a later revision as unscored.',
      },
    ],
  },
]

const RANK_POLICY = { rank: { required: true, min: 0, max: 100, integer: true } }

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

/** Members of a ring of five contribute the given metrics about a subject, under the profile's kind and k. */
function scoredUnder(
  profile: UseCaseProfile,
  subject: string,
  metrics: Array<Record<string, number>>,
  contributionBounds?: ContributionBounds,
): EventTemplate {
  const members = ['d1', 'd2', 'd3', 'd4', 'd5'].map(key)
  const circle = createTrustCircle(members.map(member => member.pub))
  const signers = members.slice(0, metrics.length)
  const index = (member: { pub: string }) => circle.members.indexOf(member.pub)
  let event: EventTemplate
  if (profile.kind === NIP85_KINDS.USER) {
    const contributions = signers.map((member, i) => contributeAssertion(circle, subject, metrics[i], member.priv, index(member), { proofVersion: 'v2' }))
    event = aggregateContributions(circle, subject, contributions, { proofVersion: 'v2', contributionBounds })
  } else if (profile.kind === NIP85_KINDS.IDENTIFIER) {
    const namespace = profile.subjectTagValue
    if (namespace === undefined) throw new Error(`${profile.id} has no k namespace`)
    const contributions = signers.map((member, i) => contributeIdentifierAssertion(circle, subject, namespace, metrics[i], member.priv, index(member), { proofVersion: 'v2' }))
    event = aggregateIdentifierContributions(circle, subject, namespace, contributions, { proofVersion: 'v2', contributionBounds })
  } else {
    const contributions = signers.map((member, i) => contributeAddressableAssertion(circle, subject, metrics[i], member.priv, index(member), { proofVersion: 'v2' }))
    event = aggregateAddressableContributions(circle, subject, contributions, { proofVersion: 'v2', contributionBounds })
  }
  return { ...event, created_at: 1_778_000_000 }
}

describe('people in roles profiles', () => {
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

  it.each(SETTINGS)('$id carries the shared people in roles controls', ({ id }) => {
    const controls = getUseCaseProfile(id)?.requiredControls ?? []

    for (const control of ROLE_CONTROLS) expect(controls).toContainEqual(control)
  })

  it.each([
    ['community-moderator-review', false],
    ['employer-staff-review', true],
    ['letting-agent-contractor-review', true],
    ['course-run-review', true],
    ['event-talk-review', true],
  ] as const)('%s carries the subject ring control: %s', (id, carried) => {
    const controls = getUseCaseProfile(id)?.requiredControls ?? []

    expect(controls.some(control => control.risk === SUBJECT_RING_CONTROL.risk && control.control === SUBJECT_RING_CONTROL.control)).toBe(carried)
  })
})

describe('people in roles profile controls', () => {
  it.each(SPECIFIC_CONTROLS)('$id holds its own controls word for word, $total controls in all', ({ id, total, controls }) => {
    const held = getUseCaseProfile(id)?.requiredControls ?? []

    for (const control of controls) expect(held).toContainEqual(control)
    expect(held).toHaveLength(total)
  })
})

describe('people in roles examples', () => {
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

  it.each(EXAMPLES)('the $id example passes a policy that refuses unknown metrics and names rank', ({ event, profile }) => {
    const policyFor = (options: { metricPolicies?: typeof RANK_POLICY }) => createDeploymentPolicy(profile, {
      acceptedCircleIds: [computeCircleId(ring(event))],
      expectedSubject: tagValue(event, 'd'),
      now: event.created_at,
      rejectUnknownMetrics: true,
      ...options,
    })

    expect(verifyDeploymentPolicy(event, policyFor({ metricPolicies: RANK_POLICY }), { now: event.created_at }).decision).toBe('accept')
    expect(verifyDeploymentPolicy(event, policyFor({}), { now: event.created_at }).errors)
      .toContain('event[0] metric "rank" is not allowed by deployment policy')
  })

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

  it('keeps the key behind each example subject out of its ring', () => {
    const addressAuthor = (event: EventTemplate) => tagValue(event, 'd').split(':')[1]
    const keysBehindSubjects: Array<[EventTemplate, string]> = [
      [moderatorAssertion, tagValue(moderatorAssertion, 'd')],
      [courseAssertion, addressAuthor(courseAssertion)],
      [eventAssertion, addressAuthor(eventAssertion)],
    ]

    for (const [event, keyBehindSubject] of keysBehindSubjects) {
      expect(keyBehindSubject).toMatch(/^[0-9a-f]{64}$/)
      expect(ring(event)).not.toContain(keyBehindSubject)
    }
    expect(verifyProof(moderatorAssertion, { requireProofVersion: 'v2', requireAggregate: 'median' }).subjectInRing).toBe(false)
  })

  it('writes each subject as its page says', () => {
    const moderator = tagValue(moderatorAssertion, 'd')

    expect(canonicalPubkeySubject(moderator)).toBe(moderator)
    expect(tagValue(moderatorAssertion, 'p')).toBe(moderator)
    for (const event of [employerAssertion, lettingAssertion]) {
      const subject = tagValue(event, 'd')
      expect(subject).toMatch(/^domain:[a-z0-9.-]+$/)
      expect(canonicalDomainSubject(subject)).toBe(subject)
    }
    expect(tagValue(courseAssertion, 'd')).toMatch(/^31924:[0-9a-f]{64}:/)
    expect(tagValue(eventAssertion, 'd')).toMatch(/^3192[23]:[0-9a-f]{64}:/)
    for (const event of [courseAssertion, eventAssertion]) {
      expect(tagValue(event, 'a')).toBe(tagValue(event, 'd'))
    }
  })

  it('publishes each domain example under its profile\'s k', () => {
    for (const [event, profile] of [
      [employerAssertion, EMPLOYER_STAFF_REVIEW_PROFILE],
      [lettingAssertion, LETTING_AGENT_CONTRACTOR_REVIEW_PROFILE],
    ] as const) {
      expect(tagValue(event, 'k')).toBe(profile.subjectTagValue)
    }
  })

  it('turns an example away when the verifier expects another subject', () => {
    const otherDomain = canonicalDomainSubject('other-employer.example')

    const verification = verifyUnder(employerAssertion, EMPLOYER_STAFF_REVIEW_PROFILE, { expectedSubject: otherDomain })

    expect(verification.valid).toBe(false)
    expect((verification.issues ?? []).map(issue => issue.code)).toContain('profile.subject_mismatch')
  })
})

describe('domain subject spellings the pages describe', () => {
  it('canonicalDomainSubject lower-cases a host and drops a trailing dot', () => {
    expect(canonicalDomainSubject(' Employer.Example. ')).toBe('domain:employer.example')
    expect(canonicalDomainSubject('https://employer.example/jobs')).toBe('domain:employer.example')
  })

  it('canonicalDomainSubject keeps a www. prefix and a path given without a scheme', () => {
    expect(canonicalDomainSubject('www.employer.example')).toBe('domain:www.employer.example')
    expect(canonicalDomainSubject('employer.example/jobs')).toBe('domain:employer.example/jobs')
  })

  it('canonicalDomainSubject keeps a host in another script as written, and gives its xn-- form from a URL', () => {
    expect(canonicalDomainSubject('Bücher.example')).toBe('domain:bücher.example')
    expect(canonicalDomainSubject('https://Bücher.example')).toBe('domain:xn--bcher-kva.example')
    expect(canonicalDomainSubject('xn--bcher-kva.example')).toBe('domain:xn--bcher-kva.example')
  })
})

describe('a moderator whose own key is in the ring', () => {
  const moderator = key('b1')
  const others = ['b2', 'b3', 'b4', 'b5', 'b6'].map(key)
  const circle = createTrustCircle([moderator, ...others].map(member => member.pub))

  function scoredBy(signers: Array<{ priv: string, pub: string }>): EventTemplate {
    const contributions = signers.map(member => contributeAssertion(
      circle,
      moderator.pub,
      { rank: 100 },
      member.priv,
      circle.members.indexOf(member.pub),
      { proofVersion: 'v2' },
    ))
    return { ...aggregateContributions(circle, moderator.pub, contributions, { proofVersion: 'v2' }), created_at: 1_778_000_000 }
  }

  it('needs four signers under the threshold of three, as one signature is set aside', () => {
    const three = verifyUnder(scoredBy(others.slice(0, 3)), COMMUNITY_MODERATOR_REVIEW_PROFILE)
    const four = verifyUnder(scoredBy(others.slice(0, 4)), COMMUNITY_MODERATOR_REVIEW_PROFILE)

    expect(three.valid).toBe(false)
    expect(three.errors.join('; ')).toContain('once one is set aside')
    expect(four.errors).toStrictEqual([])
    expect(four.valid).toBe(true)
  })

  it('reports the four signers, three of them counted', () => {
    const verification = verifyUnder(scoredBy(others.slice(0, 4)), COMMUNITY_MODERATOR_REVIEW_PROFILE)

    expect(verification.events[0]?.proof).toMatchObject({ subjectInRing: true, distinctSigners: 4, independentSigners: 3 })
  })

  it('sets nothing aside when the moderator holds a per-circle key instead', () => {
    const perCircleKey = key('b7')
    const perCircle = createTrustCircle([perCircleKey, ...others].map(member => member.pub))
    const contributions = [perCircleKey, ...others.slice(0, 2)].map(member => contributeAssertion(
      perCircle,
      moderator.pub,
      { rank: 100 },
      member.priv,
      perCircle.members.indexOf(member.pub),
      { proofVersion: 'v2' },
    ))
    const event = { ...aggregateContributions(perCircle, moderator.pub, contributions, { proofVersion: 'v2' }), created_at: 1_778_000_000 }

    const verification = verifyUnder(event, COMMUNITY_MODERATOR_REVIEW_PROFILE)

    expect(verification.events[0]?.proof.subjectInRing).toBe(false)
    expect(verification.valid).toBe(true)
  })
})

describe('a teacher who holds a key in the course ring', () => {
  const teacher = key('c1')
  const others = ['c2', 'c3', 'c4', 'c5', 'c6'].map(key)
  const circle = createTrustCircle([teacher, ...others].map(member => member.pub))
  const run = canonicalAddressSubject(31924, teacher.pub, 'course-run')

  function scoredBy(signers: Array<{ priv: string, pub: string }>): EventTemplate {
    const contributions = signers.map(member => contributeAddressableAssertion(
      circle,
      run,
      { rank: 100 },
      member.priv,
      circle.members.indexOf(member.pub),
      { proofVersion: 'v2' },
    ))
    return { ...aggregateAddressableContributions(circle, run, contributions, { proofVersion: 'v2' }), created_at: 1_778_000_000 }
  }

  it('is not set aside, as the subject is an address', () => {
    const verification = verifyUnder(scoredBy([teacher, ...others.slice(0, 2)]), COURSE_RUN_REVIEW_PROFILE)

    expect(verification.events[0]?.proof.subjectInRing).toBe(false)
    expect(verification.valid).toBe(true)
  })

  it('needs one signer more under a threshold raised by one', () => {
    const withTeacher = verifyUnder(scoredBy([teacher, ...others.slice(0, 2)]), COURSE_RUN_REVIEW_PROFILE, { minDistinctSigners: 4 })
    const withOneMore = verifyUnder(scoredBy([teacher, ...others.slice(0, 3)]), COURSE_RUN_REVIEW_PROFILE, { minDistinctSigners: 4 })

    expect(withTeacher.valid).toBe(false)
    expect(withTeacher.errors.join('; ')).toContain('fewer than 4 distinct signers')
    expect(withOneMore.errors).toStrictEqual([])
    expect(withOneMore.valid).toBe(true)
  })
})
