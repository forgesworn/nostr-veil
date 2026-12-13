import { checkPresentation, verifyMembershipProof } from './roster/verify.js'
import fixture from './roster/fixture.json' with { type: 'json' }
export { checkPresentation, verifyMembershipProof } from './roster/verify.js'

/** Recheck the same synthetic proofs online or offline. No proving dependencies. */
export function runRoster(sample = fixture) {
  const { member, extra, revoked, obsolete, roster } = sample
  const spent = new Set<string>()
  const accepted = checkPresentation(sample, member, spent)
  return {
    members: roster.size, revision: roster.revision,
    proofBytes: new TextEncoder().encode(JSON.stringify(member)).length,
    accepted, replayRejected: !checkPresentation(sample, member, spent),
    validAlternatives: [extra, revoked, obsolete].every(verifyMembershipProof),
    extraRejected: !checkPresentation(sample, extra, new Set()),
    revokedRejected: !checkPresentation(sample, revoked, new Set()),
    obsoleteRejected: !checkPresentation(sample, obsolete, new Set()),
  }
}
