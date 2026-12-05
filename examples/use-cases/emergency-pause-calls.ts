import {
  EMERGENCY_PAUSE_CALLS_PROFILE,
  NIP85_KINDS,
  aggregateIdentifierContributions,
  contributeIdentifierAssertion,
  createTrustCircle,
} from 'nostr-veil'
import {
  exampleKeys,
  exampleNow,
  memberIndex,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'emergency-pause-calls'

// The subject is one call to pause one system:
// pause:<system id>:<UTC minute the call opens, as YYYYMMDDTHHMMZ>. The member
// who opens the call announces its exact subject to the council, and members
// who agree copy it. The system and its id here are stand-ins, and the call
// opens three minutes and twenty seconds before the example's date. The k
// value and the bound on each call are this profile's, read from the profile.
// The ring is the council's seven members, each with a fresh random key used
// in this ring only. A member who calls the pause contributes
// { reaction_cnt: 1 }; one who does not agree, or cannot be reached, does not
// sign, and the collector publishes nothing until the count reaches the
// threshold. Four of the seven call here. A deployment sets the threshold to
// four, so a pause guard that finds the call names its system, opened inside
// its window, and has not been acted on before, verifies it, pauses the
// system, and tells the operator. The members' cover holds only among those
// who could have signed when the call opened.
const opened = new Date((exampleNow - 200) * 1000).toISOString()
const callMinute = `${opened.slice(0, 16).replace(/[-:]/g, '')}Z`
const subject = `pause:payments.example:${callMinute}`
const namespace = EMERGENCY_PAUSE_CALLS_PROFILE.subjectTagValue
if (namespace === undefined) throw new Error('the pause profile names its k namespace')
const callBound = EMERGENCY_PAUSE_CALLS_PROFILE.metrics[0].contribution
if (callBound === undefined) throw new Error('the pause profile bounds each call')
const callBounds = { reaction_cnt: callBound }
const council = exampleKeys(['b9', 'ba', 'bb', 'bc', 'bd', 'be', 'bf'])
const circle = createTrustCircle(council.map(member => member.pub))
const calling = [council[1], council[2], council[4], council[6]]

const contributions = calling.map(member =>
  contributeIdentifierAssertion(
    circle,
    subject,
    namespace,
    { reaction_cnt: 1 },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateIdentifierContributions(
  circle,
  subject,
  namespace,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: callBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.IDENTIFIER,
  subject,
  subjectTag: 'k',
  subjectTagValue: namespace,
  circleId: circle.circleId,
  minDistinctSigners: 4,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: callBounds,
})
