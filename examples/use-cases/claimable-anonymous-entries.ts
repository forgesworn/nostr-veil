import {
  CLAIMABLE_ANONYMOUS_ENTRIES_PROFILE,
  NIP85_KINDS,
  aggregateEventContributions,
  canonicalEventSubject,
  contributeEventAssertion,
  createTrustCircle,
  signEvent,
  verifyProof,
  verifySignedEvent,
} from 'nostr-veil'
import type { EventTemplate, SignedEvent } from 'nostr-veil'
import {
  exampleKeys,
  exampleNow,
  memberIndex,
  proofVersion,
  verifyUseCaseAssertion,
  withCreatedAt,
} from './_shared.js'

const slug = 'claimable-anonymous-entries'

// The subject is the id of a submission event, posted under a throwaway key
// with no name in it, and judged without its author's name. The ring is the
// contest's entrants: each enrolled a fresh random key for this contest only,
// and the curator formed the circle with a scope used for this contest only,
// which a later claim needs. Three entrants who made the submission together
// each contribute { rank: 1 }, bounded to exactly 1, so the summed rank is the
// number of entrant keys that stand behind it. A solo entry carries one
// signature, and verifies under a deployment policy that lowers the threshold
// to one. Three of the ring's eight sign here: a team that filled the ring
// would show that each of them signed. The contest, its scope, the
// submission's id, and the keys are stand-ins.
const scope = 'entries.prize.example-2026'
const submission = canonicalEventSubject('c7'.repeat(32))
const signatureBound = CLAIMABLE_ANONYMOUS_ENTRIES_PROFILE.metrics[0].contribution
if (signatureBound === undefined) throw new Error('the entry profile bounds each signature')
const signatureBounds = { rank: signatureBound }
const entrants = exampleKeys(['71', '72', '73', '74', '75', '76', '78', '79'])
const circle = createTrustCircle(entrants.map(member => member.pub), { scope })
const team = [entrants[1], entrants[4], entrants[6]]

const contributions = team.map(member =>
  contributeEventAssertion(
    circle,
    submission,
    { rank: 1 },
    member.priv,
    memberIndex(circle, member.pub),
    { proofVersion },
  ),
)

export const assertion = withCreatedAt(aggregateEventContributions(
  circle,
  submission,
  contributions,
  { proofVersion, aggregate: 'sum', contributionBounds: signatureBounds },
))

export const result = verifyUseCaseAssertion(slug, assertion, {
  kind: NIP85_KINDS.EVENT,
  subject: submission,
  subjectTag: 'e',
  circleId: circle.circleId,
  minDistinctSigners: 3,
  freshAfter: assertion.created_at - 300,
  requireAggregate: 'sum',
  contributionBounds: signatureBounds,
})

// After judging, one of the team chooses to claim the entry under a key of
// their own: they sign the same subject again with the same ring key, from a
// ring of that key and the key they claim under, with the contest's scope, so
// the signature's key image is the one the entry already holds. They publish
// the claim signed by the key they named. The claimant's key is a stand-in,
// and the claim is checked here, not published.
const author = team[1]
const claimant = exampleKeys(['7a'])[0]
const claimCircle = createTrustCircle([author.pub, claimant.pub], { scope })
export const claim = signEvent({
  ...aggregateEventContributions(
    claimCircle,
    submission,
    [contributeEventAssertion(claimCircle, submission, { rank: 1 }, author.priv, memberIndex(claimCircle, author.pub), { proofVersion })],
    { proofVersion, aggregate: 'sum', contributionBounds: signatureBounds },
  ),
  created_at: exampleNow + 30 * 24 * 60 * 60,
}, claimant.priv)

const tagOf = (event: EventTemplate, name: string) => event.tags.find(tag => tag[0] === name)?.[1]
const ringOf = (event: EventTemplate) => event.tags.find(tag => tag[0] === 'veil-ring')?.slice(1) ?? []
const keyImages = (event: EventTemplate) => event.tags.filter(tag => tag[0] === 'veil-sig').map(tag => tag[2])
const verifies = (event: EventTemplate) =>
  verifyProof(event, { requireProofVersion: proofVersion, requireAggregate: 'sum', contributionBounds: signatureBounds }).valid

/**
 * Whether a signed claim ties an accepted entry to the key that published the
 * claim: both verify, the claim names the entry's kind and subject under the
 * contest's scope, its ring is two keys, one from the entry's ring and the
 * other the publisher, which is not in the entry's ring, and its one
 * signature carries a key image the entry holds.
 */
export function claimLinks(entry: EventTemplate, signedClaim: SignedEvent): boolean {
  if (!verifySignedEvent(signedClaim) || !verifies(entry) || !verifies(signedClaim)) return false
  if (signedClaim.kind !== entry.kind || tagOf(signedClaim, 'd') !== tagOf(entry, 'd')) return false
  if (tagOf(entry, 'veil-scope') !== scope || tagOf(signedClaim, 'veil-scope') !== scope) return false
  const ring = ringOf(signedClaim)
  const entryRing = ringOf(entry)
  if (ring.length !== 2 || !ring.includes(signedClaim.pubkey) || entryRing.includes(signedClaim.pubkey)) return false
  const ringKey = ring.find(member => member !== signedClaim.pubkey)
  if (ringKey === undefined || !entryRing.includes(ringKey)) return false
  const signatures = keyImages(signedClaim)
  return signatures.length === 1 && keyImages(entry).includes(signatures[0])
}

if (!claimLinks(assertion, claim)) throw new Error(`${slug}: the claim does not link to the entry`)
