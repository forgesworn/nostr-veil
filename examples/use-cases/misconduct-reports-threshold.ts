import {
  NIP85_KINDS,
  aggregateContributions,
  canonicalPubkeySubject,
  contributeAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  defaultMembers,
  memberIndex,
  nonSignerPubkeys,
  proofVersion,
  subjectPubkey,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'misconduct-reports-threshold'

// The subject is the pubkey of the person reported, here a stand-in key that
// is not in the roster. The roster's ring holds eight members and three of
// them report. A count equal to the size of the ring would show that every
// member reported, so a deployment keeps the ring well above the threshold,
// and its collector takes reports without seeing who sent them. Each member
// who has something to report contributes { reports_cnt_recd: 1 }, and the
// collector holds the reports until enough distinct members have made one. The
// published sum is the number of reports, and it equals the number of distinct
// signers because the aggregator and the verifier both bound each report to
// exactly 1. Where the person reported is a member, the profile verifier sets
// one signature aside, so the count needs one more report.
const reported = canonicalPubkeySubject(subjectPubkey)
const circle = createTrustCircle([...defaultMembers.map(member => member.pub), ...nonSignerPubkeys])
const reportBounds = { reports_cnt_recd: { min: 1, max: 1, integer: true, required: true } }

const contributions = defaultMembers.map(reporter =>
  contributeAssertion(
    circle,
    reported,
    { reports_cnt_recd: 1 },
    reporter.priv,
    memberIndex(circle, reporter.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateContributions(
  circle,
  reported,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: reportBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.USER,
  subject: reported,
  subjectTag: 'p',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: reportBounds,
})
