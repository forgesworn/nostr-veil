import { describe, expect, it } from 'vitest'
import { defaultMembers, memberIndex } from '../../examples/use-cases/_shared.js'
import { assertion as fleetAssertion, flaggedNote } from '../../examples/use-cases/agent-fleet-flags.js'
import { assertion as panelAssertion, jobRequest, jobResult } from '../../examples/use-cases/evaluator-panels.js'
import { assertion as probeAssertion } from '../../examples/use-cases/relay-probe-committees.js'
import { assertion as sightingAssertion } from '../../examples/use-cases/threat-intel-sightings.js'
import { assertion as roadAssertion } from '../../examples/use-cases/vehicle-sensor-hazard-reports.js'
import {
  AGENT_FLEET_FLAGS_PROFILE,
  EVALUATOR_PANELS_PROFILE,
  RELAY_PROBE_COMMITTEES_PROFILE,
  THREAT_INTEL_SIGHTINGS_PROFILE,
  VEHICLE_SENSOR_HAZARD_REPORTS_PROFILE,
  aggregateEventContributions,
  aggregateIdentifierContributions,
  canonicalRelaySubject,
  computeCircleId,
  computeEventId,
  contributeEventAssertion,
  contributeIdentifierAssertion,
  createTrustCircle,
  getUseCaseProfile,
  validateUseCaseProfileDefinition,
  verifyProof,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { EventTemplate, UseCaseProfile, VerifyUseCaseProfileOptions } from '../../src/index.js'

const EXACTLY_ONE = { min: 1, max: 1, integer: true, required: true }
const SCORE = [{ name: 'rank', direction: 'higher-is-better', contribution: { required: true } }]
const COUNT = [{ name: 'reaction_cnt', direction: 'count', contribution: EXACTLY_ONE }]

// What a verifier relies on, for each profile added with the machines as
// members use cases. Changing any of these changes what a published proof
// means to the profile, so it should fail here first.
const SETTINGS = [
  { id: 'relay-probe-committees', kind: 30385, subjectTag: 'k', subjectTagValue: '10166', subjectFormats: ['identifier'], aggregate: 'median', metrics: SCORE },
  { id: 'evaluator-panels', kind: 30383, subjectTag: 'e', subjectTagValue: null, subjectFormats: ['event'], aggregate: 'median', metrics: SCORE },
  { id: 'agent-fleet-flags', kind: 30383, subjectTag: 'e', subjectTagValue: null, subjectFormats: ['event'], aggregate: 'sum', metrics: COUNT },
  { id: 'vehicle-sensor-hazard-reports', kind: 30385, subjectTag: 'k', subjectTagValue: '40003', subjectFormats: ['identifier'], aggregate: 'sum', metrics: COUNT },
  { id: 'threat-intel-sightings', kind: 30385, subjectTag: 'k', subjectTagValue: '1063', subjectFormats: ['identifier'], aggregate: 'sum', metrics: COUNT },
]

const EXAMPLES: Array<{ id: string, event: EventTemplate, profile: UseCaseProfile, ringSize: number }> = [
  { id: 'relay-probe-committees', event: probeAssertion, profile: RELAY_PROBE_COMMITTEES_PROFILE, ringSize: 5 },
  { id: 'evaluator-panels', event: panelAssertion, profile: EVALUATOR_PANELS_PROFILE, ringSize: 5 },
  { id: 'agent-fleet-flags', event: fleetAssertion, profile: AGENT_FLEET_FLAGS_PROFILE, ringSize: 8 },
  { id: 'vehicle-sensor-hazard-reports', event: roadAssertion, profile: VEHICLE_SENSOR_HAZARD_REPORTS_PROFILE, ringSize: 8 },
  { id: 'threat-intel-sightings', event: sightingAssertion, profile: THREAT_INTEL_SIGHTINGS_PROFILE, ringSize: 8 },
]

const MACHINE_LIMITATIONS = [
  'It does not show the circle resists Sybils: a machine key costs nothing to mint, so that rests on the curator\'s rule for admitting keys.',
  'It does not show the keys belong to distinct machines, models, operators, or sensors, or that they reached their values independently.',
]

const MACHINE_CONTROLS = [
  {
    risk: 'A machine key costs nothing to mint, so a circle of machines is only as Sybil-resistant as the rule that admits its keys.',
    control: 'Admit keys under a published enrolment rule, such as one key per operator or member organisation, per enrolled vehicle or sensor, or per instance whose hardware attests that it holds its key, and name the curator who applies it.',
  },
  {
    risk: 'Distinct keys are not distinct machines, models, operators, or sensors, and whoever holds several keys of the ring can meet the threshold alone.',
    control: 'Publish what one key stands for, such as one probe operator, one instance, one vehicle, or one member organisation, admit one key for each, and do not read the threshold as agreement between independent sources.',
  },
  {
    risk: 'A proof does not say which profile it was made for, so the circle gives it its meaning.',
    control: 'Give the circle member keys that no other circle uses, such as per-circle keys derived with nsec-tree, and publish under a key used for this profile only, named in acceptedPublishers.',
  },
]

const SCORE_CONTROLS = [
  {
    risk: 'The ring is public, so a score from every member shows who took part, and a collector who sees each sender learns who gave each score.',
    control: 'Keep the ring well above the threshold, and collect scores over a channel that does not show the sender.',
  },
  {
    risk: 'Under the profile\'s 300-second window a score goes stale five minutes after the created_at its publisher set, and anyone who republishes the event can leave out its NIP-40 expiration tag.',
    control: 'Raise maxAgeSeconds in the deployment policy where a score should persist, and pin the publisher in acceptedPublishers so that an expiration tag holds.',
  },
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

/** The value of one metric in each signed contribution, read from the veil-sig messages. */
function signedValues(event: EventTemplate, metric: string): number[] {
  return event.tags
    .filter(tag => tag[0] === 'veil-sig')
    .map(tag => (JSON.parse((JSON.parse(tag[1]) as { message: string }).message) as { metrics: Record<string, number> }).metrics[metric])
}

function namespaceOf(profile: UseCaseProfile): string {
  if (profile.subjectTagValue === undefined) throw new Error(`${profile.id} has no k namespace`)
  return profile.subjectTagValue
}

function withTag(event: EventTemplate, name: string, value: string): EventTemplate {
  return { ...event, tags: event.tags.map(tag => (tag[0] === name ? [name, value] : [...tag])) }
}

function verifyUnder(event: EventTemplate, profile: UseCaseProfile, options: VerifyUseCaseProfileOptions = {}) {
  return verifyUseCaseProfile(event, profile, {
    acceptedCircleIds: [computeCircleId(ring(event))],
    now: event.created_at ?? 0,
    expectedSubject: tagValue(event, 'd'),
    ...options,
  })
}

const circle = createTrustCircle(defaultMembers.map(member => member.pub))

/** The example circle's members each contribute the given metrics about an identifier, with no contribution bounds, so the profile is what checks them. */
function identifierEvent(profile: UseCaseProfile, subject: string, metrics: Array<Record<string, number>>): EventTemplate {
  const namespace = namespaceOf(profile)
  const contributions = defaultMembers.map((member, index) => contributeIdentifierAssertion(
    circle,
    subject,
    namespace,
    metrics[index],
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion: 'v2' },
  ))
  return {
    ...aggregateIdentifierContributions(circle, subject, namespace, contributions, { proofVersion: 'v2', aggregate: profile.aggregate === 'sum' ? 'sum' : 'median' }),
    created_at: probeAssertion.created_at,
  }
}

/** As identifierEvent, for an event subject. */
function eventEvent(profile: UseCaseProfile, subject: string, metrics: Array<Record<string, number>>): EventTemplate {
  const contributions = defaultMembers.map((member, index) => contributeEventAssertion(
    circle,
    subject,
    metrics[index],
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion: 'v2' },
  ))
  return {
    ...aggregateEventContributions(circle, subject, contributions, { proofVersion: 'v2', aggregate: profile.aggregate === 'sum' ? 'sum' : 'median' }),
    created_at: probeAssertion.created_at,
  }
}

