import { labs, type Exercise } from './research-results.js'

// Keep the prompts short. The executable examples own the numbers, keys and rules.
export const topics = ['Publishing', 'Governance', 'Identity', 'Technology', 'Reviews', 'Alerts', 'Research'] as const
export type Topic = typeof topics[number]

export interface Example {
  slug: string
  title: string
  topic: Topic
  prompt: string
  meaning: string
}

function topic(topic: Topic) {
  return (slug: string, title: string, prompt: string, meaning: string): Example =>
    ({ slug, title, topic, prompt, meaning })
}
const publish = topic('Publishing')
const decide = topic('Governance')
const trust = topic('Identity')
const tech = topic('Technology')
const review = topic('Reviews')
const alert = topic('Alerts')
const study = topic('Research')

export const examples = [
  publish('source-corroboration', 'Source corroboration', 'Can journalists vouch for a source without putting their names on a story?', 'The median describes confidence in the source. The newsroom still needs to check the story.'),
  decide('anonymous-group-decisions', 'Anonymous advisory voting', 'Can a committee count votes on a monthly forum without naming voters?', 'Each 1 is a yes and each 0 is a no. Individual votes are visible. The motion is advisory.'),
  trust('privacy-preserving-onboarding', 'Community onboarding', 'Can members vouch for a newcomer before the group admits them?', 'The median describes support for the candidate. Admission is a separate decision.'),
  tech('relay-probe-committees', 'Relay availability', 'How often did a relay answer independent monitors during one hour?', 'The median combines coarse availability readings. It covers one hour at the example relay.'),
  review('competition-hackathon-entries', 'Hackathon judging', 'Can judges score a project without attaching their names to their marks?', 'The panel uses a shared scale from 0 to 100. This fictional round is independent of the WoTathon results.'),
  alert('misconduct-reports-threshold', 'Misconduct reports', 'Can a team surface a concern once enough members report it?', 'The count is a reason for a confidential review. Several reports may describe the same incident.'),
  study('forecasting-delphi-panels', 'Forecasting panels', 'What probability does a panel assign to the same question in one round?', 'The median is a forecast on a percentage scale. Resolution of the question comes later.'),
  decide('coalition-head-counts', 'Coalition headcounts', 'If someone belongs to both chapters, how many keys actually signed?', 'Shared key images let the verifier count a repeated key once across both chapters. One person might hold several keys.'),
  tech('ai-agent-trust', 'AI agent trust', 'Would a circle of human reviewers vouch for this agent key?', 'A rating applies to this key. The host still chooses which permissions the agent gets.'),
  publish('event-claim-verification', 'Claim verification', 'How much confidence do reviewers have in one particular Nostr note?', 'The rank refers to this exact note. Reviewers can agree and still be wrong.'),
  publish('article-research-review', 'Article review', 'How did editors rate a long-form article?', 'The article address can outlive its text. A reader needs to check which revision the editors read.'),
  publish('wiki-entry-fork-review', 'Wiki entries', 'Can readers compare expert reviews of competing wiki entries?', 'Each score belongs to a particular wiki address. Check the revision before comparing forks.'),
  publish('co-signed-advisories-statements', 'Joint statements', 'How many members backed the exact wording of an advisory?', 'Each signature contributes one endorsement to this particular event. A revised text needs fresh approval.'),
  publish('multi-source-confirmation', 'Multiple sources', 'How many enrolled sources independently signed the same claim?', 'Key counts cannot show whether sources relied on the same underlying account.'),
  publish('leak-authentication', 'Document authentication', 'How many reviewers recognise the same document reference?', 'The count covers endorsements of a reference. Keep source material and identifying details private.'),
  publish('field-incident-confirmations', 'Field reports', 'How many observers confirm the same incident brief?', 'The count identifies agreement on the brief. The observers may share evidence.'),
  decide('grant-funding-proposal-review', 'Grant proposals', 'How did a panel score this particular funding proposal?', 'The median records a panel judgement. Awarding funds requires a separate process.'),
  decide('federated-moderation', 'Federated moderation', 'Do two moderation teams share some of the same contributors?', 'Each team has its own median. A shared scope also lets a reader count keys once across teams.'),
  decide('petitions-open-letters', 'Petitions and open letters', 'Has a specific open letter gathered enough support?', 'Each supporting key adds one to the count. Enrolment determines who can participate.'),
  decide('protocol-proposal-review', 'Protocol proposals', 'How did reviewers rate this version of a proposed change?', 'The median concerns one proposal event. A new patch must be reviewed again.'),
  decide('sharded-counts', 'Split rosters', 'Can one roll call span several smaller membership lists?', 'The lists share a counting scope. Overlapping signers count once in the combined result.'),
  decide('rolling-rosters', 'Changing membership', 'How do you count support when the roster changes during a round?', 'A shared scope links repeated keys across roster versions. A replacement key needs a separate enrolment rule.'),
  decide('confidence-renewals', 'Confidence renewals', 'How many members renewed their support in the current round?', 'Count fresh endorsements for this round only. Silence carries no vote either way.'),
  decide('emergency-pause-calls', 'Calls to pause', 'Have enough members asked the group to pause an activity?', 'This counts requests. A separate operator must decide how to pause and resume.'),
  trust('user-reputation-abuse-reporting', 'Account reputation', 'How should a moderator read a low trust score and a report count?', 'The score and the report metric are separate medians. A moderator needs evidence and an appeal process.'),
  trust('anonymous-credential-attestation-cosigning', 'Credential endorsement', 'Can a holder present a credential endorsed by a trusted circle?', 'The example also checks holder possession against a one-use challenge and a simulated issuer status.'),
  trust('relay-community-admission', 'Private relay admission', 'Can someone join a session without disclosing their enrolment key?', 'The example tests a private session and rejects a replay. The public score below is a separate account endorsement.'),
  trust('nip05-domain-service-provider-trust', 'NIP-05 identity', 'How much confidence does a group place in an identity provider?', 'The median applies to the named service. A current identity lookup is a separate check.'),
  trust('verifier-issuer-legitimacy', 'Credential issuers', 'Would reviewers rely on this particular verifier or issuer?', 'The score concerns the issuer. It cannot establish whether an individual credential is current.'),
  trust('reference-checks', 'References', 'Would a pool of referees recommend a candidate?', 'The median summarises the recommendations received. It says nothing about missing referees.'),
  trust('circle-liveness', 'Active membership', 'How many members responded to the latest group check-in?', 'Each response counts once for this round. An absent response has many possible explanations.'),
  trust('claimable-anonymous-entries', 'Claimable entries', 'Can someone submit an anonymous entry and later claim it?', 'The example separates the entry proof from the later claim. Claiming can reveal a link to the entrant.'),
  tech('relay-service-reputation', 'Relay reputation', 'Would this group recommend a specific Nostr relay?', 'The median captures reviewer experience. A live availability test answers a different question.'),
  tech('client-app-nip89-handler-review', 'Client apps', 'Which client should open a particular kind of Nostr event?', 'The score is tied to a handler record. Check the actual app and version before using it.'),
  tech('mcp-agent-tool-skill-review', 'Agent tools and MCP', 'How did reviewers score a specific version of an agent tool?', 'The rating concerns this artefact. A host must still check its permissions.'),
  tech('release-package-maintainer-reputation', 'Software packages', 'What reputation did reviewers give this package or release?', 'The median is tied to the named artefact. Verify the distribution separately.'),
  tech('reproducible-build-confirmations', 'Reproducible builds', 'How many builders reported the same release digest?', 'The count shows signed confirmations. It cannot establish that the build environments were independent.'),
  tech('release-merge-signoff-quorums', 'Release sign-off', 'Did enough reviewers approve a specific release or merge?', 'Each key endorses one exact subject. The release process still controls publication.'),
  tech('model-dataset-firmware-review', 'Models, data and firmware', 'How did reviewers rate one exact software or data artefact?', 'The digest binds the review to particular bytes. A different file requires a new review.'),
  tech('dvm-paid-api-reputation', 'Paid APIs', 'How did customers rate a paid service on Nostr?', 'The service key identifies the subject. The score alone does not establish a purchase.'),
  tech('lightning-service-providers-wallet-backends', 'Lightning services', 'Would users recommend the same wallet service?', 'The rating describes a provider. It cannot guarantee a future payment.'),
  tech('ecash-mint-reliability', 'Ecash mints', 'How did a group rate its experience with an ecash mint?', 'Past ratings cannot establish current reserves or future redemption.'),
  tech('hardware-hosting-vpn-provider-review', 'Hosting and hardware', 'Would customers recommend this infrastructure provider?', 'The score covers experiences with a business. Individual plans and devices can differ.'),
  review('vendor-marketplace-signals', 'Marketplace vendors', 'How do buyers rate a particular seller on a marketplace?', 'The score belongs to one vendor identifier on one market. Check how buyers were enrolled.'),
  review('classified-listing-review', 'Classified listings', 'Can shoppers rate an individual listing separately from the seller?', 'This score concerns the listing at the time of review. The offer may change.'),
  review('job-bounty-client-reputation', 'Job and bounty clients', 'Would contractors accept another job from this client?', 'The median represents participating contractors. A new job still needs agreed terms.'),
  review('moderated-community-review', 'Community reviews', 'How do members rate the way a community is run?', 'The rating describes the community as a whole. A moderator can have a separate review.'),
  review('community-moderator-review', 'Moderator reviews', 'How fairly did one moderator apply the rules?', 'The moderator may recognise unusual cases. Ratings need a sufficiently broad pool and a right of reply.'),
  review('employer-staff-review', 'Employer reviews', 'Would staff recommend working for an organisation?', 'The rating concerns the employer’s domain. Small teams and unusual responses can expose contributors.'),
  review('letting-agent-contractor-review', 'Tenancy services', 'Would tenants recommend a letting or maintenance business?', 'The subject is the business. Individual homes and private landlords stay out of the example.'),
  review('course-run-review', 'Courses and teaching', 'How did one cohort rate a completed course?', 'The rating applies to one run of the course. Collect feedback after marks are final.'),
  review('event-talk-review', 'Events and talks', 'How did ticket holders rate a particular event?', 'The rating concerns an event record. Eligibility depends on the ticket-holder roster.'),
  review('exchange-custodian-review', 'Trading platforms', 'Would customers recommend a particular exchange?', 'Customer experience cannot establish the balance sheet or safety of deposits.'),
  review('funder-grant-programme-review', 'Grant programmes', 'How do applicants rate a funder’s process?', 'The funder is being reviewed here. Applications have their own scores.'),
  review('venue-safety-access-review', 'Venue accessibility', 'What did visitors report about access at a venue?', 'This is a visitor rating for a location. Conditions and individual access needs can change.'),
  review('list-labeler-moderation-list-reputation', 'Moderation lists', 'Would a community rely on a specific list or labelling feed?', 'A list can change after review. Check its current contents and who maintains it.'),
  alert('maintainer-key-concerns', 'Maintainer concerns', 'Have multiple members raised concerns about the same maintainer key?', 'The count can prompt review. It does not establish that a key has changed hands.'),
  alert('vulnerability-confirmation-before-disclosure', 'Coordinated disclosure', 'Can reviewers record agreement on a private issue reference?', 'A synthetic reference keeps the details out of this exercise. Review and disclosure remain separate decisions.'),
  alert('scam-payee-flags', 'Payment warnings', 'Have several members flagged the same payment destination?', 'A count can trigger a review. It cannot establish fraud or identify a recipient.'),
  alert('hazard-near-miss-reports', 'Near misses', 'How serious did staff consider an incident on the hazard register?', 'Lower values indicate more serious potential harm. The median may conceal an extreme report.'),
  alert('counterfeit-product-safety-reports', 'Product concerns', 'How many reports refer to the same product batch?', 'The count can prompt a batch inspection. It cannot confirm a defect.'),
  alert('censorship-outage-sightings', 'Outage reports', 'Did multiple observers report the same service interruption?', 'The count cannot distinguish a service fault from filtering or a local outage.'),
  alert('agent-fleet-flags', 'Agent fleet reports', 'How many enrolled agents flagged the same event?', 'Several software keys can share one operator and the same error.'),
  alert('vehicle-sensor-hazard-reports', 'Road conditions', 'How many sensors reported a hazard in one area?', 'Sensor reports can be correlated. A real operator must check current conditions.'),
  alert('threat-intel-sightings', 'File sightings', 'How many enrolled observers reported the same file digest?', 'Several sightings show agreement on a digest. A separate review determines its significance.'),
  alert('threshold-warrant-canaries', 'Warrant canaries', 'How many members signed the same statement this period?', 'A missing statement does not explain why someone stayed silent.'),
  alert('dead-man-quorums', 'Scheduled check-ins', 'Did enough members check in before the deadline?', 'This measures replies for a specific period. Missing a deadline cannot establish the cause.'),
  study('research-paper-review', 'Research papers', 'How did reviewers rate one paper identified by DOI?', 'The median reflects a panel judgement. Evidence and replication remain separate.'),
  study('team-pulses', 'Team morale', 'How did a team answer a short workplace survey?', 'The median can hide disagreement. Even a single unusual value may identify a colleague.'),
  study('estimation-rounds', 'Team estimates', 'How many points does a team assign to one piece of work?', 'This median is in estimation points. A wide spread may warrant another round.'),
  study('peer-bonus-scores', 'Peer recognition', 'How did colleagues score one contribution in a bonus round?', 'This score describes peer feedback. Allocation and appeals need their own rules.'),
  study('member-surveys', 'Member surveys', 'How strongly do members agree with a single survey question?', 'The median describes the responses received. Non-participants may hold different views.'),
  study('blind-marking-peer-assessment', 'Blind marking', 'Can a marking panel combine grades without naming each marker?', 'The median combines submitted grades. A human review can still be needed for disputed marks.'),
  study('referee-reports-reviewer-pool', 'Peer review reports', 'How many eligible reviewers endorsed the same referee report?', 'The count establishes support within an enrolled pool. Editors still need to assess the report.'),
  study('evaluator-panels', 'AI model evaluation', 'How did evaluators grade the same model output?', 'The median applies to one output and rubric. Other prompts can produce different results.'),
]

