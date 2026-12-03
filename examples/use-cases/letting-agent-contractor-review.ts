import {
  LETTING_AGENT_CONTRACTOR_REVIEW_PROFILE,
  NIP85_KINDS,
  aggregateIdentifierContributions,
  canonicalDomainSubject,
  contributeIdentifierAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  memberIndex,
  nonSignerPubkeys,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'letting-agent-contractor-review'

// The subject is a business that lets or repairs tenants' homes, here a letting
// agent, by the domain it trades under. A private landlord is a person, and is
// never a subject, and no name or property address goes in the subject or the
// assertion. canonicalDomainSubject lower-cases the host and drops a trailing
// dot, but it keeps a www. prefix, keeps a path given without a scheme, and
// keeps a host in another script as written, so pass it the bare host, in its
// xn-- form where it is in another script. The domain is made up. The k value
// and the bound on each rank are this profile's, read from the profile. The
// ring is formed for this agent's tenants: a tenants' union checks each
// member's tenancy and admits a fresh random key used in this ring only. The
// member keys here are fixed stand-ins. Each member scores in coarse steps,
// because every value is public: 100 kept to the tenancy, 50 kept to it late or
// only after a complaint, 0 did not keep to it. The bound checks only the
// range, so the collector refuses any other value. The aggregator takes the
// same bound, and refuses a contribution without a rank, which would void the
// proof. The agent knows its tenants and how it treated each of them, so a
// deployment publishes only once the ring is well above the threshold. Three of
// the ring's eight members score here: a score from every one of them would
// show that each took part, and a collector that saw who sent each score would
// know who gave it.
const agent = canonicalDomainSubject('lettings.example')
const namespace = LETTING_AGENT_CONTRACTOR_REVIEW_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the letting profile names its k namespace')
const scoreBound = LETTING_AGENT_CONTRACTOR_REVIEW_PROFILE.metrics[0].contribution
if (scoreBound === undefined) throw new Error('the letting profile bounds each rank')
const scoreBounds = { rank: scoreBound }
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])

const scores = [50, 100, 0]
const contributions = defaultMembers.map((member, index) =>
  contributeIdentifierAssertion(
    circle,
    agent,
    namespace,
    { rank: scores[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  agent,
  namespace,
  contributions,
  { proofVersion, contributionBounds: scoreBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: agent,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: scoreBounds,
})
