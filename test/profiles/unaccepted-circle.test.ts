import { describe, expect, it } from 'vitest'
import {
  FEDERATED_MODERATION_PROFILE,
  USER_REPUTATION_ABUSE_REPORTING_PROFILE,
  aggregateContributions,
  classifyVerificationError,
  contributeAssertion,
  createCircleManifest,
  createDeploymentPolicy,
  createProductionDecisionReport,
  createSignedDeploymentBundle,
  createTrustCircle,
  signEvent,
  verifyDeploymentPolicy,
  verifyProductionDeployment,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { EventTemplate, VerificationIssue } from '../../src/index.js'

// A deployment names the circles it accepts. The profile verifiers turn away a
// proof from any other circle before any of its signatures is checked, and say
// so under the circle check: what the signatures hold is not read, so whether
// they verify cannot change what is reported.

const NOW = 1_778_000_000
const OPERATOR_KEY = '44'.repeat(32)
const PUBLISHER_KEY = '55'.repeat(32)
const profile = USER_REPUTATION_ABUSE_REPORTING_PROFILE

function pubkey(privateKey: string): string {
  return signEvent({ kind: 1, tags: [], content: '', created_at: 1 }, privateKey).pubkey
}

const members = ['11', '22', '33', '66'].map(byte => ({ priv: byte.repeat(32), pub: pubkey(byte.repeat(32)) }))
const subject = pubkey('99'.repeat(32))
const scope = 'moderation.federation.test'

/** A proof every one of these members signs */
function proofFrom(indices: number[], circleScope?: string): { circleId: string, event: EventTemplate } {
  const signers = indices.map(index => members[index])
  const circle = createTrustCircle(signers.map(member => member.pub), circleScope === undefined ? undefined : { scope: circleScope })
  const contributions = signers.map((member, index) => contributeAssertion(
    circle,
    subject,
    { rank: 80 + index, reports_cnt_recd: index + 1 },
    member.priv,
    circle.members.indexOf(member.pub),
    { proofVersion: 'v2' },
  ))
  return {
    circleId: circle.circleId,
    event: { ...aggregateContributions(circle, subject, contributions, { proofVersion: 'v2' }), created_at: NOW },
  }
}

/** The event with every signature changed, so that none verifies */
function corrupt(event: EventTemplate): EventTemplate {
  return {
    ...event,
    tags: event.tags.map((tag) => {
      if (tag[0] !== 'veil-sig') return tag
      const signature = JSON.parse(tag[1]) as { c0: string }
      const c0 = `${signature.c0[0] === '0' ? '1' : '0'}${signature.c0.slice(1)}`
      return ['veil-sig', JSON.stringify({ ...signature, c0 }), ...tag.slice(2)]
    }),
  }
}

const codes = (issues: readonly VerificationIssue[] | undefined) => (issues ?? []).map(issue => issue.code)

const accepted = proofFrom([0, 1, 2])
const stranger = proofFrom([1, 2, 3])

describe('a proof from a circle the deployment does not accept', () => {
  const options = { acceptedCircleIds: [accepted.circleId], now: NOW }

  it('is reported as turned away for its circle, whether or not its signatures verify', () => {
    const sound = verifyUseCaseProfile(stranger.event, profile, options)
    const broken = verifyUseCaseProfile(corrupt(stranger.event), profile, options)

    expect(sound.valid).toBe(false)
    expect(sound.issues).toEqual([
      { code: 'proof.invalid', message: 'event[0] proof: Circle is not accepted', path: 'event[0]' },
      { code: 'circle.unaccepted', message: 'event[0] circle is not accepted by deployment policy', path: 'event[0]' },
    ])
    expect(broken.issues).toEqual(sound.issues)
    expect(broken.errors).toEqual(sound.errors)
  })

  it('has nothing of its proof read once its ring names a circle not accepted', () => {
    const proofIssues = (event: EventTemplate) => (verifyUseCaseProfile(event, profile, options).issues ?? [])
      .filter(issue => issue.code.startsWith('proof.'))
    const changed = (change: (tags: string[][]) => string[][]): EventTemplate => ({ ...stranger.event, tags: change(stranger.event.tags) })
    const variants = [
      changed(tags => tags.map(tag => (tag[0] === 'veil-sig' ? [...tag, 'extra'] : tag))),
      changed(tags => tags.map(tag => (tag[0] === 'veil-threshold' ? [...tag, 'extra'] : tag))),
      changed(tags => [...tags, tags.find(tag => tag[0] === 'veil-threshold')!]),
      changed(tags => tags.filter(tag => tag[0] !== 'veil-sig')),
      changed(tags => tags.map(tag => (tag[0] === 'veil-agg' ? ['veil-agg', 'max'] : tag))),
    ]
    const expected = proofIssues(stranger.event)

    expect(expected).toEqual([{ code: 'proof.invalid', message: 'event[0] proof: Circle is not accepted', path: 'event[0]' }])
    for (const event of variants) expect(proofIssues(event)).toEqual(expected)
  })

  it('is turned away before any signature is read', () => {
    for (const event of [stranger.event, corrupt(stranger.event)]) {
      const result = verifyUseCaseProfile(event, profile, options)
      expect(result.events[0].circleId).toBe(stranger.circleId)
      expect(result.events[0].proof).toMatchObject({ valid: false, distinctSigners: 0, errors: ['Circle is not accepted'] })
    }
  })

  it('is turned away when the deployment accepts no circle at all', () => {
    const none = { acceptedCircleIds: [] as string[], now: NOW }
    const sound = verifyUseCaseProfile(stranger.event, profile, none)
    const broken = verifyUseCaseProfile(corrupt(stranger.event), profile, none)

    expect(codes(sound.issues)).toEqual(['proof.invalid', 'circle.accepted_missing'])
    expect(broken.issues).toEqual(sound.issues)
    expect(sound.events[0].proof.errors).toEqual(['Circle is not accepted'])
    // As with no list given at all
    expect(verifyUseCaseProfile(corrupt(stranger.event), profile, { now: NOW }).issues).toEqual(sound.issues)
  })

  it('is turned away under a policy whose only circle manifest has expired', () => {
    const manifest = createCircleManifest({
      expiresAt: NOW + 100,
      issuedAt: NOW - 100,
      members: members.slice(0, 3).map(member => member.pub),
      name: 'Reviewers',
      profileIds: [profile.id],
      purpose: 'Review reports',
    })
    const policy = createDeploymentPolicy(profile, { circleManifests: [manifest], expectedSubject: subject, now: NOW })
    const later = NOW + 1_000
    const at = (event: EventTemplate): EventTemplate => ({ ...event, created_at: later - 5 })
    const sound = verifyDeploymentPolicy(at(stranger.event), policy, { now: later })
    const broken = verifyDeploymentPolicy(at(corrupt(stranger.event)), policy, { now: later })

    expect(codes(sound.issues)).toEqual(['circle.manifest_expired', 'proof.invalid', 'circle.accepted_missing'])
    expect(broken.issues).toEqual(sound.issues)
  })

  it('still has a fault in the proof settings reported, as a proof that is checked has', () => {
    const settings: Array<Record<string, unknown>> = [
      { aggregate: 'nope' },
      { contributionBounds: { rank: { min: 'x' } } },
      { contributionBounds: { rank: 5 } },
    ]
    for (const setting of settings) {
      const proofErrors = (event: EventTemplate) => (verifyUseCaseProfile(event, profile, { ...options, ...setting } as never).errors ?? [])
        .filter(error => error.startsWith('event[0] proof: '))
      const checked = proofErrors(accepted.event)

      expect(checked).toHaveLength(1)
      expect(checked[0]).not.toBe('event[0] proof: Circle is not accepted')
      expect(proofErrors(stranger.event)).toEqual(checked)
    }
  })

  it('is held to the signer threshold as any proof is where the proof settings are at fault', () => {
    const broken = { ...options, aggregate: 'nope' }
    const result = verifyUseCaseProfile(stranger.event, profile, broken as never)

    // Every proof stops at the fault, and none of its signatures is counted
    expect(codes(result.issues)).toEqual(['proof.invalid', 'proof.threshold_not_met', 'circle.unaccepted'])
    expect(result.events[0].proof.distinctSigners).toBe(0)
    expect(codes(verifyUseCaseProfile(accepted.event, profile, broken as never).issues)).toEqual(['proof.invalid', 'proof.threshold_not_met'])
  })

  it('reads the proof settings once, so a setting read twice cannot let its tags be read', () => {
    let reads = 0
    const changing = {
      acceptedCircleIds: [accepted.circleId],
      now: NOW,
      get aggregate() {
        reads++
        return reads === 1 ? 'nope' : 'median'
      },
    }
    const twoSubjects: EventTemplate = { ...stranger.event, tags: [...stranger.event.tags, ['d', subject]] }
    const errors = (verifyUseCaseProfile(twoSubjects, profile, changing as never).errors ?? []).filter(error => error.startsWith('event[0] proof: '))

    expect(errors).toEqual(['event[0] proof: requireAggregate must be one of median, mean, sum, min, max or custom'])
  })

  it('reads each bound once, so a bound read twice cannot let its tags be read', () => {
    let reads = 0
    const rank = {
      get min() {
        reads++
        return reads === 1 ? 'x' : 0
      },
    }
    const changing = { acceptedCircleIds: [accepted.circleId], contributionBounds: { rank }, now: NOW }
    const twoSubjects: EventTemplate = { ...stranger.event, tags: [...stranger.event.tags, ['d', subject]] }
    const errors = (verifyUseCaseProfile(twoSubjects, profile, changing as never).errors ?? []).filter(error => error.startsWith('event[0] proof: '))

    expect(errors).toEqual(['event[0] proof: contributionBounds.rank.min must be a finite number'])
  })

  it('reads a bound a class gives as the proof check reads it', () => {
    class AtMostFifty {
      get max() {
        return 50
      }
    }
    const bounded = { acceptedCircleIds: [accepted.circleId], contributionBounds: { rank: new AtMostFifty() }, now: NOW }

    // Each contribution's rank is over 50, so the bound turns every one away
    expect(codes(verifyUseCaseProfile(accepted.event, profile, bounded as never).issues)).toContain('proof.contribution_out_of_bounds')
  })

  it('reads a bound with no prototype as given, whatever an object inherits', () => {
    const bounded = { acceptedCircleIds: [accepted.circleId], contributionBounds: { rank: Object.create(null) }, now: NOW }
    const inherited = Object.prototype as Record<string, unknown>
    inherited.max = 15
    try {
      expect(verifyUseCaseProfile(accepted.event, profile, bounded as never).valid).toBe(true)
    } finally {
      delete inherited.max
    }
  })

  it('reads no bound past the first fault the checks stop at', () => {
    const cannotBeRead = (): never => {
      throw new Error('the setting cannot be read')
    }
    const unreadable = Object.defineProperty({}, 'required', { enumerable: true, get: cannotBeRead })
    const afterABadBound = { acceptedCircleIds: [accepted.circleId], contributionBounds: { aaa: 5, zzz: unreadable }, now: NOW }
    const afterABadField = { acceptedCircleIds: [accepted.circleId], contributionBounds: { aaa: { min: 'x' }, zzz: unreadable }, now: NOW }
    const underABadAggregate = { acceptedCircleIds: [accepted.circleId], aggregate: 'nope', contributionBounds: { zzz: unreadable }, now: NOW }
    const underABlankName = { acceptedCircleIds: [accepted.circleId], contributionBounds: { ' ': unreadable, zzz: unreadable }, now: NOW }
    const underAnEmptyName = { acceptedCircleIds: [accepted.circleId], contributionBounds: { '': unreadable, zzz: unreadable }, now: NOW }
    const proofErrors = (options: unknown) => (verifyUseCaseProfile(accepted.event, profile, options as never).errors ?? [])
      .filter(error => error.startsWith('event[0] proof: '))

    expect(proofErrors(afterABadBound)).toEqual(['event[0] proof: contributionBounds.aaa must be an object with min, max, integer or required'])
    expect(proofErrors(underABlankName)).toEqual(['event[0] proof: contributionBounds metric name must be non-empty'])
    // A guard: an empty name stops reading as a blank one does
    expect(proofErrors(underAnEmptyName)).toEqual(['event[0] proof: contributionBounds metric name must be non-empty'])
    expect(proofErrors(underABadAggregate)).toEqual(['event[0] proof: requireAggregate must be one of median, mean, sum, min, max or custom'])
    expect(proofErrors(afterABadField)).toEqual(['event[0] proof: contributionBounds.aaa.min must be a finite number'])
  })

  it('reads no proof setting for a run with no event to check', () => {
    const cannotBeRead = (): never => {
      throw new Error('the setting cannot be read')
    }
    const runs: Array<[EventTemplate | EventTemplate[], Record<string, unknown>]> = [
      [[], {}],
      // A limit that is not one fails the run before any event is checked
      [stranger.event, { limits: { maxTagCount: Number.NaN } }],
      // An event over a limit is turned away before any check reads it
      [stranger.event, { limits: { maxTagCount: 1 } }],
    ]
    for (const setting of ['aggregate', 'contributionBounds']) {
      for (const [events, extra] of runs) {
        const unreadable = Object.defineProperty({ acceptedCircleIds: [accepted.circleId], now: NOW, ...extra }, setting, { enumerable: true, get: cannotBeRead })
        expect(verifyUseCaseProfile(events, profile, unreadable as never).valid).toBe(false)
      }
    }
  })

  it('is checked in full where the caller accepts any circle', () => {
    const anyCircle = { requireKnownCircle: false, now: NOW }

    expect(verifyUseCaseProfile(stranger.event, profile, anyCircle).valid).toBe(true)
    expect(codes(verifyUseCaseProfile(corrupt(stranger.event), profile, anyCircle).issues)).toContain('proof.invalid')
  })

  it('whose ring cannot be read is reported for its proof as before', () => {
    const unsorted: EventTemplate = {
      ...stranger.event,
      tags: stranger.event.tags.map(tag => (tag[0] === 'veil-ring' ? [tag[0], ...tag.slice(1).reverse()] : tag)),
    }
    const result = verifyUseCaseProfile(unsorted, profile, options)

    expect(result.errors).toContain('event[0] proof: veil-ring pubkeys are not in sorted order')
    expect(codes(result.issues)).toEqual(['proof.invalid', 'proof.threshold_not_met', 'circle.unaccepted'])
  })
})

describe('a proof from a circle the deployment accepts', () => {
  it('is checked as before', () => {
    const options = { acceptedCircleIds: [accepted.circleId], now: NOW }

    expect(verifyUseCaseProfile(accepted.event, profile, options).valid).toBe(true)
    expect(codes(verifyUseCaseProfile(corrupt(accepted.event), profile, options).issues)).toContain('proof.invalid')
  })

  it('is accepted beside an entry in the list that cannot be a circle id', () => {
    const listed = ['not a circle id', accepted.circleId.toUpperCase(), accepted.circleId]

    expect(verifyUseCaseProfile(accepted.event, profile, { acceptedCircleIds: listed, now: NOW }).valid).toBe(true)
    // Neither of those entries names a circle, so alone they accept none
    const alone = verifyUseCaseProfile(accepted.event, profile, { acceptedCircleIds: listed.slice(0, 2), now: NOW })
    expect(codes(alone.issues)).toEqual(['proof.invalid', 'circle.unaccepted'])
    expect(alone.events[0].proof.errors).toEqual(['Circle is not accepted'])
  })
})

describe('a federation with an event from a circle the deployment does not accept', () => {
  const circleA = proofFrom([0, 1, 2], scope)
  const circleB = proofFrom([1, 2, 3], scope)
  const unaccepted = proofFrom([0, 1, 3], scope)
  const federation = FEDERATED_MODERATION_PROFILE
  const options = { acceptedCircleIds: [circleA.circleId, circleB.circleId], now: NOW }

  it('is reported the same whether or not that event\'s signatures verify', () => {
    const sound = verifyUseCaseProfile([circleA.event, circleB.event, unaccepted.event], federation, options)
    const broken = verifyUseCaseProfile([circleA.event, circleB.event, corrupt(unaccepted.event)], federation, options)

    expect(sound.issues).toEqual([
      { code: 'proof.invalid', message: 'event[2] proof: Circle is not accepted', path: 'event[2]' },
      { code: 'circle.unaccepted', message: 'event[2] circle is not accepted by deployment policy', path: 'event[2]' },
      { code: 'federation.invalid', message: 'federation: event[2]: Circle is not accepted' },
    ])
    expect(broken.issues).toEqual(sound.issues)
    expect(sound.events[2].proof.errors).toEqual(['Circle is not accepted'])
    expect(sound.federation?.errors).toEqual(['event[2]: Circle is not accepted'])
  })

  it('is not held to the signer threshold beside the circles that are accepted', () => {
    // One accepted circle of three members is short of the profile's four
    // signers, so a count of what was checked would fail it
    const result = verifyUseCaseProfile([circleA.event, corrupt(unaccepted.event)], federation, options)

    expect(codes(result.issues)).toEqual(['proof.invalid', 'circle.unaccepted', 'federation.invalid'])
  })

  it('is held to the signer threshold without that event\'s signatures where the proof settings are at fault', () => {
    const broken = { ...options, aggregate: 'nope' }
    const result = verifyUseCaseProfile([circleA.event, unaccepted.event], federation, broken as never)

    // Every proof stops at the fault. Counted with the other circle's, its
    // signers would make the profile's four.
    expect(codes(result.issues)).toEqual(['proof.invalid', 'proof.invalid', 'circle.unaccepted', 'federation.invalid', 'federation.threshold_not_met'])
    expect(result.federation?.distinctSigners).toBe(3)
  })

  it('verifies as before when every circle is accepted', () => {
    expect(verifyUseCaseProfile([circleA.event, circleB.event], federation, options).valid).toBe(true)
    // An entry that cannot be a circle id changes nothing beside those that are
    const listed = ['not a circle id', ...options.acceptedCircleIds]
    expect(verifyUseCaseProfile([circleA.event, circleB.event], federation, { ...options, acceptedCircleIds: listed }).valid).toBe(true)
  })
})

describe('the production report on a proof from a circle the deployment does not accept', () => {
  const policy = createDeploymentPolicy(profile, {
    acceptedCircleIds: [accepted.circleId], expectedSubject: subject, requireNostrSignature: true,
  })
  const bundle = createSignedDeploymentBundle(policy, {
    expiresAt: NOW + 600, id: 'unaccepted-circle', issuedAt: NOW - 10, privateKey: OPERATOR_KEY,
  })
  const signed = (event: EventTemplate) => signEvent(
    { kind: event.kind, tags: event.tags, content: event.content, created_at: event.created_at ?? NOW },
    PUBLISHER_KEY,
  )
  const reportFor = (event: EventTemplate) => createProductionDecisionReport(
    verifyProductionDeployment(signed(event), bundle, { now: NOW, trustedPublishers: [bundle.signer] }),
  )
  const control = (report: ReturnType<typeof reportFor>, id: string) => report.controls.find(item => item.id === id)

  it('fails the proof control, as the proof was not checked', () => {
    for (const event of [stranger.event, corrupt(stranger.event)]) {
      const report = reportFor(event)
      expect(report.decision).toBe('reject')
      expect(control(report, 'proof-threshold')).toEqual({
        id: 'proof-threshold',
        label: 'Proof and threshold',
        status: 'fail',
        summary: 'An assertion names no circle the deployment accepts, so its proof was turned away before any of its signatures was checked.',
      })
      expect(control(report, 'circle-policy')?.status).toBe('fail')
    }
  })

  it('recommends rejecting it, whether or not its signatures verify', () => {
    const sound = reportFor(stranger.event)
    const broken = reportFor(corrupt(stranger.event))

    expect(sound.recommendedAction).toBe('reject')
    expect(broken.recommendedAction).toBe('reject')
    expect(broken.issues).toEqual(sound.issues)
    expect(broken.controls).toEqual(sound.controls)
  })

  it('recommends for it what it recommends for any proof where the policy\'s aggregate is malformed', () => {
    const malformed = createSignedDeploymentBundle({ ...policy, aggregate: 'nope' } as never, {
      expiresAt: NOW + 600, id: 'unaccepted-circle-malformed', issuedAt: NOW - 10, privateKey: OPERATOR_KEY,
    })
    const actionFor = (event: EventTemplate) => createProductionDecisionReport(
      verifyProductionDeployment(signed(event), malformed, { now: NOW, trustedPublishers: [malformed.signer] }),
    ).recommendedAction

    expect(actionFor(stranger.event)).toBe('manual-review')
    expect(actionFor(accepted.event)).toBe('manual-review')
  })

  it('passes the proof control for a proof from an accepted circle', () => {
    const report = reportFor(accepted.event)

    expect(report.decision).toBe('accept')
    expect(control(report, 'proof-threshold')?.status).toBe('pass')
  })

  it('reads the same from a result stored as JSON', () => {
    const result = verifyProductionDeployment(signed(stranger.event), bundle, { now: NOW, trustedPublishers: [bundle.signer] })
    const stored = JSON.parse(JSON.stringify(result)) as typeof result

    expect(createProductionDecisionReport(stored).controls).toEqual(createProductionDecisionReport(result).controls)
    expect(createProductionDecisionReport(stored).recommendedAction).toBe('reject')
  })

  it('says the proof was turned away only where nothing else of the proof control failed', () => {
    const failed = { status: 'fail', summary: 'The proof, federation, threshold, or assertion freshness check failed.' }
    const stale = reportFor({ ...stranger.event, created_at: NOW - 100_000 })
    expect(control(stale, 'proof-threshold')).toMatchObject(failed)

    // An assertion that cannot be read in full
    const unreadable = reportFor({
      ...stranger.event,
      tags: stranger.event.tags.map(tag => (tag[0] === 'veil-sig' ? [tag[0], tag[1], 5 as unknown as string] : tag)),
    })
    expect(control(unreadable, 'proof-threshold')).toMatchObject(failed)

    // A stored result whose proof issue says something else
    const result = verifyProductionDeployment(signed(stranger.event), bundle, { now: NOW, trustedPublishers: [bundle.signer] })
    const stored = JSON.parse(JSON.stringify(result)) as typeof result
    const reworded = {
      ...stored,
      issues: (stored.issues ?? []).map(issue => (issue.code === 'proof.invalid'
        ? { ...issue, message: 'event[0] proof: Invalid LSAG signature at index 0' }
        : issue)),
    }
    expect(control(createProductionDecisionReport(reworded), 'proof-threshold')).toMatchObject(failed)
  })
})

describe('the production report on a federation with an event from a circle the deployment does not accept', () => {
  it('says the event\'s proof was turned away where nothing else of the proof control failed', () => {
    const circleA = proofFrom([0, 1, 2], scope)
    const circleB = proofFrom([1, 2, 3], scope)
    const unaccepted = proofFrom([0, 1, 3], scope)
    const policy = createDeploymentPolicy(FEDERATED_MODERATION_PROFILE, {
      acceptedCircleIds: [circleA.circleId, circleB.circleId], expectedSubject: subject, requireNostrSignature: true,
    })
    const bundle = createSignedDeploymentBundle(policy, {
      expiresAt: NOW + 600, id: 'unaccepted-circle-federation', issuedAt: NOW - 10, privateKey: OPERATOR_KEY,
    })
    const signed = (event: EventTemplate) => signEvent(
      { kind: event.kind, tags: event.tags, content: event.content, created_at: event.created_at ?? NOW },
      PUBLISHER_KEY,
    )
    const report = createProductionDecisionReport(verifyProductionDeployment(
      [circleA.event, circleB.event, unaccepted.event].map(signed),
      bundle,
      { now: NOW, trustedPublishers: [bundle.signer] },
    ))

    expect(report.decision).toBe('reject')
    expect(report.recommendedAction).toBe('reject')
    expect(report.controls.find(item => item.id === 'proof-threshold')).toMatchObject({
      status: 'fail',
      summary: 'An assertion names no circle the deployment accepts, so its proof was turned away before any of its signatures was checked.',
    })
  })
})

describe('the legacy classifier on these messages', () => {
  it.each<[string, string]>([
    ['federation: event[2]: Circle is not accepted', 'federation.invalid'],
    ['event[0] proof: Circle is not accepted', 'proof.invalid'],
    ['event[0] circle is not accepted by deployment policy', 'circle.unaccepted'],
  ])('reads %s as %s', (message, code) => {
    expect(classifyVerificationError(message).code).toBe(code)
  })
})