// Vocabulary visitors use before they know the name of a particular proof.
// Resolve locally so a search for a sensitive subject never leaves the page.
const vocabulary: Record<string, string> = {
  'source-corroboration': 'journalism newsroom reporters fact checking news whistleblower',
  'event-claim-verification': 'journalism newsroom fact checking posts misinformation',
  'article-research-review': 'journalism newsroom publishing editors fact checking',
  'leak-authentication': 'journalism newsroom whistleblower leaks',
  'multi-source-confirmation': 'journalism reporters fact checking',
  'anonymous-group-decisions': 'hold vote voting poll polls survey ballots committee club group decision',
  'member-surveys': 'poll polls members feedback club questions',
  'privacy-preserving-onboarding': 'join joining group ring invite new members membership access',
  'relay-community-admission': 'join joining group access membership invite moderators',
  'co-signed-advisories-statements': 'kithmoot collective requests recap break meeting follow up',
  'coalition-head-counts': 'workshop agreement membership vote voting committee chapters quorum overlap',
  'rolling-rosters': 'membership changes renewal committee',
  'team-pulses': 'employee staff feedback polls anonymous survey workplace',
  'employer-staff-review': 'staff feedback jobs employee workplace',
  'misconduct-reports-threshold': 'workplace whistleblower harassment abuse reporting safety',
  'event-talk-review': 'attendees conference feedback festival meetup organisers',
  'competition-hackathon-entries': 'contest competition judging judges conference feedback',
  'course-run-review': 'education student feedback teaching university',
  'venue-safety-access-review': 'conference festival meetup accessibility venue',
  'grant-funding-proposal-review': 'funding vote non profit charity foundation',
  'scam-payee-flags': 'fraud scams payments warnings',
  'vendor-marketplace-signals': 'shopping online store shop seller ecommerce fraud',
  'counterfeit-product-safety-reports': 'shopping fraud fake goods ecommerce',
  'release-merge-signoff-quorums': 'open source software developers maintainers approval code review',
  'release-package-maintainer-reputation': 'software supply chain open source developers dependencies npm',
  'reproducible-build-confirmations': 'software supply chain open source developers',
  'maintainer-key-concerns': 'open source software supply chain developers',
  'mcp-agent-tool-skill-review': 'ai agents developers tools',
  'relay-probe-committees': 'relay operators monitoring uptime network infrastructure',
  'ecash-mint-reliability': 'cashu bitcoin money payments',
  'lightning-service-providers-wallet-backends': 'bitcoin money payments',
}