describe('machine profiles', () => {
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

  it.each(SETTINGS)('$id sits in the Machines group and carries the machine limitations and controls', ({ id, aggregate }) => {
    const profile = getUseCaseProfile(id)
    const controls = profile?.requiredControls ?? []
    const limitations = profile?.proofLimitations ?? []

    expect(profile?.group).toBe('Machines')
    for (const limitation of MACHINE_LIMITATIONS) expect(limitations).toContain(limitation)
    for (const control of MACHINE_CONTROLS) expect(controls).toContainEqual(control)
    for (const control of SCORE_CONTROLS) {
      expect(controls.some(entry => entry.risk === control.risk && entry.control === control.control), control.risk).toBe(aggregate === 'median')
    }
  })
})

describe('machine examples', () => {
  it.each(EXAMPLES)('the $id example verifies under its own profile', ({ event, profile }) => {
    const verification = verifyUnder(event, profile)

    expect(verification.errors).toStrictEqual([])
    expect(verification.valid).toBe(true)
  })

  it.each(EXAMPLES)('the $id example has three signers from a ring of $ringSize', ({ event, profile, ringSize }) => {
    const proof = verifyProof(event, { requireProofVersion: 'v2', requireAggregate: profile.aggregate })

    expect(proof.valid, proof.errors.join('; ')).toBe(true)
    expect([proof.distinctSigners, proof.circleSize]).toStrictEqual([3, ringSize])
    expect(proof.distinctSigners).toBeLessThan(proof.circleSize)
    expect(event.tags.find(tag => tag[0] === 'veil-threshold')).toStrictEqual(['veil-threshold', '3', String(ringSize)])
  })

  it('publishes the median of the readings and scores, and the number of flags, reports and sightings', () => {
    expect(tagValue(probeAssertion, 'rank')).toBe('100')
    expect(tagValue(panelAssertion, 'rank')).toBe('75')
    for (const event of [fleetAssertion, roadAssertion, sightingAssertion]) {
      expect(tagValue(event, 'reaction_cnt')).toBe('3')
    }
  })

  it.each([
    { id: 'relay-probe-committees', event: probeAssertion, metric: 'rank', steps: [0, 25, 50, 75, 100] },
    { id: 'evaluator-panels', event: panelAssertion, metric: 'rank', steps: [0, 25, 50, 75, 100] },
    { id: 'agent-fleet-flags', event: fleetAssertion, metric: 'reaction_cnt', steps: [1] },
    { id: 'vehicle-sensor-hazard-reports', event: roadAssertion, metric: 'reaction_cnt', steps: [1] },
    { id: 'threat-intel-sightings', event: sightingAssertion, metric: 'reaction_cnt', steps: [1] },
  ])('the $id example signs only values on its page\'s steps', ({ event, metric, steps }) => {
    const values = signedValues(event, metric)

    expect(values).toHaveLength(3)
    for (const value of values) expect(steps).toContain(value)
  })

  it('names the hour that ended before the probe example was published', () => {
    const hour = tagValue(probeAssertion, 'd').split(':')[1]
    const start = Date.parse(`${hour}:00:00Z`) / 1000
    const createdAt = probeAssertion.created_at ?? 0

    expect(hour).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}$/)
    expect(start + 3600).toBeLessThanOrEqual(createdAt)
    expect(createdAt).toBeLessThan(start + 7200)
  })

  it('carries each identifier profile\'s k in the example\'s k tag', () => {
    expect(tagValue(probeAssertion, 'k')).toBe(namespaceOf(RELAY_PROBE_COMMITTEES_PROFILE))
    expect(tagValue(roadAssertion, 'k')).toBe(namespaceOf(VEHICLE_SENSOR_HAZARD_REPORTS_PROFILE))
    expect(tagValue(sightingAssertion, 'k')).toBe(namespaceOf(THREAT_INTEL_SIGHTINGS_PROFILE))
  })

  it('builds each identifier subject in the shape its page describes', () => {
    const hour = '\\d{4}-\\d{2}-\\d{2}T\\d{2}'
    const relay = canonicalRelaySubject('wss://relay.example.com')

    expect(tagValue(probeAssertion, 'd')).toMatch(new RegExp(`^probe:${hour}:relay:wss://`))
    expect(tagValue(probeAssertion, 'd').endsWith(`:${relay}`)).toBe(true)
    expect(tagValue(roadAssertion, 'd')).toMatch(new RegExp(`^road:[0-9b-hjkmnp-z]{7}:[a-z]+:${hour}$`))
    expect(tagValue(sightingAssertion, 'd')).toMatch(/^sighting:\d{4}-\d{2}-\d{2}:sha256:[0-9a-f]{64}$/)
  })

  it('scores the event id of a job result that carries and names its request', () => {
    const requestId = computeEventId(jobRequest)

    expect(jobResult.kind).toBe(jobRequest.kind + 1000)
    expect(jobResult.kind).toBeGreaterThanOrEqual(6000)
    expect(jobResult.kind).toBeLessThanOrEqual(6999)
    expect(jobResult.tags).toContainEqual(['request', JSON.stringify(jobRequest)])
    expect(jobResult.tags).toContainEqual(['e', requestId])
    expect(tagValue(panelAssertion, 'd')).toBe(computeEventId(jobResult))
    expect(tagValue(panelAssertion, 'e')).toBe(tagValue(panelAssertion, 'd'))
  })

  it('flags the event id of the note the fleet checked', () => {
    expect(tagValue(fleetAssertion, 'd')).toBe(computeEventId(flaggedNote))
    expect(tagValue(fleetAssertion, 'e')).toBe(tagValue(fleetAssertion, 'd'))
  })

  it('keeps the key behind each event subject out of its ring', () => {
    expect(ring(panelAssertion)).not.toContain(jobResult.pubkey)
    expect(ring(fleetAssertion)).not.toContain(flaggedNote.pubkey)
  })
})

