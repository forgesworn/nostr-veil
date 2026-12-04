import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { describe, expect, it } from 'vitest'
import { assertion as estimationAssertion } from '../../examples/use-cases/estimation-rounds.js'
import { assertion as forecastAssertion } from '../../examples/use-cases/forecasting-delphi-panels.js'
import { assertion as surveyAssertion } from '../../examples/use-cases/member-surveys.js'
import { assertion as peerAssertion } from '../../examples/use-cases/peer-bonus-scores.js'
import { assertion as pulseAssertion } from '../../examples/use-cases/team-pulses.js'
import { exampleNow } from '../../examples/use-cases/_shared.js'
import {
  ESTIMATION_ROUNDS_PROFILE,
  FORECASTING_DELPHI_PANELS_PROFILE,
  MEMBER_SURVEYS_PROFILE,
  PEER_BONUS_SCORES_PROFILE,
  TEAM_PULSES_PROFILE,
  aggregateContributions,
  aggregateIdentifierContributions,
  canonicalPubkeySubject,
  computeCircleId,
  contributeAssertion,
  contributeIdentifierAssertion,
  createDeploymentPolicy,
  createTrustCircle,
  getUseCaseProfile,
  signEvent,
  validateUseCaseProfileDefinition,
  verifyDeploymentPolicy,
  verifyProof,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type {
  ContributionBounds,
  CreateDeploymentPolicyOptions,
  EventTemplate,
  TrustCircle,
  UseCaseProfile,
  VerifyUseCaseProfileOptions,
} from '../../src/index.js'

const BOUND = { min: 0, max: 100, integer: true, required: true }
const GROUP = 'Measurement and pulses'

// What a verifier relies on, for each profile added with the measurement and
// pulse use cases. Changing any of these changes what a published proof means
// to the profile, so it should fail here first.
const SETTINGS = [
  { id: 'team-pulses', kind: 30385, subjectTag: 'k', subjectTagValue: '1068', subjectFormats: ['identifier'], aggregate: 'median', metrics: [{ name: 'rank', direction: 'higher-is-better', contribution: BOUND }], group: GROUP },
  { id: 'forecasting-delphi-panels', kind: 30385, subjectTag: 'k', subjectTagValue: '40009', subjectFormats: ['identifier'], aggregate: 'median', metrics: [{ name: 'rank', direction: 'application-defined', contribution: BOUND }], group: GROUP },
  { id: 'estimation-rounds', kind: 30385, subjectTag: 'k', subjectTagValue: '1621', subjectFormats: ['identifier'], aggregate: 'median', metrics: [{ name: 'rank', direction: 'application-defined', contribution: BOUND }], group: GROUP },
  { id: 'peer-bonus-scores', kind: 30382, subjectTag: 'p', subjectTagValue: null, subjectFormats: ['pubkey'], aggregate: 'median', metrics: [{ name: 'rank', direction: 'higher-is-better', contribution: BOUND }], group: GROUP },
  { id: 'member-surveys', kind: 30385, subjectTag: 'k', subjectTagValue: '40010', subjectFormats: ['identifier'], aggregate: 'median', metrics: [{ name: 'rank', direction: 'application-defined', contribution: BOUND }], group: GROUP },
]

// The steps each profile's rank is given in, as the end of its meaning states them
const STEPS: Array<{ id: string, steps: string }> = [
  { id: 'team-pulses', steps: 'in coarse steps because every contributed value is public: 100 agree, 50 neither agree nor disagree, 0 disagree. The published rank is the median of the answers.' },
  { id: 'forecasting-delphi-panels', steps: 'in coarse steps because every contributed value is public: 0 to 100 in steps of 10. The published rank is the median of the probabilities.' },
  { id: 'estimation-rounds', steps: 'in coarse steps because every contributed value is public: 0, 1, 2, 3, 5, 8, 13, 20, 40, or 100. The published rank is the median of the estimates.' },
  { id: 'peer-bonus-scores', steps: 'in coarse steps because every contributed value is public: 100 well beyond their part, 50 their part, 0 short of their part.' },
  { id: 'member-surveys', steps: 'in coarse steps because every contributed value is public: 100, 75, 50, 25, or 0. The published rank is the median of the responses.' },
]

const EXAMPLES: Array<{ id: string, event: EventTemplate, profile: UseCaseProfile }> = [
  { id: 'team-pulses', event: pulseAssertion, profile: TEAM_PULSES_PROFILE },
  { id: 'forecasting-delphi-panels', event: forecastAssertion, profile: FORECASTING_DELPHI_PANELS_PROFILE },
  { id: 'estimation-rounds', event: estimationAssertion, profile: ESTIMATION_ROUNDS_PROFILE },
  { id: 'peer-bonus-scores', event: peerAssertion, profile: PEER_BONUS_SCORES_PROFILE },
  { id: 'member-surveys', event: surveyAssertion, profile: MEMBER_SURVEYS_PROFILE },
]
const IDENTIFIER_EXAMPLES = EXAMPLES.filter(example => example.profile.kind === 30385)

// The controls added with these profiles, word for word, and the profiles that hold each
const ADDED_SHARED_CONTROLS = [
  {
    holders: ['team-pulses', 'forecasting-delphi-panels', 'estimation-rounds', 'peer-bonus-scores', 'member-surveys'],
    control: {
      risk: 'A ring key is a receipt: it shows whether its holder took part and what they gave, so anyone with power over the members, such as whoever leads the team or runs the panel, can press each of them to show theirs. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
      control: 'Have each member take part with a fresh random key for each ring, not one derived from a key they keep, and destroy it once the values are collected. Destroying keys protects those who took part only while those who did not destroy theirs too, as a member who keeps one can clear themselves and narrow down the rest. Form a new ring for each pulse, round, session, or survey, name its circle in the deployment policy, and treat a demand to show a ring key as retaliation.',
    },
  },
  {
    holders: ['team-pulses', 'member-surveys'],
    control: {
      risk: 'Answers signed together in one contribution are linked, and a set of answers is far more distinctive than one, so in a small ring it can single out its author.',
      control: 'Give each question a subject of its own, so that each answer is signed apart, under a key image that does not link it to the member\'s other answers, and collect each answer apart from the member\'s others.',
    },
  },
  {
    holders: ['forecasting-delphi-panels', 'estimation-rounds'],
    control: {
      risk: 'One ring gives values for several questions or items, and a collector that receives a member\'s values together can link them, though their key images do not: a set of values is far more distinctive than one, so in a small ring it can single out its author.',
      control: 'Collect each value apart from the member\'s others, over a channel that does not show the sender or tie one value to the next.',
    },
  },
]

// Controls these profiles take from earlier profiles, word for word
const REUSED_CONTROLS = {
  steps: {
    risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or a rank between the steps such as 37, can single out its author, and shows whoever told a member which value to give whether they gave it.',
    control: 'Refuse a contribution that carries any metric but rank, or any rank but 0, 50, or 100, when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
  },
  freshness: {
    risk: 'Under the profile\'s 300-second window a score goes stale five minutes after its created_at, and a NIP-40 expiration bounds its life only while the publisher is pinned, as the circle does not sign the tag.',
    control: 'Raise maxAgeSeconds in the deployment policy to how long a score should stand, and name the publisher in acceptedPublishers so that an expiration it sets holds.',
  },
  publicRing: {
    risk: 'The ring is public, so a score from every member shows who took part, and a collector who sees each sender learns who gave each score.',
    control: 'Keep the ring well above the threshold, and collect scores over a channel that does not show the sender.',
  },
  ownCircle: {
    risk: 'A proof does not say which profile it was made for, so the circle gives it its meaning.',
    control: 'Give the circle member keys that no other circle uses, and publish under a key used for this profile only, named in acceptedPublishers.',
  },
  opinion: {
    risk: 'A score names a person or an organisation and can read as an accusation, and a score about an identifiable person is personal data.',
    control: 'Present the score as the circle\'s opinion, not a finding. Keep the evidence behind it and any appeal in a governed process, publish on public relays only where that process decides to, and give the subject a route to respond.',
  },
}
const REUSED_BY: Record<string, Array<keyof typeof REUSED_CONTROLS>> = {
  'team-pulses': ['steps', 'freshness', 'publicRing', 'ownCircle'],
  'forecasting-delphi-panels': ['freshness', 'publicRing', 'ownCircle'],
  'estimation-rounds': ['freshness', 'publicRing', 'ownCircle'],
  'peer-bonus-scores': ['opinion', 'steps', 'freshness', 'publicRing', 'ownCircle'],
  'member-surveys': ['freshness', 'publicRing', 'ownCircle'],
}

// The controls each profile holds alone, word for word, and how many controls it holds in all
const SPECIFIC_CONTROLS: Array<{ id: string, total: number, controls: Array<{ risk: string, control: string }> }> = [
  {
    id: 'team-pulses',
    total: 14,
    controls: [
      {
        risk: 'The identifier format accepts any string, so an answer for another team, statement, or month passes the format check, and members who work the month out from their own clocks can write different ones.',
        control: 'Build the subject as pulse:<team id>:<statement id>:<YYYY-MM>, with the month in UTC in which the pulse opens, publish each pulse\'s exact subjects before it opens for members to copy, and pin the one for the team, statement, and month the verifier asks about as the expected subject.',
      },
      {
        risk: 'A low median reads as a concern only where agreeing is the better answer, and a statement reworded between pulses no longer asks the same thing.',
        control: 'Phrase each statement so that agreeing is the better answer, keep its wording, its id, and its steps the same from month to month, and give a reworded statement a new id.',
      },
      {
        risk: 'A team is small, and its lead knows each member and often how each of them feels, so a median over a few answers can be matched to their authors, and the lead can match a 0 to whoever it knows is unhappy.',
        control: 'Form the ring from the team\'s members without its lead, keep the lead out of the collector role, publish only once well more members have answered than the threshold, and treat every value as visible to the lead: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      {
        risk: 'A low median, such as on whether members could raise a safety concern, can lead to a hunt for whoever answered low, and the subject names the team.',
        control: 'Act on what a low median points to, not on who might have given it, keep the assertion on the organisation\'s own relay or hand it to the team, and publish it more widely only where the team decides to.',
      },
    ],
  },
  {
    id: 'forecasting-delphi-panels',
    total: 15,
    controls: [
      {
        risk: 'The identifier format accepts any string, so a probability for another panel, question, or round passes the format check.',
        control: 'Build the subject as forecast:<panel id>:<question id>:r<round>, with the round counted from 1, publish each round\'s exact subjects before it opens for experts to copy, and pin the one for the panel, question, and round the verifier asks about as the expected subject.',
      },
      {
        risk: 'The proof does not say what a question asks or how it resolves, and a question reworded between rounds no longer asks the same thing.',
        control: 'Publish each question with its resolution criteria and its date before the first round, keep its wording and its id the same through every round, and give a reworded question a new id.',
      },
      {
        risk: 'In a Delphi panel the experts see the last round\'s values before they revise, and every value is public, so a value that moves between rounds can point to whoever is known to have changed their view, and the last round\'s median can draw values towards it.',
        control: 'Give each round a subject and a ring of its own, with keys used in that ring only, show experts the last round\'s values and median and nothing that ties a value to an expert, and read values that come together over the rounds as agreement within the panel, not as evidence that the median is right.',
      },
      {
        risk: 'Delphi panels often ask for reasons with each value, and an expert\'s wording, or a source only they would cite, can show who wrote it.',
        control: 'Keep reasons out of the assertion. Where the panel shares reasons between rounds, collect them apart from the values, take out what can name their author, and share them without the values they came with.',
      },
      {
        risk: 'A panel is small and usually named, and its convenor and its members can know how each expert sees a question, so a probability from the few who answered can be matched to its author.',
        control: 'Publish a round only once well more experts have answered than the threshold, and treat every value as visible to the convenor and to the panel: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      {
        risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or a probability between the steps such as 37, can single out its author, and shows whoever told an expert which value to give whether they gave it.',
        control: 'Refuse a contribution that carries any metric but rank, or any rank that is not a multiple of 10, when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
      },
    ],
  },
  {
    id: 'estimation-rounds',
    total: 15,
    controls: [
      {
        risk: 'The identifier format accepts any string, so an estimate for another team, item, or round passes the format check.',
        control: 'Build the subject as estimate:<team id>:<item id>:r<round>, with the item\'s id in lower case and the round counted from 1, publish each round\'s exact subjects before it opens for members to copy, and pin the one for the team, item, and round the verifier asks about as the expected subject.',
      },
      {
        risk: 'Estimates are meant to be given before anyone sees another, and the collector sees each one as it arrives, so holding them back until the round closes is the collector\'s promise, not the proof\'s.',
        control: 'Choose a collector the team trusts, show no estimate before the round closes, and publish the round\'s estimates together once it does.',
      },
      {
        risk: 'The proof does not show who gave the highest or the lowest estimate, so the team cannot ask them to explain it unless they choose to, and a round whose estimates spread widely is where that matters most.',
        control: 'Discuss a wide spread as a team, let anyone who wants to explain an estimate do so, and estimate again in a new round, under a new subject, rather than ask who gave which value.',
      },
      {
        risk: 'A team is small, and its lead and its members can know how each of them tends to estimate, so an estimate from the few who gave one can be matched to its author.',
        control: 'Publish a round only once well more members have estimated than the threshold, and treat every value as visible to the lead and the team: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      {
        risk: 'An estimate can be read as a commitment, or used to judge whoever does the work, and the subject names the team and the item.',
        control: 'Use the median to plan, not to set deadlines or to judge members, and keep the assertion on the team\'s own relay.',
      },
      {
        risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or an estimate off the deck such as 6, can single out its author, and shows whoever told a member which value to give whether they gave it.',
        control: 'Refuse a contribution that carries any metric but rank, or any rank but 0, 1, 2, 3, 5, 8, 13, 20, 40, or 100, when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
      },
    ],
  },
  {
    id: 'peer-bonus-scores',
    total: 15,
    controls: [
      {
        risk: 'Each teammate is scored by the round key they enrolled in the ring, so the teammate is a ring member and may sign about themselves: the builders refuse that, but a modified client can make such a signature. The profile reports whether the subject is a ring member, and passes a score about a key outside the ring with nothing set aside.',
        control: 'Check that proof.subjectInRing is true, and verify through the profile, which then sets one signature aside, so a score needs one signer more than the threshold, and the ring at least three members more than the threshold, so that one member besides the teammate has not scored. The set-aside keeps such a signature out of the count, not out of the median.',
      },
      {
        risk: 'A key image stops a member scoring one teammate twice in a round, not giving every friend 100 and every rival 0: nothing limits how a member spreads scores across teammates, and members can agree to lift one another.',
        control: 'Publish a teammate\'s score only once well more teammates than the threshold have scored them, so that a few cannot set the median, and decide bonuses in a process that reads each score beside the team\'s own record of the round, never on the score alone.',
      },
      {
        risk: 'The proof names a teammate only by the round key they enrolled: it does not tie the key to a person, and a list that does, if it leaks, ties every score to a person.',
        control: 'Have a curator the team trusts admit one fresh round key for each teammate and keep the list of which key is whose, shared only with the team, so that members can score the right key, and with whoever decides bonuses. Name a teammate by their round key only, never by a name or a key they use elsewhere.',
      },
      {
        risk: 'A member never scores their own round key, so a batch of one member\'s scores narrows its sender to the keys it leaves out, and one that covers every key but one names them.',
        control: 'Collect each score on its own, over a channel that does not show the sender or tie one score to the next, and keep no record of which scores arrived together.',
      },
      {
        risk: 'Teammates know how they worked with one another, so a score from the few who worked with a teammate points at those few, and the teammate can match a low value to whoever it knows was unhappy with its work.',
        control: 'Have members score only the teammates they worked with in the round, publish a score only once well more teammates have scored than the threshold, and treat every value as visible to the teammate and to the team\'s lead.',
      },
    ],
  },
  {
    id: 'member-surveys',
    total: 14,
    controls: [
      {
        risk: 'The identifier format accepts any string, so a response for another roster, survey, or question passes the format check.',
        control: 'Build the subject as survey:<roster id>:<survey id>:<question id>, give each survey an id of its own, publish the survey\'s exact subjects before it opens for members to copy, and pin the one for the roster, survey, and question the verifier asks about as the expected subject.',
      },
      {
        risk: 'A member can send a second response to a question, which the key image shows the collector came from the member who sent the first, though not who that is, and a contribution signs no time, so a response sent again can arrive after a later one.',
        control: 'Keep the first response for each key image and refuse any later one, so that a response sent again cannot replace another: aggregation refuses two contributions with one key image, so one must go. A member cannot change a response once the collector holds it.',
      },
      {
        risk: 'Each question\'s number of responses is public, and whoever keeps the roster knows its members and often how each of them sees a question, so a response to a question few members answered can be matched to its author.',
        control: 'Show each question\'s responses out of the ring\'s size, publish a question\'s median only once well more members have responded to it than the threshold, and treat every value as visible to whoever keeps the roster: coarse steps hide a value only from those who do not know the facts behind it.',
      },
      {
        risk: 'The event grows with the roster\'s size times the responses, and relays cap event size, so a large roster that responds in full cannot publish one event.',
        control: 'Size the roster to the event limit of the relays in use, and do not promise a count that one event cannot carry.',
      },
      {
        risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or a rank between the steps such as 37, can single out its author, and shows whoever told a member which value to give whether they gave it.',
        control: 'Refuse a contribution that carries any metric but rank, or any rank but 0, 25, 50, 75, or 100, when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
      },
    ],
  },
]

// The written form each identifier page gives its subject, and each example's subject in it
const SUBJECT_FORMS: Array<{ event: EventTemplate, form: RegExp, subject: string }> = [
  { event: pulseAssertion, form: /^pulse:[a-z0-9.-]+:[a-z0-9-]+:\d{4}-(0[1-9]|1[0-2])$/, subject: `pulse:support.org.example:speak-up:${new Date(exampleNow * 1000).toISOString().slice(0, 7)}` },
  { event: forecastAssertion, form: /^forecast:[a-z0-9.-]+:[a-z0-9-]+:r[1-9]\d*$/, subject: 'forecast:panel.example:q-0042:r2' },
  { event: estimationAssertion, form: /^estimate:[a-z0-9.-]+:[a-z0-9-]+:r[1-9]\d*$/, subject: 'estimate:platform.org.example:item-42:r1' },
  { event: surveyAssertion, form: /^survey:[a-z0-9.-]+:[a-z0-9-]+:[a-z0-9-]+$/, subject: 'survey:branch.union.example:2026-conditions:workload' },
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

/** The key image is the third element of each veil-sig tag */
function keyImages(event: EventTemplate): string[] {
  return event.tags.filter(tag => tag[0] === 'veil-sig').map(tag => tag[2])
}

function key(byte: string): { priv: string, pub: string } {
  const priv = byte.repeat(32)
  return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
}

function verifyUnder(event: EventTemplate, profile: UseCaseProfile, options: VerifyUseCaseProfileOptions = {}) {
  return verifyUseCaseProfile(event, profile, {
    acceptedCircleIds: [computeCircleId(ring(event))],
    now: createdAt(event),
    expectedSubject: tagValue(event, 'd'),
    ...options,
  })
}

/**
 * Members contribute the given metrics about a subject, each in turn, under
 * the profile's own kind and k, from a ring of the given keys.
 */
function scoredUnder(
  profile: UseCaseProfile,
  subject: string,
  metrics: Array<Record<string, number>>,
  options: { bounds?: ContributionBounds, ringBytes?: string[], signers?: Array<{ priv: string, pub: string }> } = {},
): EventTemplate {
  const members = (options.ringBytes ?? ['e1', 'e2', 'e3', 'e4', 'e5', 'e6']).map(key)
  const circle: TrustCircle = createTrustCircle(members.map(member => member.pub))
  const signers = options.signers ?? members
  if (profile.kind === 30382) {
    const contributions = signers.slice(0, metrics.length).map((member, i) => contributeAssertion(
      circle, subject, metrics[i], member.priv, circle.members.indexOf(member.pub), { proofVersion: 'v2' },
    ))
    return { ...aggregateContributions(circle, subject, contributions, { proofVersion: 'v2', contributionBounds: options.bounds }), created_at: exampleNow }
  }
  const namespace = profile.subjectTagValue
  if (namespace === undefined) throw new Error(`${profile.id} has no k`)
  const contributions = signers.slice(0, metrics.length).map((member, i) => contributeIdentifierAssertion(
    circle, subject, namespace, metrics[i], member.priv, circle.members.indexOf(member.pub), { proofVersion: 'v2' },
  ))
  return { ...aggregateIdentifierContributions(circle, subject, namespace, contributions, { proofVersion: 'v2', contributionBounds: options.bounds }), created_at: exampleNow }
}

/** A subject the profile takes, outside every example ring: for the pubkey profile, a key of the ring scoredUnder forms */
function subjectFor(profile: UseCaseProfile, event: EventTemplate): string {
  return profile.kind === 30382 ? key('e1').pub : tagValue(event, 'd')
}

/** The deployment policy each page shows, around the example's own circle and subject */
function pagePolicy(event: EventTemplate, profile: UseCaseProfile, options: Partial<CreateDeploymentPolicyOptions> = {}) {
  return createDeploymentPolicy(profile, {
    acceptedCircleIds: [computeCircleId(ring(event))],
    expectedSubject: tagValue(event, 'd'),
    metricPolicies: RANK_POLICY,
    ...options,
  })
}

describe('measurement and pulse profiles', () => {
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

  it.each(STEPS)('$id states the steps of its rank', ({ id, steps }) => {
    const meaning = getUseCaseProfile(id)?.metrics[0]?.meaning ?? ''

    expect(meaning.endsWith(steps), meaning).toBe(true)
  })
})

describe('measurement and pulse profile controls', () => {
  it.each(ADDED_SHARED_CONTROLS)('a control added with these profiles is held word for word by $holders', ({ holders, control }) => {
    for (const { id } of SETTINGS) {
      const held = getUseCaseProfile(id)?.requiredControls ?? []
      const holds = held.some(item => item.risk === control.risk && item.control === control.control)
      expect(holds, id).toBe(holders.includes(id))
    }
  })

  it.each(SETTINGS)('$id holds the earlier controls it reuses word for word', ({ id }) => {
    const held = getUseCaseProfile(id)?.requiredControls ?? []

    for (const name of REUSED_BY[id]) expect(held, name).toContainEqual(REUSED_CONTROLS[name])
  })

  it.each(SPECIFIC_CONTROLS)('$id holds its own controls word for word, $total controls in all', ({ id, total, controls }) => {
    const held = getUseCaseProfile(id)?.requiredControls ?? []

    for (const control of controls) expect(held).toContainEqual(control)
    expect(held).toHaveLength(total)
  })
})

describe('peer bonus score limitations', () => {
  it.each([
    'It does not require the round key to be in the ring: the profile reports whether it is, and passes a score about a key outside the ring with nothing set aside.',
    'It does not work with `rejectSubjectInRing` on a bare `verifyProof`: the teammate is a ring member by design, so that option turns away every peer bonus score.',
  ])('holds the limitation word for word: %s', (limitation) => {
    expect(getUseCaseProfile('peer-bonus-scores')?.proofLimitations).toContain(limitation)
  })
})

describe('measurement and pulse examples', () => {
  it.each(EXAMPLES)('the $id example verifies under its own profile', ({ event, profile }) => {
    const verification = verifyUnder(event, profile)

    expect(verification.errors).toStrictEqual([])
    expect(verification.valid).toBe(true)
  })

  it.each(IDENTIFIER_EXAMPLES)('the $id example has three signers from a ring of eight', ({ event }) => {
    const proof = verifyProof(event, { requireProofVersion: 'v2', requireAggregate: 'median' })

    expect(proof.valid, proof.errors.join('; ')).toBe(true)
    expect([proof.distinctSigners, proof.circleSize, proof.subjectInRing]).toStrictEqual([3, 8, false])
    expect(proof.distinctSigners).toBeLessThan(proof.circleSize)
    expect(event.tags.find(tag => tag[0] === 'veil-threshold')).toStrictEqual(['veil-threshold', '3', '8'])
  })

  it('the peer bonus example has four signers from a ring of eight that holds the teammate, who does not sign', () => {
    const proof = verifyProof(peerAssertion, { requireProofVersion: 'v2', requireAggregate: 'median' })
    const teammate = tagValue(peerAssertion, 'd')

    expect(proof.valid, proof.errors.join('; ')).toBe(true)
    expect(ring(peerAssertion)).toContain(teammate)
    expect([proof.distinctSigners, proof.independentSigners, proof.circleSize, proof.subjectInRing]).toStrictEqual([4, 3, 8, true])
    expect(proof.distinctSigners).toBeLessThan(proof.circleSize - 1)
    expect(peerAssertion.tags.find(tag => tag[0] === 'veil-threshold')).toStrictEqual(['veil-threshold', '4', '8'])
  })

  it.each(EXAMPLES)('the $id example publishes rank and no other metric', ({ event }) => {
    const metrics = event.tags.map(tag => tag[0]).filter(name => !['d', 'p', 'e', 'a', 'k'].includes(name) && !name.startsWith('veil-'))

    expect(metrics).toStrictEqual(['rank'])
  })

  it.each(IDENTIFIER_EXAMPLES)('the $id example publishes under its profile\'s k', ({ event, profile }) => {
    expect(tagValue(event, 'k')).toBe(profile.subjectTagValue)
  })

  it.each(SUBJECT_FORMS)('an example subject is written in its page\'s form: $subject', ({ event, form, subject }) => {
    expect(tagValue(event, 'd')).toBe(subject)
    expect(subject).toMatch(form)
  })

  it('writes the peer bonus subject as a lowercase hex key in d and p', () => {
    const teammate = tagValue(peerAssertion, 'd')

    expect(canonicalPubkeySubject(teammate)).toBe(teammate)
    expect(tagValue(peerAssertion, 'p')).toBe(teammate)
  })

  it.each(EXAMPLES)('the $id example is turned away when the verifier expects another subject', ({ event, profile }) => {
    const subject = tagValue(event, 'd')
    const other = profile.kind === 30382 ? 'f'.repeat(64) : `${subject.slice(0, subject.lastIndexOf(':'))}:other`
    const verification = verifyUnder(event, profile, { expectedSubject: other })

    expect(verification.valid).toBe(false)
    expect((verification.issues ?? []).map(issue => issue.code)).toContain('profile.subject_mismatch')
  })
})

describe('measurement and pulse profiles count each signer\'s rank', () => {
  it.each(EXAMPLES)('the $id profile counts the signers who each gave a rank', ({ event, profile }) => {
    const ranks = profile.kind === 30382 ? [{ rank: 100 }, { rank: 50 }, { rank: 0 }, { rank: 50 }] : [{ rank: 100 }, { rank: 50 }, { rank: 0 }]
    const signers = profile.kind === 30382 ? ['e2', 'e3', 'e4', 'e5'].map(key) : undefined
    const verification = verifyUnder(scoredUnder(profile, subjectFor(profile, event), ranks, { signers }), profile)

    expect(verification.errors).toStrictEqual([])
    expect(verification.valid).toBe(true)
  })

  it.each(EXAMPLES)('the $id profile turns away a proof in which a signer gave no rank', ({ event, profile }) => {
    const signers = profile.kind === 30382 ? ['e2', 'e3', 'e4', 'e5'].map(key) : undefined
    const verification = verifyUnder(scoredUnder(profile, subjectFor(profile, event), [{ rank: 100 }, { rank: 100 }, { rank: 100 }, {}], { signers }), profile)

    expect(verification.valid).toBe(false)
    expect(verification.errors.join('; ')).toContain('rank')
  })

  it.each(EXAMPLES)('the $id profile\'s bound checks the range, not the steps', ({ event, profile }) => {
    const signers = profile.kind === 30382 ? ['e2', 'e3', 'e4', 'e5'].map(key) : undefined
    const verification = verifyUnder(scoredUnder(profile, subjectFor(profile, event), [{ rank: 100 }, { rank: 37 }, { rank: 50 }, { rank: 50 }], { signers }), profile)

    expect(verification.errors).toStrictEqual([])
    expect(verification.valid).toBe(true)
  })

  it.each(EXAMPLES)('aggregating under the $id profile\'s bound refuses a contribution without a rank', ({ event, profile }) => {
    const bound = profile.metrics[0]?.contribution
    if (bound === undefined) throw new Error(`${profile.id} has no bound on rank`)
    const signers = profile.kind === 30382 ? ['e2', 'e3', 'e4', 'e5'].map(key) : undefined

    expect(() => scoredUnder(profile, subjectFor(profile, event), [{ rank: 100 }, { rank: 100 }, {}], { bounds: { rank: bound }, signers }))
      .toThrow('Contribution index 2 metric "rank" is missing, as the contribution bounds require')
  })
})

describe('a teammate scored from the ring that holds their round key', () => {
  const team = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8'].map(key)
  const teammate = team[0].pub

  function scoredBy(count: number): EventTemplate {
    return scoredUnder(PEER_BONUS_SCORES_PROFILE, teammate, Array.from({ length: count }, () => ({ rank: 100 })), {
      ringBytes: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8'],
      signers: team.slice(1),
    })
  }

  it('needs four signers under the threshold of three, as one signature is set aside', () => {
    const three = verifyUnder(scoredBy(3), PEER_BONUS_SCORES_PROFILE)
    const four = verifyUnder(scoredBy(4), PEER_BONUS_SCORES_PROFILE)

    expect(three.valid).toBe(false)
    expect(three.errors.join('; ')).toContain('once one is set aside')
    expect(four.errors).toStrictEqual([])
    expect(four.events[0]?.proof).toMatchObject({ subjectInRing: true, distinctSigners: 4, independentSigners: 3 })
  })

  it('needs six signers under a threshold raised to five', () => {
    const five = verifyUnder(scoredBy(5), PEER_BONUS_SCORES_PROFILE, { minDistinctSigners: 5 })
    const six = verifyUnder(scoredBy(6), PEER_BONUS_SCORES_PROFILE, { minDistinctSigners: 5 })

    expect(five.valid).toBe(false)
    expect(six.errors).toStrictEqual([])
    expect(six.valid).toBe(true)
  })

  it('passes the profile for a key outside the ring, with subjectInRing false and nothing set aside', () => {
    const outside = key('9f').pub
    const event = scoredUnder(PEER_BONUS_SCORES_PROFILE, outside, [{ rank: 50 }, { rank: 50 }, { rank: 50 }], {
      ringBytes: ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8'],
      signers: team.slice(1),
    })
    const verification = verifyUnder(event, PEER_BONUS_SCORES_PROFILE)

    expect(ring(event)).not.toContain(outside)
    expect(verification.errors).toStrictEqual([])
    expect(verification.valid).toBe(true)
    expect(verification.events[0]?.proof).toMatchObject({ subjectInRing: false, distinctSigners: 3, independentSigners: 3 })
  })

  it('has no score of the teammate\'s own made by the builders', () => {
    const circle = createTrustCircle(team.map(member => member.pub))

    expect(() => contributeAssertion(circle, teammate, { rank: 100 }, team[0].priv, circle.members.indexOf(teammate), { proofVersion: 'v2' }))
      .toThrow('A circle member cannot contribute to an assertion about themselves')
  })
})

describe('the deployment policy each page shows', () => {
  const publisher = key('f1')
  const otherPublisher = key('f2')

  it.each(IDENTIFIER_EXAMPLES)('the $id example\'s three signers fail the page\'s threshold of five and meet the profile\'s', ({ event, profile }) => {
    const raised = verifyDeploymentPolicy(event, pagePolicy(event, profile, { minDistinctSigners: 5 }), { now: createdAt(event) })
    const asProfile = verifyDeploymentPolicy(event, pagePolicy(event, profile), { now: createdAt(event) })

    expect(raised.decision).toBe('reject')
    expect(raised.errors.join('; ')).toContain('fewer than 5 distinct signers')
    expect(asProfile.errors).toStrictEqual([])
    expect(asProfile.decision).toBe('accept')
  })

  it('the peer bonus page\'s policy keeps the profile\'s threshold, which the example\'s four signers meet', () => {
    const decision = verifyDeploymentPolicy(peerAssertion, pagePolicy(peerAssertion, PEER_BONUS_SCORES_PROFILE, { rejectUnknownMetrics: true }), { now: createdAt(peerAssertion) })

    expect(decision.errors).toStrictEqual([])
    expect(decision.decision).toBe('accept')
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

  it.each(EXAMPLES)('the $id example goes stale after five minutes unless the policy raises maxAgeSeconds', ({ event, profile }) => {
    const at = createdAt(event)
    const inWindow = verifyDeploymentPolicy(event, pagePolicy(event, profile), { now: at + 300 })
    const stale = verifyDeploymentPolicy(event, pagePolicy(event, profile), { now: at + 301 })
    const raised = verifyDeploymentPolicy(event, pagePolicy(event, profile, { maxAgeSeconds: 30 * DAY }), { now: at + 29 * DAY })

    expect(inWindow.decision).toBe('accept')
    expect(stale.decision).toBe('reject')
    expect(raised.errors).toStrictEqual([])
    expect(raised.decision).toBe('accept')
  })

  it.each(EXAMPLES)('the $id policy that refuses unknown metrics must name rank in metricPolicies', ({ event, profile }) => {
    const named = verifyDeploymentPolicy(event, pagePolicy(event, profile, { rejectUnknownMetrics: true }), { now: createdAt(event) })
    const alone = verifyDeploymentPolicy(event, pagePolicy(event, profile, { metricPolicies: {}, rejectUnknownMetrics: true }), { now: createdAt(event) })

    expect(named.decision).toBe('accept')
    expect(alone.decision).toBe('reject')
  })
})

describe('a new period, round, session, or survey', () => {
  it.each(IDENTIFIER_EXAMPLES)('the $id profile gives one ring the same key images for one subject twice, and none in common for a new ring', ({ event, profile }) => {
    const subject = tagValue(event, 'd')
    const first = scoredUnder(profile, subject, [{ rank: 100 }, { rank: 50 }, { rank: 0 }])
    const again = scoredUnder(profile, subject, [{ rank: 0 }, { rank: 100 }, { rank: 50 }])
    const ownRing = scoredUnder(profile, subject, [{ rank: 0 }, { rank: 100 }, { rank: 50 }], { ringBytes: ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'] })

    expect(keyImages(again)).toStrictEqual(keyImages(first))
    expect(keyImages(ownRing).filter(image => keyImages(first).includes(image))).toStrictEqual([])
  })

  it.each(IDENTIFIER_EXAMPLES)('the $id profile gives one member new key images for a new subject from the same ring', ({ event, profile }) => {
    const subject = tagValue(event, 'd')
    const next = `${subject.slice(0, subject.lastIndexOf(':'))}:next`
    const first = scoredUnder(profile, subject, [{ rank: 100 }, { rank: 50 }, { rank: 0 }])
    const second = scoredUnder(profile, next, [{ rank: 100 }, { rank: 50 }, { rank: 0 }])

    expect(keyImages(second).filter(image => keyImages(first).includes(image))).toStrictEqual([])
  })
})

describe('a second survey response from one member', () => {
  const members = ['e1', 'e2', 'e3', 'e4', 'e5', 'e6'].map(key)
  const circle = createTrustCircle(members.map(member => member.pub))
  const subject = tagValue(surveyAssertion, 'd')
  const namespace = MEMBER_SURVEYS_PROFILE.subjectTagValue as string
  const respond = (member: { priv: string, pub: string }, rank: number) =>
    contributeIdentifierAssertion(circle, subject, namespace, { rank }, member.priv, circle.members.indexOf(member.pub), { proofVersion: 'v2' })

  /** The ranks each veil-sig tag of an event signs, in ascending order */
  const signedRanks = (event: EventTemplate) => event.tags
    .filter(tag => tag[0] === 'veil-sig')
    .map(tag => (JSON.parse((JSON.parse(tag[1]) as { message: string }).message) as { metrics: { rank: number } }).metrics.rank)
    .sort((a, b) => a - b)

  it('carries the key image of the member\'s first response', () => {
    expect(respond(members[0], 75).keyImage).toBe(respond(members[0], 25).keyImage)
  })

  it('signs no time, so nothing signed orders two responses from one member', () => {
    const message = JSON.parse(respond(members[0], 25).signature.message) as Record<string, unknown>

    expect(Object.keys(message).sort()).toStrictEqual(['circleId', 'kind', 'metrics', 'proofVersion', 'subject', 'subjectTag', 'subjectTagValue'])
  })

  it('is refused by aggregation beside the first, and the first aggregates without it', () => {
    const first = respond(members[0], 25)
    const second = respond(members[0], 75)
    const others = [respond(members[1], 50), respond(members[2], 100)]

    expect(() => aggregateIdentifierContributions(circle, subject, namespace, [first, second, ...others], { proofVersion: 'v2' }))
      .toThrow('Duplicate key image detected')
    const kept = { ...aggregateIdentifierContributions(circle, subject, namespace, [first, ...others], { proofVersion: 'v2' }), created_at: exampleNow }
    expect(signedRanks(kept)).toStrictEqual([25, 50, 100])
    expect(verifyUnder(kept, MEMBER_SURVEYS_PROFILE).valid).toBe(true)
  })
})