const normalise = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const indexed = examples.map(example => {
  const { title, topic, prompt, meaning, slug } = example
  return { example, text: normalise([title, topic, prompt, meaning, slug, vocabulary[slug]].join(' ')) }
})

function matches(query: string) {
  const words = normalise(query).split(' ')
  const terms = words.filter(word => !['how', 'can', 'do', 'i', 'we', 'my', 'a', 'the', 'to', 'our', 'for'].includes(word))
  return (text: string) => (terms.length ? terms : words).every(term => text.includes(term))
}

export function findExamples(query: string, topic: Topic | 'All') {
  const match = matches(query)
  return indexed.filter(({example, text}) => (topic === 'All' || example.topic === topic)
    && match(text)).map(item => item.example)
}

// Keep the additional destinations separate from the executable profile
// catalogue. The example count, next/previous buttons and offline URLs
// always refer to the same set of supported profiles.
const labTerms: Record<Exercise, [Topic, string]> = {
  reader: ['Publishing', 'publisher NIP 85 provider score'],
  inclusion: ['Governance', 'receipt receipts inclusion missing ballot audit'],
  blind: ['Identity', 'blind enrollment tickets joining ring'],
  hidden: ['Identity', 'credentials eligibility entrance'],
  roster: ['Identity', 'private membership admission invitation recovery renewal guest list'],
  confidential: ['Governance', 'secret ballot encrypted vote voting trustees'],
  scale: ['Technology', 'anonymous count hidden roster private confirmations phones 2048'],
}

