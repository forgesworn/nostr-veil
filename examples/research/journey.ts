// The public fixture is just the door's view of a synthetic rehearsal.
// It cannot attest to the private decisions that led to each roster update.
import { approvedRoster, checkPresentation, inputs, verifyMembershipProof, type Context, type Presentation } from './roster/verify.js'

type Attempt = Context & { proof: Presentation }

export function replayJourney({ rounds }: { rounds: Attempt[] }) {
  function requireCheck(valid: boolean) {
    if (!valid) throw new Error('Inconsistent door transcript')
  }
  requireCheck(rounds.length === 7)
  const [first, second, renewed, withdrawn, appealed, rejoined, later] = rounds
  const { group, opensAt, expiresAt, root, revision, size } = first.roster
  const spent = new Set<string>()
  const expected = [0, 0, 1, 2, 3, 4, 4]
  const nonces = new Set<string>()
  for (const [index, attempt] of rounds.entries()) {
    const { request, policy, roster, proof, now } = attempt
    const { message, scope } = inputs(roster, request)
    const absent = attempt === withdrawn || attempt === appealed
    requireCheck(roster.group === group && roster.size === size - Number(absent) &&
      roster.revision === revision + expected[index] && request.room === first.request.room &&
      !nonces.has(request.nonce) && now >= (rounds[index - 1]?.now ?? 0) &&
      JSON.stringify(policy.approvers) === JSON.stringify(first.policy.approvers) &&
      (attempt === later ? roster.opensAt >= expiresAt : roster.opensAt === opensAt && roster.expiresAt === expiresAt) &&
      (absent ? roster.root !== root && roster.root === withdrawn.roster.root : roster.root === root) &&
      proof.signals[0] === root && proof.signals[2] === String(message) && proof.signals[3] === String(scope) &&
      (proof.signals[1] === first.proof.signals[1]) === (attempt !== later))
    nonces.add(request.nonce)
    if (absent) {
      // Check signatures and challenge separately. A denial alone does not
      // show that the proof was valid for the old root.
      requireCheck(approvedRoster(policy, roster) && verifyMembershipProof(proof) &&
        /^[0-9a-f]{64}$/.test(request.nonce) && request.issuedAt >= roster.opensAt && request.issuedAt <= now &&
        now < request.expiresAt && now < roster.expiresAt && request.expiresAt - request.issuedAt <= 60)
    } else {
      requireCheck(checkPresentation(attempt, proof, new Set()))
    }
  }
  return {
    members: size, admitted: checkPresentation(first, first.proof, spent),
    repeatDenied: !checkPresentation(second, second.proof, spent),
    renewed: renewed.roster.revision === first.roster.revision + 1,
    recoveryDenied: !checkPresentation(renewed, renewed.proof, spent),
    withdrawalDenied: !checkPresentation(withdrawn, withdrawn.proof, new Set()),
    appealStillDenied: !checkPresentation(appealed, appealed.proof, new Set()),
    rejoinStillSpent: !checkPresentation(rejoined, rejoined.proof, spent),
    nextRoundAdmitted: checkPresentation(later, later.proof, spent),
  }
}
