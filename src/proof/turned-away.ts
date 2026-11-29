import { proofErrorKinds } from './error-kinds.js'
import type { ProofVerification } from './types.js'

/**
 * The result for a proof from a circle the caller does not accept, turned
 * away before any of its signatures is read. Its one error is marked as such,
 * so the verifier above can tell it from a proof that is not sound.
 *
 * Internal: not exported from the package.
 */
export function circleNotAccepted(circleSize: number): ProofVerification {
  const errors: string[] = []
  proofErrorKinds.push(errors, 'Circle is not accepted', 'circle-not-accepted')
  return {
    valid: false,
    circleSize,
    threshold: 0,
    distinctSigners: 0,
    subjectInRing: false,
    independentSigners: 0,
    errors,
  }
}
