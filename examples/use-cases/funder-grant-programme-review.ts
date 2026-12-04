import {
  FUNDER_GRANT_PROGRAMME_REVIEW_PROFILE,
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

const slug = 'funder-grant-programme-review'

// The subject is the funder, an organisation, by the domain it runs its
// programmes from: pass canonicalDomainSubject the bare host, in its xn-- form
// where it is in another script. A score of the domain covers every programme
// run from it. The domain is made up. The k value and the bound on each rank
// are this profile's, read from the profile. The ring is formed for the whole
// association of applicants, not for one funder's applicants, so membership
// shows that a member belongs to the association, not where they applied: a
// curator the association trusts admits a fresh random key from each member
// for the round, and each member scores only the funders they applied to, once
// the funder has decided their application. The member keys here are fixed
// stand-ins. Each member scores how the funder handled their application
// against what it publishes about its criteria, timing, and terms, in coarse
// steps, because every value is public: 100 as published, 50 late or in part,
// 0 not as published. The bound checks only the range, so the collector
// refuses any other value. The aggregator takes the same bound, and refuses a
// contribution without a rank. The funder knows who applied and whom it turned
// down, so a deployment publishes only once well more members have applied
// than the threshold. Three of the ring's eight members score here: a score
// from every one of them would show that each took part, and a collector that
// saw who sent each score would know who gave it.
const funder = canonicalDomainSubject('funder.example')
const namespace = FUNDER_GRANT_PROGRAMME_REVIEW_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the funder profile names its k namespace')
const scoreBound = FUNDER_GRANT_PROGRAMME_REVIEW_PROFILE.metrics[0].contribution
if (scoreBound === undefined) throw new Error('the funder profile bounds each rank')
const scoreBounds = { rank: scoreBound }
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])

const scores = [50, 0, 50]
const contributions = defaultMembers.map((member, index) =>
  contributeIdentifierAssertion(
    circle,
    funder,
    namespace,
    { rank: scores[index] },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  funder,
  namespace,
  contributions,
  { proofVersion, contributionBounds: scoreBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject: funder,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  contributionBounds: scoreBounds,
})