describe('subjects that name an hour or a day', () => {
  it('signs the hour or the day with each contribution, so a changed d tag fails the proof', () => {
    const changed = [
      [probeAssertion, `probe:2026-05-05T14:${canonicalRelaySubject('wss://relay.example.com')}`],
      [roadAssertion, tagValue(roadAssertion, 'd').replace(/T\d{2}$/, 'T17')],
      [sightingAssertion, tagValue(sightingAssertion, 'd').replace(/^sighting:\d{4}-\d{2}-\d{2}/, 'sighting:2026-05-04')],
    ] as const

    for (const [example, subject] of changed) {
      expect(subject).not.toBe(tagValue(example, 'd'))
      expect(verifyProof(example, { requireProofVersion: 'v2' }).valid).toBe(true)
      expect(verifyProof(withTag(example, 'd', subject), { requireProofVersion: 'v2' }).valid).toBe(false)
    }
  })

  it('needs the expected subject pinned, as the identifier format accepts any string', () => {
    const others = [
      [RELAY_PROBE_COMMITTEES_PROFILE, probeAssertion, `probe:2026-05-05T14:${canonicalRelaySubject('wss://relay.example.com')}`, [{ rank: 100 }, { rank: 100 }, { rank: 75 }]],
      [VEHICLE_SENSOR_HAZARD_REPORTS_PROFILE, roadAssertion, 'road:gcpvj0s:ice:2026-05-05T16', [{ reaction_cnt: 1 }, { reaction_cnt: 1 }, { reaction_cnt: 1 }]],
      [THREAT_INTEL_SIGHTINGS_PROFILE, sightingAssertion, `sighting:2026-05-05:sha256:${'0'.repeat(64)}`, [{ reaction_cnt: 1 }, { reaction_cnt: 1 }, { reaction_cnt: 1 }]],
    ] as const

    for (const [profile, example, subject, metrics] of others) {
      const other = identifierEvent(profile, subject, [...metrics])

      expect(verifyUnder(other, profile).valid, profile.id).toBe(true)
      const pinned = verifyUnder(other, profile, { expectedSubject: tagValue(example, 'd') })
      expect(pinned.valid, profile.id).toBe(false)
      expect((pinned.issues ?? []).map(issue => issue.code), profile.id).toContain('profile.subject_mismatch')
    }
  })
})

