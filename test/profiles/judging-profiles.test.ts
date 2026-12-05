import { computeKeyImage } from '@forgesworn/ring-sig'
import { describe, expect, it } from 'vitest'
import { assertion as markingAssertion, markingEvent } from '../../examples/use-cases/blind-marking-peer-assessment.js'
import { assertion as entryAssertion, claim, claimLinks } from '../../examples/use-cases/claimable-anonymous-entries.js'
import { assertion as contestAssertion, roundEvent } from '../../examples/use-cases/competition-hackathon-entries.js'
import { assertion as reportAssertion } from '../../examples/use-cases/referee-reports-reviewer-pool.js'
import { assertion as referenceAssertion } from '../../examples/use-cases/reference-checks.js'
import { exampleKeys, exampleNow, memberIndex } from '../../examples/use-cases/_shared.js'
import type { ExampleKey } from '../../examples/use-cases/_shared.js'
import {
  BLIND_MARKING_PEER_ASSESSMENT_PROFILE,
  CLAIMABLE_ANONYMOUS_ENTRIES_PROFILE,
  COMPETITION_HACKATHON_ENTRIES_PROFILE,
  REFEREE_REPORTS_REVIEWER_POOL_PROFILE,
  REFERENCE_CHECKS_PROFILE,
  aggregateContributions,
  aggregateEventContributions,
  canonicalEventSubject,
  canonicalPubkeySubject,
  computeCircleId,
  computeEventId,
  contributeAssertion,
  contributeEventAssertion,
  createDeploymentPolicy,
  createTrustCircle,
  electionIdV2,
  getUseCaseProfile,
  signEvent,
  validateUseCaseProfileDefinition,
  verifyDeploymentPolicy,
  verifyProof,
  verifySignedEvent,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type {
  ContributionBounds,
  CreateDeploymentPolicyOptions,
  EventTemplate,
  ProofVersion,
  SignedEvent,
  UseCaseProfile,
  VerifyUseCaseProfileOptions,
} from '../../src/index.js'

const SCORE = { min: 0, max: 100, integer: true, required: true }
const EXACTLY_ONE = { min: 1, max: 1, integer: true, required: true }
const GROUP = 'Judging and assessment'
const DAY = 24 * 60 * 60
const SCOPE = 'entries.prize.example-2026'

// What a verifier relies on, for each profile added with the judging and
// assessment use cases. Changing any of these changes what a published proof
// means to the profile, so it should fail here first.
const SETTINGS = [
  { id: 'competition-hackathon-entries', title: 'Competition and hackathon entries', kind: 30383, subjectTag: 'e', subjectTagValue: null, subjectFormats: ['event'], aggregate: 'median', metrics: [{ name: 'rank', direction: 'higher-is-better', contribution: SCORE }], group: GROUP },
  { id: 'blind-marking-peer-assessment', title: 'Blind marking and peer assessment', kind: 30383, subjectTag: 'e', subjectTagValue: null, subjectFormats: ['event'], aggregate: 'median', metrics: [{ name: 'rank', direction: 'higher-is-better', contribution: SCORE }], group: GROUP },
  { id: 'referee-reports-reviewer-pool', title: 'Referee reports with a proven reviewer pool', kind: 30383, subjectTag: 'e', subjectTagValue: null, subjectFormats: ['event'], aggregate: 'sum', metrics: [{ name: 'rank', direction: 'count', contribution: EXACTLY_ONE }], group: GROUP },
  { id: 'reference-checks', title: 'Reference checks', kind: 30382, subjectTag: 'p', subjectTagValue: null, subjectFormats: ['pubkey'], aggregate: 'median', metrics: [{ name: 'rank', direction: 'higher-is-better', contribution: SCORE }], group: GROUP },
  { id: 'claimable-anonymous-entries', title: 'Anonymous entries, claimable later', kind: 30383, subjectTag: 'e', subjectTagValue: null, subjectFormats: ['event'], aggregate: 'sum', metrics: [{ name: 'rank', direction: 'count', contribution: EXACTLY_ONE }], group: GROUP },
]

// What each profile's rank means, word for word
const MEANINGS: Array<{ id: string, meaning: string }> = [
  { id: 'competition-hackathon-entries', meaning: 'The judge\'s score of the entry under the criteria the contest publishes, in coarse steps because every contributed value is public: 100 outstanding, 75 strong, 50 sound, 25 weak, 0 does not meet the criteria. The published rank is the median of the scores.' },
  { id: 'blind-marking-peer-assessment', meaning: 'The band the submission falls in under the marking scheme the course publishes, from the marker\'s own reading, in coarse steps because every contributed value is public: 100 excellent, 75 good, 50 satisfactory, 25 weak, 0 fail. The published rank is the median of the marks.' },
  { id: 'referee-reports-reviewer-pool', meaning: 'Count of pool keys that stand behind the report: a reviewer who wrote it, alone or with others, contributes exactly 1, and the sum is the number of distinct pool keys that signed. Bounded to 0-100 by rank validation.' },
  { id: 'reference-checks', meaning: 'Whether the referee, from their own work with the candidate, would recommend the candidate for the role the check names, in coarse steps because every contributed value is public: 100 would recommend, 50 would with reservations, 0 would not. The published rank is the median of the scores.' },
  { id: 'claimable-anonymous-entries', meaning: 'Count of entrant keys that stand behind the submission: each entrant who made it contributes exactly 1, and the sum is the number of distinct entrant keys that signed, one for a solo entry. Bounded to 0-100 by rank validation.' },
]

const SCORES = ['competition-hackathon-entries', 'blind-marking-peer-assessment', 'reference-checks']
const COUNTS = ['referee-reports-reviewer-pool', 'claimable-anonymous-entries']

// The controls added with these profiles, word for word, and the profiles that hold each
const ADDED_SHARED_CONTROLS = [
  {
    holders: ['competition-hackathon-entries', 'blind-marking-peer-assessment', 'reference-checks'],
    control: {
      risk: 'A panel of judges, markers, or referees is small and often published, so a median over a few scores can be matched to its authors by anyone who knows the panel.',
      control: 'Publish a score only once well more members have scored than the threshold, and treat every value as visible to whoever knows the panel: coarse steps hide a value only from those who do not know the facts behind it.',
    },
  },
  {
    holders: ['competition-hackathon-entries', 'blind-marking-peer-assessment'],
    control: {
      risk: 'The ring hides which member gave which score, a member with a conflict of interest included, so the proof cannot show that a member recused.',
      control: 'Have each member declare their conflicts before scoring opens and score no subject they declared a conflict with, and record each recusal outside the proof. Where a recusal must be shown, form that subject\'s ring without the member, from keys used in that ring only.',
    },
  },
  {
    holders: ['competition-hackathon-entries', 'blind-marking-peer-assessment'],
    control: {
      risk: 'A score of an entry or a submission can read as a judgement of whoever made it, and is personal data where that is an identifiable person.',
      control: 'Present the score as the panel\'s opinion, not a finding. Keep the evidence behind it and any appeal in a governed process, publish on public relays only where that process decides to, and give whoever made the work a route to respond.',
    },
  },
  {
    holders: ['competition-hackathon-entries', 'blind-marking-peer-assessment'],
    control: {
      risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or a rank between the steps such as 37, can single out its author, and shows whoever told a member which value to give whether they gave it.',
      control: 'Refuse a contribution that carries any metric but rank, or any rank but 0, 25, 50, 75, or 100, when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
    },
  },
]

// Controls these profiles take from earlier profiles, word for word
const REUSED_CONTROLS = {
  scorerKey: {
    risk: 'A ring key is a receipt: it shows whether its holder scored and what they gave, so whoever is scored, or anyone else with power over the members, can press each of them to show theirs. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
    control: 'Have each member score with a fresh random key for each round, not one derived from a key they keep, and destroy it once the scores are collected. Destroying keys protects those who scored only while those who did not destroy theirs too, as a member who keeps one can clear themselves and narrow down the rest. Form a new ring for the next round, name its circle in the deployment policy, and treat a demand to show a ring key as retaliation.',
  },
  separateValues: {
    risk: 'One ring gives values for several questions or items, and a collector that receives a member\'s values together can link them, though their key images do not: a set of values is far more distinctive than one, so in a small ring it can single out its author.',
    control: 'Collect each value apart from the member\'s others, over a channel that does not show the sender or tie one value to the next.',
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
  subjectRing: {
    risk: 'A ring formed for one subject is the list of members who dealt with it, so it shows how many there are, and a key it shares with another ring links the two.',
    control: 'Accept only the circle formed for the subject in hand, in a deployment policy for that subject, and have members enrol keys used in that ring only.',
  },
  steps: {
    risk: 'Every contributed value is public and the profile\'s bound checks only the range, so a second metric, or a rank between the steps such as 37, can single out its author, and shows whoever told a member which value to give whether they gave it.',
    control: 'Refuse a contribution that carries any metric but rank, or any rank but 0, 50, or 100, when collecting. The profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
  },
  countMetric: {
    risk: 'Every contributed value is public, so a second metric in a contribution can single out its author.',
    control: 'Refuse a contribution that carries any metric but rank when collecting. The profile bounds rank to exactly 1 and requires it of every signer, and the profile verifier refuses an assertion that holds a signed metric the profile does not list, unless the deployment policy names it in metricPolicies.',
  },
  countSize: {
    risk: 'Every signature carries one response per ring member, so the event grows with the size of the ring times the signers, and relays cap event size.',
    control: 'Size the ring to the event limit of the relays in use, and do not promise a count that one event cannot carry.',
  },
}
const REUSED_BY: Record<string, Array<keyof typeof REUSED_CONTROLS>> = {
  'competition-hackathon-entries': ['scorerKey', 'separateValues', 'freshness', 'publicRing', 'ownCircle'],
  'blind-marking-peer-assessment': ['scorerKey', 'separateValues', 'freshness', 'publicRing', 'ownCircle'],
  'referee-reports-reviewer-pool': ['countMetric', 'countSize', 'ownCircle'],
  'reference-checks': ['opinion', 'subjectRing', 'scorerKey', 'steps', 'freshness', 'publicRing', 'ownCircle'],
  'claimable-anonymous-entries': ['countMetric', 'countSize', 'ownCircle'],
}

// The controls each profile holds alone, word for word, and how many controls it holds in all
const SPECIFIC_CONTROLS: Array<{ id: string, total: number, controls: Array<{ risk: string, control: string }> }> = [
  {
    id: 'competition-hackathon-entries',
    total: 16,
    controls: [
      {
        risk: 'An entry\'s own event id is known from the moment it is posted, and a contribution signs no time, so a judge could sign a score before judging opens.',
        control: 'Have the organiser publish, when a round\'s judging opens, one event for each entry in the round, holding the entry\'s own event id or the hash of its files, which each entrant can check, and a value drawn at random, so that nobody can know the event\'s id before then. Judges score that event. That the organiser kept it back until judging opened is the organiser\'s promise.',
      },
      {
        risk: 'The subject is an event id, so a score of another entry, or of another round\'s event for the same entry, passes the format check.',
        control: 'Pin the id of the round\'s event for the entry the verifier asks about as the expected subject, and judge each round under a new event and a new ring.',
      },
      {
        risk: 'Entrants and sponsors can lobby or retaliate against a judge they can tie to a score, and a judge\'s notes can show who wrote them.',
        control: 'Publish the panel and the criteria, not which judge scored which entry, and keep the judges\' notes out of the assertion.',
      },
    ],
  },
  {
    id: 'blind-marking-peer-assessment',
    total: 18,
    controls: [
      {
        risk: 'Double marking has two markers, below the profile\'s threshold of three, and each of two markers can read the other\'s mark from the pair.',
        control: 'Have at least three markers mark each submission, which is half as much marking again as double marking, and settle a wide spread by marking again in a new round, not by asking who gave which mark.',
      },
      {
        risk: 'The subject is an event id, so a mark of another submission, or of another round\'s event for the same submission, passes the format check.',
        control: 'Have the school publish, when a round of marking opens, one event for each submission, holding its candidate number, the hash of the submitted file, and a value drawn at random, so that nobody can know its id before then. Markers mark that event, a verifier pins it as the expected subject, and each round of marking has a new event and a new ring.',
      },
      {
        risk: 'A marker who learns whose submission it is no longer marks blind, and a name in the marking event or the file shows it.',
        control: 'Put only the candidate number in the marking event, keep the list of whose number is whose with the school, out of the markers\' reach, and take names out of the files.',
      },
      {
        risk: 'In peer assessment the markers are the cohort, so a student could mark their own submission, and the verifier cannot tell, as the subject is an event.',
        control: 'Split the cohort into groups, form a ring of fresh keys for each group, and give each group only other groups\' submissions to mark, so that no student is in the ring that marks their own work.',
      },
      {
        risk: 'A key image stops a marker marking one submission twice, not marking every friend\'s submission high, and markers can agree to lift one another.',
        control: 'Share submissions out at random among the markers of a ring, keep the share-out from the students until marks are confirmed, and moderate a sample.',
      },
    ],
  },
  {
    id: 'referee-reports-reviewer-pool',
    total: 16,
    controls: [
      {
        risk: 'The proof names the report only by its event id, while readers are shown its text.',
        control: 'Fetch the report event, check that its id is the subject and its signature is valid, check that it names the paper and the round, and show readers that event, not a copy or an edited version.',
      },
      {
        risk: 'A report a reviewer writes alone carries one signature, below the profile\'s threshold of three, and one signature is one pool key\'s word.',
        control: 'Set minDistinctSigners to 1 for a report the chair assigned to one reviewer and keep three for joint reports. Choose the threshold before checking the proof and show it beside each report.',
      },
      {
        risk: 'The chair assigns papers and receives reports, so it knows who wrote each one, and anyone who knows which reviewers had a paper can narrow its reports to those few.',
        control: 'Form the ring from the whole pool for the round, not from a paper\'s reviewers, and keep paper assignments within the committee.',
      },
      {
        risk: 'The ring hides which pool key signed, a reviewer with a conflict of interest included, so the proof cannot show that a conflicted reviewer stayed out, and any key of the pool can sign any report.',
        control: 'Take conflict declarations before assigning papers, assign no paper to a reviewer with a declared conflict, and publish only reports the chair received from a paper\'s assigned reviewers, under a key named in acceptedPublishers.',
      },
      {
        risk: 'A report\'s wording, expertise, and sources can point to its writer whatever the ring hides, and a paper\'s authors can retaliate against a writer they identify.',
        control: 'Have reviewers keep names, citations of their own work, and phrases they are known for out of a report, and publish reports only after the venue\'s decision.',
      },
      {
        risk: 'A ring key is a receipt: a reviewer who did not sign a report can prove it, and a key seized later shows which reports it signed, so whoever can press every reviewer in the pool can find who signed. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
        control: 'Have each reviewer enrol a fresh random key for the round\'s pool, not one derived from a key they keep, form a new pool ring for each round, and have reviewers destroy their keys once the round\'s reports are published. Destroying keys protects those who signed only while those who did not destroy theirs too, as a member who keeps one can clear themselves and narrow down the rest. Do not rely on the proof where reviewers can be made to show their keys.',
      },
      {
        risk: 'One ring signs many reports in a round, and a collector that receives a reviewer\'s signatures together, or sees who sends each, can link them.',
        control: 'Collect signatures through the chair, which already knows who wrote each report, over a channel no one else can watch, and keep no record of them outside the review system.',
      },
      {
        risk: 'A report is its writers\' opinion of a paper and can read as a judgement of its authors, who are identifiable people.',
        control: 'Present a report as its writers\' opinion, not a finding, publish it with the venue\'s decision and the authors\' response where the venue takes one, and keep appeals in the venue\'s own process.',
      },
      {
        risk: 'Under the profile\'s 300-second window a report\'s count goes stale five minutes after its created_at, and a NIP-40 expiration bounds its life only while the publisher is pinned, as the circle does not sign the tag.',
        control: 'Raise maxAgeSeconds in the deployment policy to how long a report should stand, such as while the review is open to readers, and name the chair\'s publishing key in acceptedPublishers.',
      },
    ],
  },
  {
    id: 'reference-checks',
    total: 16,
    controls: [
      {
        risk: 'The candidate nominated every referee in the ring, so a value hides only among those it named, the count shows how many of them scored, and a candidate who knows which referee had cause to give a low value can match it.',
        control: 'Ask for at least five referees, as with three each value hides among only three people the candidate chose, and read a score only once at least four have scored.',
      },
      {
        risk: 'The candidate chooses the referees, so it can nominate friends, or keys it holds itself under other names, and the verifier sets no signature aside for a fresh key the candidate holds.',
        control: 'Have the employer, not the candidate, reach each referee through an organisation where they worked with the candidate, ask how each knows the candidate, check that each is a different person, and take each referee\'s fresh key from the referee.',
      },
      {
        risk: 'The profile reports whether the candidate\'s own key is in the ring, and sets one signature aside where it is, as it may be the candidate\'s own.',
        control: 'Keep the candidate\'s key out of the ring, check that proof.subjectInRing is false, and treat a check whose ring holds the candidate\'s key as formed wrongly.',
      },
      {
        risk: 'A score of a candidate\'s key is personal data that could follow them to every later employer, and a publisher\'s next check of the same candidate replaces its last one on relays.',
        control: 'Hand each check\'s assertion to the employer that asked for it over a private channel rather than a public relay, and keep it with the hiring decision it was for.',
      },
    ],
  },
  {
    id: 'claimable-anonymous-entries',
    total: 18,
    controls: [
      {
        risk: 'The proof names the submission only by its event id, while the judges are shown its content.',
        control: 'Post each submission under a throwaway key, fetch the submission event, check that its id is the subject and its signature is valid, and show the judges that event, not a copy.',
      },
      {
        risk: 'A claim can be checked only against an entry signed under the contest\'s scope, and the deployment policy does not check the scope.',
        control: 'Form the entrants\' circle with a scope used for this contest only, aggregate with that circle, which refuses a contribution signed under any other, and check that an entry\'s veil-scope is the contest\'s before accepting it.',
      },
      {
        risk: 'A claim ties an entry to its claimant only where its one signature was made with a ring key that signed the entry, and the claimant published it.',
        control: 'Accept a claim only where it verifies with proof v2, the sum aggregate, and the profile\'s bound, names the entry\'s kind and subject under the contest\'s scope, has a ring of exactly two keys, one from the entry\'s ring and the other the key that published the claim, which is not in the entry\'s ring, and carries one signature, whose key image the entry holds.',
      },
      {
        risk: 'A claim is a choice the author makes, and anyone who can press the author can make them claim, or make an entrant who did not sign prove it, while a lost ring key can never claim.',
        control: 'Never require a claim, do not rely on an entry\'s cover where entrants can be made to show their keys, and tell entrants before they enter that a lost ring key can never claim.',
      },
      {
        risk: 'A ring key is a receipt: whoever holds an entrant\'s key can show which entries it signed, or that it signed none, and an author must keep theirs to claim. Nobody can check that a key was destroyed, and one derived from a key the member keeps can be derived again.',
        control: 'Have each entrant sign with a fresh random key enrolled for the contest only, not one derived from a key they keep. An entrant who will never claim can destroy theirs once judging closes, which protects them only while the others do too, as an entrant who keeps one can clear themselves and narrow down the rest. An author who keeps theirs to claim later keeps a receipt that anyone who seizes it, or can press them, can use, so guard it as a signing key.',
      },
      {
        risk: 'Whoever holds a ring key can claim its entries, so a shared or stolen key can name someone else for the same entry and key image.',
        control: 'Group valid claims by the accepted entry\'s id and the key image. Resolve different named keys in the same group under the contest\'s rules. Co-authors can claim separately with different key images.',
      },
      {
        risk: 'A claim reveals the entry-signing ring key that named the claimant. Claim information can help people with other knowledge identify authors of unclaimed work.',
        control: 'Keep the ring well wider than the expected claims. Publish who entered only where entrants accept that claims can reveal more when combined with other information.',
      },
      {
        risk: 'A solo entry carries one signature, below the profile\'s threshold of three.',
        control: 'Set minDistinctSigners to 1 for submissions eligible to be solo under the contest rules before checking the proof. Show the threshold beside the entry. One signature establishes that one ring key signed.',
      },
      {
        risk: 'A key image stops one key signing a submission twice, not signing several, so nothing in the proof holds an entrant to one entry.',
        control: 'Where the rules allow one entry each, check it outside the proof, such as when prizes are claimed, and do not read the number of entries as the number of entrants.',
      },
      {
        risk: 'A collector that sees who sends a submission or a signature knows who entered it, and the work\'s wording, metadata, or timing can name its author.',
        control: 'Take submissions and signatures over a channel that does not show the sender, keep no record of senders, network addresses, or arrival times, and take names and metadata out of the work.',
      },
      {
        risk: 'Under the profile\'s 300-second window an entry goes stale five minutes after its created_at, while judging, and any claim, come later.',
        control: 'Raise maxAgeSeconds in the deployment policy to cover judging, name the organiser\'s key in acceptedPublishers, keep a copy of each entry as accepted, and check a later claim against that copy.',
      },
    ],
  },
]

// Each profile's own limitations and failure policy, word for word, after the common ones
const OWN_LIMITS: Array<{ id: string, limitations: string[], failure: string }> = [
  {
    id: 'competition-hackathon-entries',
    limitations: [
      'It does not show the entry is good, or the result fair: the median is the opinion of the judges who scored it.',
      'It does not show that a judge with a conflict of interest stayed out: the ring hides which judge gave which score.',
      'It does not show that the judges scored after judging opened, or that they read the entry: a contribution signs no time, so that rests on the organiser keeping the round\'s event back until then.',
      'It does not hide who scored from an entrant who knows the panel and how each judge sees its work, where few judges scored: coarse steps hide a value only from those who do not know the facts behind it.',
      'It does not hide who scored when every member of the ring scores, or from a collector that knows who sent each score.',
    ],
    failure: 'Reject an assertion whose subject is not the round\'s event for the entry the verifier asked about, and treat the median as the panel\'s opinion of the entry in that round, not as a finding about whoever made it.',
  },
  {
    id: 'blind-marking-peer-assessment',
    limitations: [
      'It does not show the mark is right, or that the markers marked independently: the median is the opinion of the markers who marked.',
      'It does not show which marker gave which mark, so a marker cannot be asked to explain their own mark unless they choose to say.',
      'It does not show that a marker with a conflict of interest stayed out, that no student marked their own work, or that markers did not agree to lift one another\'s friends: that rests on how rings are formed and submissions shared out.',
      'It does not hide who marked from a student or a module leader who knows the markers and how each marks, where few marked: coarse steps hide a value only from those who do not know the facts behind it.',
      'It does not hide who marked when every member of the ring marks, or from a collector that knows who sent each mark.',
    ],
    failure: 'Reject an assertion whose subject is not the marking event for the submission and round the verifier asked about, and treat the median as the markers\' opinion, one input to the mark the examining board confirms.',
  },
  {
    id: 'referee-reports-reviewer-pool',
    limitations: [
      'It does not show who wrote the report, that its writer had the paper, or that the report is right: any key of the pool can sign any report.',
      'It does not hide the writer from the chair, who assigned the paper and received the report, or from anyone who knows which reviewers had the paper: the ring hides them only among the pool.',
      'It does not show that a reviewer with a conflict of interest stayed out: the ring hides which key signed.',
      'It does not hide a writer whose wording, expertise, or sources point to them, and a reviewer who did not sign a report can prove it.',
      'It does not hide who signed from a collector that knows who sent each signature.',
    ],
    failure: 'Treat the proof as showing that keys of the round\'s reviewer pool signed the report, not who wrote it, that its writers had the paper, or that the report is right.',
  },
  {
    id: 'reference-checks',
    limitations: [
      'It does not show how the candidate works: the score is the opinion of referees the candidate chose.',
      'It does not show the referees are different people who worked with the candidate: that rests on the employer\'s checks before it took their keys.',
      'It does not hide from the candidate who could have scored: the candidate nominated every referee in the ring, so a value hides only among them, and a candidate who knows which referee had cause to give it can match it.',
      'It does not set a signature aside for a ring key the candidate holds under another name: the verifier looks for the candidate\'s own key in the ring, and cannot tell which fresh key is whose.',
      'It does not hide who scored when every referee scores, or from a collector that knows who sent each score.',
    ],
    failure: 'Treat the median as the opinion of referees the candidate chose, for one role, one input to a hiring decision that hears the candidate, not a finding about them.',
  },
  {
    id: 'claimable-anonymous-entries',
    limitations: [
      'It does not show who made the work: a claim shows that a ring key which signed the entry named another key, and an entrant can sign, and claim, work that someone else made.',
      'It does not hold an entrant to one entry: a key image stops one key signing a submission twice, not signing several.',
      'It does not hide the author from anyone who can make the entrants show their keys: the author can be made to claim, and an entrant who did not sign can prove it.',
      'It does not let anyone claim without the ring key: a lost key can never claim, and whoever holds the key can claim in the author\'s place.',
      'Where two claims of the same entry and key image name different keys, the contest resolves the dispute. The publisher sets its claim\'s created_at.',
      'It does not hide the author from a collector that knows who sent the submission or its signature, or from the work\'s own wording, metadata, or timing.',
    ],
    failure: 'Treat an entry as signed by keys of the entrants\' ring, not by a named author, and a claim as the holder of one of those keys naming another key, not as proof of who made the work.',
  },
]

// The failure policy and proof claims every built-in profile starts with, word for word
const COMMON_FAILURE = [
  'Reject malformed NIP-85 events and invalid nostr-veil proofs.',
  'Reject stale assertions outside the application freshness window.',
  'Reject assertions from circles that are not accepted by the deployment policy.',
  'Treat the score as a threshold signal, not as proof that the underlying real-world claim is true.',
]
const COMMON_CLAIMS = [
  'Distinct members of the accepted circle contributed to the same canonical subject.',
  'The published aggregate metrics match the signed anonymous contributions.',
  'Proof v2 binds the contribution to the NIP-85 kind and subject hint used by the profile.',
]

// Each profile's own proof claims and its recommended actions, word for word
const OWN_CLAIMS: Array<{ id: string, claims: string[], actions: string[] }> = [
  {
    id: 'competition-hackathon-entries',
    claims: ['A threshold of distinct members of the accepted judging panel scored the same round event for an entry, and the published rank is the median of the scores they signed.'],
    actions: ['Rank entries by their medians beside the number of judges who scored each, publish the criteria and the declared conflicts, and settle ties and appeals by the contest\'s own rules.'],
  },
  {
    id: 'blind-marking-peer-assessment',
    claims: ['A threshold of distinct members of the accepted marking ring marked the same marking event, and the published rank is the median of the marks they signed.'],
    actions: ['Hand each median and its number of marks to the examining board with the marking scheme, moderate a sample as the course\'s rules require, and confirm marks there, never on the median alone.'],
  },
  {
    id: 'referee-reports-reviewer-pool',
    claims: [
      'At least the threshold of distinct keys of the accepted reviewer pool signed the same report event, and the published count matches their signatures.',
      'Each signature is exactly 1, so the published count equals the number of distinct pool keys that signed.',
    ],
    actions: ['Publish each report beside its count and the pool it came from, as its writers\' opinion of the paper, and keep decisions, responses, and appeals in the venue\'s own process.'],
  },
  {
    id: 'reference-checks',
    claims: ['A threshold of distinct members of the ring formed for the check scored the same candidate key, with one signature set aside from the count where that key is a ring member, as it may be the candidate\'s own.'],
    actions: ['Read the median beside the number of referees who scored, hear the candidate before acting on a low value, and never decide on the score alone.'],
  },
  {
    id: 'claimable-anonymous-entries',
    claims: [
      'At least the threshold of distinct keys of the accepted entrants\' ring signed the same submission event, and the published count matches their signatures.',
      'Each signature is exactly 1, so the published count equals the number of distinct entrant keys that signed.',
    ],
    actions: ['Judge each entry without its author\'s name, show it as from the entrants\' ring, and give credit or a prize only on a claim that passes the claim check, under the contest\'s own rules.'],
  },
]

/** Each worked example, its profile, its ring's key bytes, the ring indexes that sign, and what its page's deployment policy sets */
const EXAMPLES: Array<{
  id: string
  event: EventTemplate
  profile: UseCaseProfile
  ringBytes: string[]
  signers: number[]
  scope?: string
  page: Partial<CreateDeploymentPolicyOptions>
}> = [
  { id: 'competition-hackathon-entries', event: contestAssertion, profile: COMPETITION_HACKATHON_ENTRIES_PROFILE, ringBytes: ['31', '32', '34', '35', '36', '37', '38'], signers: [0, 1, 3, 4, 6], page: { minDistinctSigners: 5, maxAgeSeconds: 30 * DAY } },
  { id: 'blind-marking-peer-assessment', event: markingAssertion, profile: BLIND_MARKING_PEER_ASSESSMENT_PROFILE, ringBytes: ['41', '42', '43', '45', '46', '47', '48', '4a'], signers: [0, 2, 3, 5, 7], page: { minDistinctSigners: 5, maxAgeSeconds: 60 * DAY } },
  { id: 'referee-reports-reviewer-pool', event: reportAssertion, profile: REFEREE_REPORTS_REVIEWER_POOL_PROFILE, ringBytes: ['51', '52', '53', '54', '56', '57', '58', '59'], signers: [1, 4, 6], page: { minDistinctSigners: 1, maxAgeSeconds: 365 * DAY } },
  { id: 'reference-checks', event: referenceAssertion, profile: REFERENCE_CHECKS_PROFILE, ringBytes: ['61', '62', '63', '64', '65', '67'], signers: [0, 2, 3, 5], page: { minDistinctSigners: 4, maxAgeSeconds: 30 * DAY } },
  { id: 'claimable-anonymous-entries', event: entryAssertion, profile: CLAIMABLE_ANONYMOUS_ENTRIES_PROFILE, ringBytes: ['71', '72', '73', '74', '75', '76', '78', '79'], signers: [1, 4, 6], scope: SCOPE, page: { minDistinctSigners: 1, maxAgeSeconds: 60 * DAY } },
]
const SCORE_EXAMPLES = EXAMPLES.filter(example => SCORES.includes(example.id))
const COUNT_EXAMPLES = EXAMPLES.filter(example => COUNTS.includes(example.id))

const PUBLISHER = exampleKeys(['a9'])[0]
const OTHER_PUBLISHER = exampleKeys(['ab'])[0]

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

/** The ranks each veil-sig tag of an event signs, in ascending order */
function signedRanks(event: EventTemplate): number[] {
  return event.tags
    .filter(tag => tag[0] === 'veil-sig')
    .map(tag => (JSON.parse((JSON.parse(tag[1]) as { message: string }).message) as { metrics: { rank: number } }).metrics.rank)
    .sort((a, b) => a - b)
}

function codes(verification: { issues?: Array<{ code: string }> }): string[] {
  return (verification.issues ?? []).map(issue => issue.code)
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
 * Members at the given indexes of a ring of the given keys contribute about
 * the subject, each the metrics given or the profile's own value, under the
 * profile's kind and aggregate, aggregated under the profile's bound unless
 * told not to be.
 */
function signedUnder(
  profile: UseCaseProfile,
  subject: string,
  ringBytes: string[],
  signers: number[],
  options: { metrics?: (signer: number) => Record<string, number>, bounds?: ContributionBounds | null, scope?: string } = {},
): EventTemplate & { created_at: number } {
  const members = exampleKeys(ringBytes)
  const circle = createTrustCircle(members.map(member => member.pub), options.scope === undefined ? undefined : { scope: options.scope })
  const bound = profile.metrics[0].contribution
  if (bound === undefined) throw new Error(`${profile.id} has no bound on rank`)
  const given = (signer: number) => options.metrics?.(signer) ?? { rank: profile.aggregate === 'sum' ? 1 : 75 }
  const bounds = options.bounds === null ? undefined : options.bounds ?? { rank: bound }
  const settings = {
    proofVersion: 'v2' as const,
    ...(profile.aggregate === 'sum' ? { aggregate: 'sum' as const } : {}),
    ...(bounds === undefined ? {} : { contributionBounds: bounds }),
  }
  if (profile.kind === 30382) {
    const contributions = signers.map((index, signer) => contributeAssertion(
      circle, subject, given(signer), members[index].priv, memberIndex(circle, members[index].pub), { proofVersion: 'v2' },
    ))
    return { ...aggregateContributions(circle, subject, contributions, settings), created_at: exampleNow }
  }
  const contributions = signers.map((index, signer) => contributeEventAssertion(
    circle, subject, given(signer), members[index].priv, memberIndex(circle, members[index].pub), { proofVersion: 'v2' },
  ))
  return { ...aggregateEventContributions(circle, subject, contributions, settings), created_at: exampleNow }
}

/** An example's own ring, subject and scope, signed by the ring indexes given */
function exampleSignedBy(example: typeof EXAMPLES[number], signers: number[], options: { metrics?: (signer: number) => Record<string, number>, bounds?: ContributionBounds | null } = {}) {
  return signedUnder(example.profile, tagValue(example.event, 'd'), example.ringBytes, signers, { ...options, scope: example.scope })
}

/** The deployment policy each page shows, around the event's own circle and subject */
function pagePolicy(
  event: EventTemplate,
  profile: UseCaseProfile,
  page: Partial<CreateDeploymentPolicyOptions>,
  options: Partial<CreateDeploymentPolicyOptions> = {},
) {
  return createDeploymentPolicy(profile, {
    acceptedCircleIds: [computeCircleId(ring(event))],
    expectedSubject: tagValue(event, 'd'),
    metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true } },
    ...page,
    ...options,
  })
}

const indexes = (count: number) => Array.from({ length: count }, (_, index) => index)

describe('judging and assessment profiles', () => {
  it.each(SETTINGS)('$id keeps its title, kind, subject tag, k, subject formats, aggregate, metrics and group', expected => {
    const profile = getUseCaseProfile(expected.id)
    if (profile === undefined) throw new Error(`no profile ${expected.id}`)

    expect({
      id: profile.id,
      title: profile.title,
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

  it.each(MEANINGS)('$id states what its rank means', ({ id, meaning }) => {
    expect(getUseCaseProfile(id)?.metrics[0]?.meaning).toBe(meaning)
  })
})

describe('judging and assessment profile controls', () => {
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

  it.each(OWN_LIMITS)('$id holds its own limitations, and the common failure policy then its own, word for word', ({ id, limitations, failure }) => {
    const profile = getUseCaseProfile(id)

    expect(profile?.proofLimitations?.slice(-limitations.length)).toStrictEqual(limitations)
    expect(profile?.proofLimitations).toHaveLength(5 + limitations.length)
    expect(profile?.failurePolicy).toStrictEqual([...COMMON_FAILURE, failure])
  })

  it.each(OWN_CLAIMS)('$id holds the common proof claims, then its own, word for word', ({ id, claims }) => {
    expect(getUseCaseProfile(id)?.proofClaims).toStrictEqual([...COMMON_CLAIMS, ...claims])
  })

  it.each(OWN_CLAIMS)('$id holds its recommended actions word for word', ({ id, actions }) => {
    expect(getUseCaseProfile(id)?.recommendedActions).toStrictEqual(actions)
  })
})

describe('judging and assessment examples', () => {
  it.each(EXAMPLES)('the $id example verifies under its own profile', ({ event, profile }) => {
    const verification = verifyUnder(event, profile)

    expect(verification.errors).toStrictEqual([])
    expect(verification.valid).toBe(true)
  })

  it.each(EXAMPLES)('the $id example\'s ring is the keys named here, and it signs fewer than its ring', ({ event, profile, ringBytes, signers }) => {
    const proof = verifyProof(event, { requireProofVersion: 'v2', requireAggregate: profile.aggregate })

    expect(proof.valid, proof.errors.join('; ')).toBe(true)
    expect(ring(event)).toStrictEqual(exampleKeys(ringBytes).map(member => member.pub).sort())
    expect([proof.distinctSigners, proof.circleSize, proof.subjectInRing]).toStrictEqual([signers.length, ringBytes.length, false])
    expect(proof.distinctSigners).toBeLessThan(proof.circleSize)
  })

  it.each(COUNT_EXAMPLES)('the $id example\'s count equals its signers', ({ event }) => {
    const proof = verifyProof(event, { requireProofVersion: 'v2', requireAggregate: 'sum' })

    expect(Number(tagValue(event, 'rank'))).toBe(proof.distinctSigners)
    expect(signedRanks(event).every(rank => rank === 1)).toBe(true)
  })

  it.each(EXAMPLES)('the $id example publishes rank and no other metric', ({ event }) => {
    const metrics = event.tags.map(tag => tag[0]).filter(name => !['d', 'p', 'e', 'a', 'k'].includes(name) && !name.startsWith('veil-'))

    expect(metrics).toStrictEqual(['rank'])
  })

  it.each(EXAMPLES)('the $id example is turned away when the verifier expects another subject', ({ event, profile }) => {
    const verification = verifyUnder(event, profile, { expectedSubject: 'f'.repeat(64) })

    expect(verification.valid).toBe(false)
    expect(codes(verification)).toContain('profile.subject_mismatch')
  })

  it('scores the event the organiser publishes for the round, which names the entry and holds a value drawn at random', () => {
    expect(tagValue(contestAssertion, 'd')).toBe(canonicalEventSubject(computeEventId(roundEvent)))
    expect(tagValue(contestAssertion, 'e')).toBe(tagValue(contestAssertion, 'd'))
    expect(roundEvent.tags.find(tag => tag[0] === 'e')?.[1]).toMatch(/^[0-9a-f]{64}$/)
    expect(roundEvent.tags.find(tag => tag[0] === 'opening')?.[1]).toMatch(/^[0-9a-f]{32}$/)
    expect(ring(contestAssertion)).not.toContain(roundEvent.pubkey)
  })

  it('marks the event the school publishes for the submission, with its candidate number and file hash and no name', () => {
    expect(tagValue(markingAssertion, 'd')).toBe(canonicalEventSubject(computeEventId(markingEvent)))
    expect(tagValue(markingAssertion, 'e')).toBe(tagValue(markingAssertion, 'd'))
    expect(markingEvent.tags.map(tag => tag[0])).toStrictEqual(['assessment', 'candidate', 'round', 'x', 'opening'])
    expect(markingEvent.tags.find(tag => tag[0] === 'x')?.[1]).toMatch(/^[0-9a-f]{64}$/)
    expect(markingEvent.tags.find(tag => tag[0] === 'opening')?.[1]).toMatch(/^[0-9a-f]{32}$/)
    expect(ring(markingAssertion)).not.toContain(markingEvent.pubkey)
  })

  it('writes the reference check subject as the candidate\'s lowercase hex key in d and p, outside the ring', () => {
    const candidate = tagValue(referenceAssertion, 'd')

    expect(canonicalPubkeySubject(candidate)).toBe(candidate)
    expect(tagValue(referenceAssertion, 'p')).toBe(candidate)
    expect(ring(referenceAssertion)).not.toContain(candidate)
  })

  it('carries the contest\'s scope on the entry', () => {
    expect(tagValue(entryAssertion, 'veil-scope')).toBe(SCOPE)
  })
})

describe('the scores each count signers who each gave a rank', () => {
  it.each(SCORE_EXAMPLES)('the $id profile counts the signers who each gave a rank', example => {
    const verification = verifyUnder(exampleSignedBy(example, [0, 1, 2], { metrics: signer => ({ rank: [100, 50, 0][signer] }) }), example.profile)

    expect(verification.errors).toStrictEqual([])
    expect(verification.valid).toBe(true)
  })

  it.each(SCORE_EXAMPLES)('the $id profile turns away a proof in which a signer gave no rank', example => {
    const verification = verifyUnder(exampleSignedBy(example, [0, 1, 2, 3], { metrics: signer => (signer === 3 ? {} : { rank: 100 }), bounds: null }), example.profile)

    expect(verification.valid).toBe(false)
    expect(verification.errors.join('; ')).toContain('rank')
  })

  it.each(SCORE_EXAMPLES)('the $id profile\'s bound checks the range, not the steps', example => {
    const verification = verifyUnder(exampleSignedBy(example, [0, 1, 2], { metrics: signer => ({ rank: [100, 37, 50][signer] }) }), example.profile)

    expect(verification.errors).toStrictEqual([])
    expect(verification.valid).toBe(true)
  })

  it.each(SCORE_EXAMPLES)('aggregating under the $id profile\'s bound refuses a contribution without a rank', example => {
    expect(() => exampleSignedBy(example, [0, 1, 2], { metrics: signer => (signer === 2 ? {} : { rank: 100 }) }))
      .toThrow('Contribution index 2 metric "rank" is missing, as the contribution bounds require')
  })

  it('records a trimmed mean as custom, which verifies only with its function and which the competition profile refuses', () => {
    const trimmed = (values: number[]) => {
      const kept = [...values].sort((a, b) => a - b).slice(1, -1)
      return Math.round(kept.reduce((total, value) => total + value, 0) / kept.length)
    }
    const members = exampleKeys(EXAMPLES[0].ringBytes)
    const panel = createTrustCircle(members.map(member => member.pub))
    const subject = tagValue(contestAssertion, 'd')
    const contributions = [0, 1, 3, 4, 6].map((index, signer) => contributeEventAssertion(
      panel, subject, { rank: [75, 100, 75, 50, 100][signer] }, members[index].priv, memberIndex(panel, members[index].pub), { proofVersion: 'v2' },
    ))
    const event = { ...aggregateEventContributions(panel, subject, contributions, { proofVersion: 'v2', aggregateFn: trimmed }), created_at: exampleNow }
    const verification = verifyUnder(event, COMPETITION_HACKATHON_ENTRIES_PROFILE)

    expect([tagValue(event, 'veil-agg'), tagValue(event, 'rank')]).toStrictEqual(['custom', '83'])
    expect(verifyProof(event, { requireProofVersion: 'v2' }).valid).toBe(false)
    expect(verifyProof(event, { requireProofVersion: 'v2', aggregateFn: trimmed }).valid).toBe(true)
    expect(verification.valid).toBe(false)
    expect(codes(verification)).toContain('proof.aggregate_mismatch')
  })

  it.each([
    { id: 'competition-hackathon-entries', ranks: [0, 50, 50, 100, 100], median: '50' },
    { id: 'competition-hackathon-entries', ranks: [100, 50, 50, 100, 100], median: '100' },
    { id: 'competition-hackathon-entries', ranks: [100, 75, 75, 50], median: '75' },
    { id: 'competition-hackathon-entries', ranks: [100, 100, 75, 75], median: '88' },
    { id: 'blind-marking-peer-assessment', ranks: [75, 75, 50, 50], median: '63' },
    { id: 'reference-checks', ranks: [100, 100, 50, 50], median: '75' },
  ])('the $id page\'s median of $ranks is $median', ({ id, ranks, median }) => {
    const example = EXAMPLES.find(item => item.id === id)
    if (example === undefined) throw new Error(`no example ${id}`)

    const indices = ranks.map((_, index) => index)
    const assertion = exampleSignedBy(example, indices, { metrics: signer => ({ rank: ranks[signer] }) })
    expect(tagValue(assertion, 'rank')).toBe(median)
  })
})

describe('the counts are exactly 1 per signer', () => {
  it.each(COUNT_EXAMPLES)('the $id profile turns away a contribution of 0 or 2', example => {
    for (const last of [0, 2]) {
      const counted = exampleSignedBy(example, [0, 1, 2], { metrics: signer => ({ rank: signer === 2 ? last : 1 }), bounds: null })
      const verification = verifyUnder(counted, example.profile)
      expect(verification.valid, `${example.id} with ${last}`).toBe(false)
      expect(codes(verification), `${example.id} with ${last}`).toContain('proof.contribution_out_of_bounds')
    }
  })

  it.each(COUNT_EXAMPLES)('the $id profile turns away a signer who left the count out', example => {
    const counted = exampleSignedBy(example, [0, 1, 2, 3], { metrics: signer => (signer === 0 ? { reaction_cnt: 1 } : { rank: 1 }), bounds: null })
    const verification = verifyUnder(counted, example.profile, { knownMetrics: ['reaction_cnt'] })

    expect(verification.valid).toBe(false)
    expect(codes(verification)).toContain('proof.contribution_out_of_bounds')
  })

  it.each(COUNT_EXAMPLES)('aggregating under the $id profile\'s bound refuses a contribution of 2', example => {
    expect(() => exampleSignedBy(example, [0, 1, 2], { metrics: signer => ({ rank: signer === 2 ? 2 : 1 }) }))
      .toThrow('Contribution index 2')
  })

  it.each(COUNT_EXAMPLES)('a bare verifyProof checks the $id bound only when passed it with the sum aggregate', example => {
    const bound = example.profile.metrics[0].contribution
    if (bound === undefined) throw new Error(`${example.id} has no bound on rank`)
    const heavy = exampleSignedBy(example, [0, 1, 2], { metrics: signer => ({ rank: signer === 2 ? 2 : 1 }), bounds: null })

    expect(verifyProof(heavy, { requireProofVersion: 'v2', requireAggregate: 'sum' }).valid).toBe(true)
    expect(verifyProof(heavy, { requireProofVersion: 'v2', requireAggregate: 'sum', contributionBounds: { rank: bound } }).valid).toBe(false)
  })
})

describe('the deployment policy each page shows', () => {
  const RAISED = EXAMPLES.filter(example => (example.page.minDistinctSigners ?? 3) > 1)
  const LONE = EXAMPLES.filter(example => example.page.minDistinctSigners === 1)

  it.each(RAISED)('the $id page\'s threshold accepts that many signers and refuses one fewer', example => {
    const threshold = example.page.minDistinctSigners ?? 3
    const at = exampleSignedBy(example, indexes(threshold))
    const below = exampleSignedBy(example, indexes(threshold - 1))
    const accepted = verifyDeploymentPolicy(at, pagePolicy(at, example.profile, example.page), { now: exampleNow })
    const refused = verifyDeploymentPolicy(below, pagePolicy(below, example.profile, example.page), { now: exampleNow })

    expect(accepted.errors).toStrictEqual([])
    expect(accepted.decision).toBe('accept')
    expect(refused.decision).toBe('reject')
    expect(codes(refused)).toContain('proof.threshold_not_met')
  })

  it.each(LONE)('the $id page\'s threshold of one accepts one signature, which the profile\'s own threshold refuses', example => {
    const one = exampleSignedBy(example, [0])
    const accepted = verifyDeploymentPolicy(one, pagePolicy(one, example.profile, example.page), { now: exampleNow })
    const refused = verifyDeploymentPolicy(one, pagePolicy(one, example.profile, { maxAgeSeconds: example.page.maxAgeSeconds }), { now: exampleNow })

    expect(accepted.errors).toStrictEqual([])
    expect(accepted.decision).toBe('accept')
    expect(refused.decision).toBe('reject')
    expect(codes(refused)).toContain('proof.threshold_not_met')
  })

  it.each(EXAMPLES)('the $id example meets its page\'s policy', ({ event, profile, page }) => {
    const decision = verifyDeploymentPolicy(event, pagePolicy(event, profile, page, { rejectUnknownMetrics: true }), { now: createdAt(event) })

    expect(decision.errors).toStrictEqual([])
    expect(decision.decision).toBe('accept')
  })

  it.each(EXAMPLES)('the $id policy accepts the publisher it names and refuses another', ({ event, profile, page }) => {
    const signed = signEvent({ ...event, created_at: createdAt(event) }, PUBLISHER.priv)
    const named = verifyDeploymentPolicy(signed, pagePolicy(event, profile, page, { acceptedPublishers: [PUBLISHER.pub] }), { now: createdAt(event) })
    const other = verifyDeploymentPolicy(signed, pagePolicy(event, profile, page, { acceptedPublishers: [OTHER_PUBLISHER.pub] }), { now: createdAt(event) })

    expect(named.errors).toStrictEqual([])
    expect(named.decision).toBe('accept')
    expect(other.decision).toBe('reject')
    expect(codes(other)).toContain('event.publisher_unaccepted')
  })

  it.each(EXAMPLES)('the $id policy that refuses unknown metrics must name rank in metricPolicies', ({ event, profile, page }) => {
    const named = verifyDeploymentPolicy(event, pagePolicy(event, profile, page, { rejectUnknownMetrics: true }), { now: createdAt(event) })
    const alone = verifyDeploymentPolicy(event, pagePolicy(event, profile, page, { metricPolicies: {}, rejectUnknownMetrics: true }), { now: createdAt(event) })

    expect(named.decision).toBe('accept')
    expect(alone.decision).toBe('reject')
  })

  it.each(EXAMPLES)('the $id policy refuses a signed metric the profile does not list, unless metricPolicies names it', example => {
    const value = example.profile.aggregate === 'sum' ? 1 : 75
    // A metric NIP-85 lists for the kind, which the profile does not
    const other = example.profile.kind === 30382 ? 'post_cnt' : 'reaction_cnt'
    const extra = exampleSignedBy(example, indexes(Math.max(3, example.page.minDistinctSigners ?? 3)), {
      metrics: signer => (signer === 0 ? { rank: value, [other]: 1 } : { rank: value }),
    })
    const refused = verifyDeploymentPolicy(extra, pagePolicy(extra, example.profile, example.page), { now: exampleNow })
    const named = verifyDeploymentPolicy(extra, pagePolicy(extra, example.profile, example.page, {
      metricPolicies: { rank: { required: true, min: 0, max: 100, integer: true }, [other]: { min: 0, max: 100, integer: true } },
    }), { now: exampleNow })

    expect(refused.decision).toBe('reject')
    expect(codes(refused)).toContain('metric.unknown')
    expect(named.errors).toStrictEqual([])
    expect(named.decision).toBe('accept')
  })

  it.each(EXAMPLES)('the $id example goes stale after five minutes, and stands for its page\'s window once raised', ({ event, profile, page }) => {
    const at = createdAt(event)
    const window = { minDistinctSigners: page.minDistinctSigners }
    const inWindow = verifyDeploymentPolicy(event, pagePolicy(event, profile, window), { now: at + 300 })
    const stale = verifyDeploymentPolicy(event, pagePolicy(event, profile, window), { now: at + 301 })
    const atEnd = verifyDeploymentPolicy(event, pagePolicy(event, profile, page), { now: at + (page.maxAgeSeconds ?? 0) })
    const after = verifyDeploymentPolicy(event, pagePolicy(event, profile, page), { now: at + (page.maxAgeSeconds ?? 0) + 1 })

    expect(inWindow.decision).toBe('accept')
    expect(stale.decision).toBe('reject')
    expect(codes(stale)).toContain('assertion.stale')
    expect(atEnd.decision).toBe('accept')
    expect(after.decision).toBe('reject')
  })
})

describe('rounds and rings', () => {
  const ROUNDS = EXAMPLES.filter(example => ['competition-hackathon-entries', 'blind-marking-peer-assessment'].includes(example.id))

  it.each(ROUNDS)('the $id profile gives one ring the same key images for one subject twice, and none in common for a new ring or a new round\'s event', example => {
    const subject = tagValue(example.event, 'd')
    const first = signedUnder(example.profile, subject, example.ringBytes, [0, 1, 2])
    const again = signedUnder(example.profile, subject, example.ringBytes, [0, 1, 2])
    const newRing = signedUnder(example.profile, subject, ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'], [0, 1, 2])
    const nextRound = signedUnder(example.profile, canonicalEventSubject('5a'.repeat(32)), example.ringBytes, [0, 1, 2])

    expect(keyImages(again)).toStrictEqual(keyImages(first))
    expect(keyImages(newRing).filter(image => keyImages(first).includes(image))).toStrictEqual([])
    expect(keyImages(nextRound).filter(image => keyImages(first).includes(image))).toStrictEqual([])
  })

  it('lists the contributions in key-image order, whatever order they are passed in', () => {
    const members = exampleKeys(EXAMPLES[0].ringBytes)
    const panel = createTrustCircle(members.map(member => member.pub))
    const subject = tagValue(contestAssertion, 'd')
    const contributions = [0, 1, 3, 4, 6].map((index, signer) => contributeEventAssertion(
      panel, subject, { rank: [75, 100, 75, 50, 75][signer] }, members[index].priv, memberIndex(panel, members[index].pub), { proofVersion: 'v2' },
    ))
    const listed = (given: typeof contributions) => keyImages(aggregateEventContributions(panel, subject, given, { proofVersion: 'v2' }))

    expect(listed([...contributions].reverse())).toStrictEqual(listed(contributions))
    expect(listed(contributions)).toStrictEqual([...listed(contributions)].sort())
  })
})

describe('a reference check', () => {
  const example = EXAMPLES[3]
  const candidate = exampleKeys(['68'])[0]
  const withCandidate = [...example.ringBytes.slice(0, 5), '68']

  it('meets the page\'s check that the candidate\'s key is outside the ring', () => {
    const decision = verifyDeploymentPolicy(referenceAssertion, pagePolicy(referenceAssertion, REFERENCE_CHECKS_PROFILE, example.page), { now: createdAt(referenceAssertion) })

    expect(decision.decision).toBe('accept')
    expect(decision.profileVerification.events.every(event => !event.proof.subjectInRing)).toBe(true)
  })

  it('sets one signature aside where the ring holds the candidate\'s key, so four signers fall short of the page\'s threshold of four', () => {
    const event = signedUnder(REFERENCE_CHECKS_PROFILE, candidate.pub, withCandidate, [0, 1, 2, 3], { metrics: () => ({ rank: 100 }) })
    const decision = verifyDeploymentPolicy(event, pagePolicy(event, REFERENCE_CHECKS_PROFILE, example.page), { now: exampleNow })

    expect(decision.profileVerification.events[0]?.proof).toMatchObject({ subjectInRing: true, distinctSigners: 4, independentSigners: 3 })
    expect(decision.decision).toBe('reject')
    expect(codes(decision)).toContain('proof.threshold_not_met')
  })

  it('reports a ring that holds the candidate\'s key, which the page\'s check refuses even where the threshold is met', () => {
    const event = signedUnder(REFERENCE_CHECKS_PROFILE, candidate.pub, withCandidate, [0, 1, 2, 3, 4], { metrics: () => ({ rank: 100 }) })
    const decision = verifyDeploymentPolicy(event, pagePolicy(event, REFERENCE_CHECKS_PROFILE, example.page), { now: exampleNow })

    expect(decision.decision).toBe('accept')
    expect(decision.profileVerification.events.every(item => !item.proof.subjectInRing)).toBe(false)
  })

  it('has no answer of the candidate\'s own made by the builders', () => {
    const circle = createTrustCircle(exampleKeys(withCandidate).map(member => member.pub))

    expect(() => contributeAssertion(circle, candidate.pub, { rank: 100 }, candidate.priv, circle.members.indexOf(candidate.pub), { proofVersion: 'v2' }))
      .toThrow('A circle member cannot contribute to an assertion about themselves')
  })
})

describe('a claim of an anonymous entry', () => {
  const example = EXAMPLES[4]
  const entrants = exampleKeys(example.ringBytes)
  const subject = tagValue(entryAssertion, 'd')
  const author = entrants[4]
  const claimant = exampleKeys(['7a'])[0]
  const bound = { rank: EXACTLY_ONE }

  function claimFrom(
    members: string[],
    signer: ExampleKey,
    publisher: { priv: string },
    options: {
      scope?: string | null
      about?: string
      proofVersion?: ProofVersion
      aggregate?: 'sum' | 'median'
      rank?: number
      coSigner?: ExampleKey
    } = {},
  ): SignedEvent {
    const about = options.about ?? subject
    const scope = options.scope === null ? undefined : options.scope ?? SCOPE
    const proofVersion = options.proofVersion ?? 'v2'
    const aggregate = options.aggregate ?? 'sum'
    const circle = createTrustCircle(members, scope === undefined ? undefined : { scope })
    const signers = options.coSigner === undefined ? [signer] : [signer, options.coSigner]
    const contributions = signers.map(member => contributeEventAssertion(
      circle, about, { rank: options.rank ?? 1 }, member.priv, memberIndex(circle, member.pub), { proofVersion },
    ))
    return signEvent({
      ...aggregateEventContributions(circle, about, contributions, { proofVersion, aggregate }),
      created_at: exampleNow + 30 * DAY,
    }, publisher.priv)
  }

  function mismatchedRankTags(event: EventTemplate): string[][] {
    return event.tags.map(tag => tag[0] === 'rank' ? ['rank', '0'] : tag)
  }

  it('links the worked example\'s claim to its entry', () => {
    expect(claimLinks(entryAssertion, claim)).toBe(true)
    expect(claim.pubkey).toBe(claimant.pub)
    expect(ring(claim)).toStrictEqual([author.pub, claimant.pub].sort())
    expect(entryAssertion.tags.filter(tag => tag[0] === 'veil-sig').map(tag => tag[2])).toContain(keyImages(claim)[0])
  })

  it('links a claim whose one signature verifies alone, from a ring of two', () => {
    const proof = verifyProof(claim, { requireProofVersion: 'v2', requireAggregate: 'sum', contributionBounds: bound })

    expect([proof.valid, proof.distinctSigners, proof.circleSize]).toStrictEqual([true, 1, 2])
    expect(tagValue(claim, 'veil-scope')).toBe(SCOPE)
  })

  it.each([
    { name: 'signed by an entrant who did not sign the entry', make: () => claimFrom([entrants[0].pub, claimant.pub], entrants[0], claimant) },
    { name: 'signed under another scope', make: () => claimFrom([author.pub, claimant.pub], author, claimant, { scope: 'entries.prize.example-2027' }) },
    { name: 'signed under no scope', make: () => claimFrom([author.pub, claimant.pub], author, claimant, { scope: null }) },
    { name: 'about another submission', make: () => claimFrom([author.pub, claimant.pub], author, claimant, { about: canonicalEventSubject('c8'.repeat(32)) }) },
    { name: 'published by a key its ring does not name', make: () => claimFrom([author.pub, claimant.pub], author, OTHER_PUBLISHER) },
    { name: 'published by the ring key itself', make: () => claimFrom([author.pub, claimant.pub], author, author) },
    { name: 'from a ring of three keys', make: () => claimFrom([author.pub, claimant.pub, OTHER_PUBLISHER.pub], author, claimant) },
    { name: 'naming a key in the entry\'s ring', make: () => claimFrom([author.pub, entrants[0].pub], author, entrants[0]) },
    { name: 'signed with the claimant\'s key, not the ring key', make: () => claimFrom([author.pub, claimant.pub], claimant, claimant) },
    { name: 'altered after it was signed', make: () => ({ ...claim, content: 'altered' }) },
    { name: 'signed again by another key with the same tags', make: () => signEvent({ kind: claim.kind, tags: claim.tags, content: claim.content, created_at: claim.created_at }, OTHER_PUBLISHER.priv) },
  ])('refuses a claim $name', ({ make }) => {
    expect(claimLinks(entryAssertion, make())).toBe(false)
  })

  it('requires a valid proof on the saved entry', () => {
    const invalidEntry = { ...entryAssertion, tags: mismatchedRankTags(entryAssertion) }

    expect(verifyProof(invalidEntry).valid).toBe(false)
    expect(claimLinks(invalidEntry, claim)).toBe(false)
  })

  it('requires the claim proof even when the Nostr envelope verifies', () => {
    const invalidClaim = signEvent({ ...claim, tags: mismatchedRankTags(claim) }, claimant.priv)

    expect(verifySignedEvent(invalidClaim)).toBe(true)
    expect(verifyProof(invalidClaim).valid).toBe(false)
    expect(claimLinks(entryAssertion, invalidClaim)).toBe(false)
  })

  it('requires exactly one claim signature', () => {
    const jointlySigned = claimFrom([author.pub, claimant.pub], author, claimant, { coSigner: claimant })

    expect(verifyProof(jointlySigned, { requireProofVersion: 'v2', requireAggregate: 'sum', contributionBounds: bound }))
      .toMatchObject({ valid: true, distinctSigners: 2 })
    expect(keyImages(jointlySigned)[0]).toBe(keyImages(claim)[0])
    expect(claimLinks(entryAssertion, jointlySigned)).toBe(false)
  })

  it.each([
    { label: 'a different aggregate', options: { aggregate: 'median' as const } },
    { label: 'a rank outside the contribution bound', options: { rank: 2 } },
  ])('requires the contest settings when a claim uses $label', ({ options }) => {
    const otherClaim = claimFrom([author.pub, claimant.pub], author, claimant, options)

    expect(verifyProof(otherClaim).valid).toBe(true)
    expect(keyImages(otherClaim)).toStrictEqual(keyImages(claim))
    expect(claimLinks(entryAssertion, otherClaim)).toBe(false)
  })

  it('requires proof v2 when an earlier entry and claim have matching images', () => {
    const earlierEntry = claimFrom(entrants.map(member => member.pub), author, PUBLISHER, { proofVersion: 'v1' })
    const earlierClaim = claimFrom([author.pub, claimant.pub], author, claimant, { proofVersion: 'v1' })

    expect(verifyProof(earlierEntry).valid).toBe(true)
    expect(verifyProof(earlierClaim).valid).toBe(true)
    expect(keyImages(earlierClaim)).toStrictEqual(keyImages(earlierEntry))
    expect(claimLinks(earlierEntry, earlierClaim)).toBe(false)
  })

  it('refuses a claim against an entry when both carry a scope other than the contest\'s, though their key images match', () => {
    const otherScope = 'entries.prize.example-2027'
    const entryUnderIt = signedUnder(CLAIMABLE_ANONYMOUS_ENTRIES_PROFILE, subject, example.ringBytes, [1, 4, 6], { scope: otherScope })
    const claimUnderIt = claimFrom([author.pub, claimant.pub], author, claimant, { scope: otherScope })

    expect(keyImages(entryUnderIt)).toContain(keyImages(claimUnderIt)[0])
    expect(claimLinks(entryUnderIt, claimUnderIt)).toBe(false)
  })

  it('is refused as an entry by the entry page\'s policy, by its circle and by its publisher', () => {
    const decision = verifyDeploymentPolicy(claim, pagePolicy(entryAssertion, CLAIMABLE_ANONYMOUS_ENTRIES_PROFILE, example.page, { acceptedPublishers: [PUBLISHER.pub] }), { now: claim.created_at })

    expect(decision.decision).toBe('reject')
    expect(codes(decision)).toContain('circle.unaccepted')
    expect(codes(decision)).toContain('event.publisher_unaccepted')
  })

  it('links two claims of one entry that name different keys, made with one ring key, which the page reads as disputed', () => {
    const second = exampleKeys(['7b'])[0]
    const other = claimFrom([author.pub, second.pub], author, second)

    expect(claimLinks(entryAssertion, other)).toBe(true)
    expect(keyImages(other)).toStrictEqual(keyImages(claim))
  })

  it('links a co-author\'s claim of their own signature', () => {
    const coAuthor = entrants[6]
    const theirs = exampleKeys(['7c'])[0]

    const coAuthorClaim = claimFrom([coAuthor.pub, theirs.pub], coAuthor, theirs)
    expect(claimLinks(entryAssertion, coAuthorClaim)).toBe(true)
    expect(keyImages(coAuthorClaim)).not.toStrictEqual(keyImages(claim))
  })

  it('refuses every claim against an entry from the same ring without the scope, which the page\'s policy alone accepts', () => {
    const unscoped = signedUnder(CLAIMABLE_ANONYMOUS_ENTRIES_PROFILE, subject, example.ringBytes, [1, 4, 6])
    const decision = verifyDeploymentPolicy(unscoped, pagePolicy(unscoped, CLAIMABLE_ANONYMOUS_ENTRIES_PROFILE, example.page), { now: exampleNow })

    expect(computeCircleId(ring(unscoped))).toBe(computeCircleId(ring(entryAssertion)))
    expect(decision.decision).toBe('accept')
    expect(unscoped.tags.some(tag => tag[0] === 'veil-scope' && tag[1] === SCOPE)).toBe(false)
    expect(claimLinks(unscoped, claim)).toBe(false)
    expect(claimLinks(unscoped, claimFrom([author.pub, claimant.pub], author, claimant, { scope: null }))).toBe(false)
  })

  it('refuses, when aggregating with the contest\'s circle, a contribution signed under no scope', () => {
    const scoped = createTrustCircle(entrants.map(member => member.pub), { scope: SCOPE })
    const unscoped = createTrustCircle(entrants.map(member => member.pub))
    const contributions = [1, 4].map(index => contributeEventAssertion(scoped, subject, { rank: 1 }, entrants[index].priv, memberIndex(scoped, entrants[index].pub), { proofVersion: 'v2' }))
    const stray = contributeEventAssertion(unscoped, subject, { rank: 1 }, entrants[6].priv, memberIndex(unscoped, entrants[6].pub), { proofVersion: 'v2' })

    expect(() => aggregateEventContributions(scoped, subject, [...contributions, stray], { proofVersion: 'v2', aggregate: 'sum', contributionBounds: bound }))
      .toThrow('Signature electionId does not match trust circle subject at contribution index 2')
  })

  it('lets a ring key show whether its holder signed the entry', () => {
    const electionId = electionIdV2(SCOPE, subject, { kind: 30383, subjectTag: 'e', subjectTagValue: subject })
    const images = keyImages(entryAssertion)

    expect(images).toContain(computeKeyImage(author.priv, author.pub, electionId))
    expect(images).not.toContain(computeKeyImage(entrants[0].priv, entrants[0].pub, electionId))
  })
})
