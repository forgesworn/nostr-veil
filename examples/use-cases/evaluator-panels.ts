import {
  NIP85_KINDS,
  aggregateEventContributions,
  canonicalEventSubject,
  computeEventId,
  contributeEventAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  exampleNow,
  memberIndex,
  outsideSubjectPubkey,
  proofVersion,
  quietMembers,
  subjectPubkey,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'evaluator-panels'

// The output is a NIP-90 job result: a service's answer to a customer's job
// request, with a kind 1000 above the request's. It carries the request in its
// request tag and names it in its e tag, so its event id commits to the request
// as well as the output. The subject is that id: an answer produced again is a
// new event and so a new subject. Before acting, a verifier fetches the result
// and checks its id and the service's signature. This example only computes
// the ids, and the keys, the request and the output are stand-ins. The service
// is not in the panel. Each judge scores the output under the rubric the panel
// publishes, in coarse steps because every score is public: 100 meets the
// rubric, 75 minor faults, 50 major faults, 25 mostly wrong, 0 wrong or
// unusable. Three of the panel's five judges score here: the ring lists all
// five, so a score from every one of them would show that each took part, and
// a collector that saw who sent each score would know who gave it.
export const jobRequest = {
  pubkey: outsideSubjectPubkey,
  created_at: exampleNow - 900,
  kind: 5050,
  tags: [['i', '(the input)', 'text']],
  content: '',
}
export const jobResult = {
  pubkey: subjectPubkey,
  created_at: exampleNow - 600,
  kind: jobRequest.kind + 1000,
  tags: [
    ['request', JSON.stringify(jobRequest)],
    ['e', computeEventId(jobRequest)],
    ['p', jobRequest.pubkey],
  ],
  content: '(the output)',
}
const output = canonicalEventSubject(computeEventId(jobResult))
const panel = createTrustCircle([...defaultMembers, ...quietMembers].map(judge => judge.pub))

const scores = [75, 100, 75]
const contributions = defaultMembers.map((judge, index) =>
  contributeEventAssertion(
    panel,
    output,
    { rank: scores[index] },
    judge.priv,
    memberIndex(panel, judge.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateEventContributions(
  panel,
  output,
  contributions,
  { proofVersion },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: output,
  subjectTag: 'e',
  circleId: panel.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
})