describe('flags, reports and sightings count only as raised', () => {
  const counts = [
    { id: 'agent-fleet-flags', profile: AGENT_FLEET_FLAGS_PROFILE, example: fleetAssertion },
    { id: 'vehicle-sensor-hazard-reports', profile: VEHICLE_SENSOR_HAZARD_REPORTS_PROFILE, example: roadAssertion },
    { id: 'threat-intel-sightings', profile: THREAT_INTEL_SIGHTINGS_PROFILE, example: sightingAssertion },
  ]

  function countEvent(profile: UseCaseProfile, example: EventTemplate, metrics: Array<Record<string, number>>): EventTemplate {
    const subject = tagValue(example, 'd')
    return profile.subjectTag === 'e' ? eventEvent(profile, subject, metrics) : identifierEvent(profile, subject, metrics)
  }

  it.each(counts)('$id refuses a count that a key which raised nothing helped to reach', ({ profile, example }) => {
    // Without bounds, a 0 is a sound proof: three signers, two flags
    const padded = countEvent(profile, example, [{ reaction_cnt: 1 }, { reaction_cnt: 1 }, { reaction_cnt: 0 }])
    expect(verifyProof(padded, { requireProofVersion: 'v2', requireAggregate: 'sum' }).valid).toBe(true)

    const result = verifyUnder(padded, profile)
    expect(result.valid).toBe(false)
    expect(result.issues?.map(issue => issue.code)).toContain('proof.contribution_out_of_bounds')
  })

  it.each(counts)('$id refuses a contribution of 2', ({ profile, example }) => {
    const doubled = countEvent(profile, example, [{ reaction_cnt: 1 }, { reaction_cnt: 1 }, { reaction_cnt: 2 }])

    const result = verifyUnder(doubled, profile)
    expect(result.valid).toBe(false)
    expect(result.issues?.map(issue => issue.code)).toContain('proof.contribution_out_of_bounds')
  })

  it.each(counts)('$id accepts three contributions of exactly 1', ({ profile, example }) => {
    const sound = countEvent(profile, example, [{ reaction_cnt: 1 }, { reaction_cnt: 1 }, { reaction_cnt: 1 }])

    const result = verifyUnder(sound, profile)
    expect(result.errors).toStrictEqual([])
    expect(tagValue(sound, 'reaction_cnt')).toBe('3')
  })
})