export const exercises = (Object.keys(labs) as Exercise[]).map(id => ({
  ...labs[id], href: '?research=' + id, topic: labTerms[id][0], terms: labTerms[id][1],
}))

const destinations = [
  { title: 'KithMoot collective requests', href: '#requests', topic: 'Governance', stage: 'Working pilot',
    question: 'Can we ask for a recap without speaking up first?',
    terms: 'written recap short break secret ballot follow up meeting host threshold' },
  { title: 'Joint workshop', href: '?workshop', topic: 'Governance', stage: 'Supported example',
    question: 'Did both chapters agree to the workshop?',
    terms: 'cross group agreement chapters shared keys coalition headcounts' },
  { title: 'The newsroom demo', href: '?demo', topic: 'Publishing', stage: 'Supported example',
    question: 'How much do eight journalists trust a source?',
    terms: 'WoTathon NosFabrica journalism journalist source rating trust' },
  { title: 'Joining a ring', href: '?join', topic: 'Identity', stage: 'Supported example',
    question: 'Who decides which keys can take part?',
    terms: 'enrolment enrollment membership appeal invitation revoke keys' },
  ...exercises,
]

const related: Record<string, string> = {
  'co-signed-advisories-statements': '#requests',
  'coalition-head-counts': '?workshop',
  'source-corroboration': '?demo',
  'privacy-preserving-onboarding': '?join',
  'anonymous-group-decisions': '?research=inclusion',
  'sharded-counts': '?research=scale',
  'rolling-rosters': '?research=roster',
}

export function relatedDestination(slug: string) {
  return destinations.find(item => item.href === related[slug])
}

export function findDestinations(query: string, topic: Topic | 'All') {
  if (!normalise(query)) return []
  const match = matches(query)
  return destinations.filter(item =>
    (topic === 'All' || topic === item.topic || (topic === 'Research' && item.href.startsWith('?research=')))
    && match(normalise([item.title, item.question, item.stage, item.terms, 'intro' in item ? item.intro : ''].join(' '))))
}
