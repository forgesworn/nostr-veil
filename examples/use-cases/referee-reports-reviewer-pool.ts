import {
  NIP85_KINDS,
  REFEREE_REPORTS_REVIEWER_POOL_PROFILE,
  aggregateEventContributions,
  canonicalEventSubject,
  contributeEventAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  exampleKeys,
  memberIndex,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'referee-reports-reviewer-pool'

// The subject is the id of a report event, which names the paper and the
// round and holds the report as its writers wrote it. The ring is the round's
// whole reviewer pool, not the paper's reviewers: each member enrolled a
// fresh random key for the round. Each reviewer who wrote the report
// contributes { rank: 1 }, bounded to exactly 1, so the summed rank is the
// number of pool keys that stand behind it. Here the paper's three reviewers
// wrote one report together, which meets the profile's threshold of three; a
// report one reviewer writes alone carries one signature, and verifies under
// a deployment policy that lowers the threshold to one. The report's id and
// the keys are stand-ins.
const reportEventId = canonicalEventSubject('b6'.repeat(32))
const signatureBound = REFEREE_REPORTS_REVIEWER_POOL_PROFILE.metrics[0].contribution
if (signatureBound === undefined) throw new Error('the referee report profile bounds each signature')
const signatureBounds = { rank: signatureBound }
const pool = exampleKeys(['51', '52', '53', '54', '56', '57', '58', '59'])
const circle = createTrustCircle(pool.map(member => member.pub))
const writers = [pool[1], pool[4], pool[6]]

const contributions = writers.map(writer =>
  contributeEventAssertion(
    circle,
    reportEventId,
    { rank: 1 },
    writer.priv,
    memberIndex(circle, writer.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateEventContributions(
  circle,
  reportEventId,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: signatureBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: reportEventId,
  subjectTag: 'e',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: signatureBounds,
})
