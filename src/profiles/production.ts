import { isAuthenticBundle } from './authentic.js'
import { field } from '../field.js'
import { stoppedAtField } from './fields.js'
import { issuesOf } from './coded.js'
import { verificationIssue } from './issues.js'
import { verifyDeploymentBundle } from './bundle.js'
import type { EventTemplate } from '../nip85/types.js'
import type { DeploymentBundleVerification, SignedDeploymentBundle, VerifyDeploymentBundleOptions } from './bundle.js'
import type { VerificationIssue } from './issues.js'

export interface VerifyProductionDeploymentOptions extends VerifyDeploymentBundleOptions {
  /**
   * Require the signed deployment bundle to expire. Defaults to true so stale
   * policy cannot live forever after a circle, profile, or publisher rotates.
   */
  requireBundleExpiry?: boolean
  /**
   * Require the bundled deployment policy to verify Nostr event signatures.
   * Defaults to true for relay-fetched production assertions.
   */
  requireSignedEvents?: boolean
}

export interface ProductionDeploymentVerification extends DeploymentBundleVerification {
  decision: 'accept' | 'reject'
  issues: VerificationIssue[]
}

function requiresNostrSignature(policy: unknown): boolean {
  return policy !== null && typeof policy === 'object'
    && field(policy, 'requireNostrSignature') === true
}

function productionHardeningIssues(
  given: SignedDeploymentBundle,
  policyApplied: boolean,
  options: VerifyProductionDeploymentOptions,
): VerificationIssue[] {
  const issues: VerificationIssue[] = []
  // A bundle is fetched, and what arrives need not be an object
  const bundle = (given !== null && typeof given === 'object' ? given : {}) as SignedDeploymentBundle

  if (field(options, 'requireBundleExpiry') !== false && field(bundle, 'expiresAt') === undefined) {
    issues.push(verificationIssue(
      'bundle.expiry_required',
      'production verifier requires bundle.expiresAt',
      'bundle.expiresAt',
    ))
  }

  // The policy is read only where it was applied: from an authentic bundle,
  // whose policy is still JSON and need not be an object
  if (policyApplied && field(options, 'requireSignedEvents') !== false && !requiresNostrSignature(bundle.policy)) {
    issues.push(verificationIssue(
      'policy.nostr_signature_not_required',
      'production verifier requires policy.requireNostrSignature = true',
      'bundle.policy.requireNostrSignature',
    ))
  }

  return issues
}

/**
 * Verify a production deployment in one call.
 *
 * This wraps `verifyDeploymentBundle()` and adds opinionated fail-closed
 * controls that production relay/client integrations normally need: trusted
 * bundle publishers, expiring policy bundles, and signed relay-fetched events.
 */
export function verifyProductionDeployment(
  events: EventTemplate | readonly EventTemplate[],
  bundle: SignedDeploymentBundle,
  options: VerifyProductionDeploymentOptions = {},
): ProductionDeploymentVerification {
  const base = verifyDeploymentBundle(events, bundle, options)
  // A policy the verifier stopped at, for a field of the wrong type, is read
  // no further here either
  const policyRead = isAuthenticBundle(base.bundle) && !stoppedAtField(base.deployment.issues)
  const hardeningIssues = productionHardeningIssues(bundle, policyRead, options)
  const issues = [
    ...issuesOf(base),
    ...hardeningIssues,
  ]
  // The errors are the issues' own messages, so the two lists cannot fall out of step
  const errors = issues.map(issue => issue.message)
  const valid = base.valid && hardeningIssues.length === 0

  return {
    ...base,
    decision: valid ? 'accept' : 'reject',
    errors,
    issues,
    valid,
  }
}
