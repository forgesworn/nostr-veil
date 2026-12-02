import { contributionBoundProblem } from '../proof/bounds.js'
import { field } from '../field.js'
import { isCollection } from '../proof/collection.js'
import type { ContributionBound, ContributionBounds } from '../proof/types.js'

/** The bounds as the checks read them, and where reading stopped */
export interface BoundsRead {
  bounds: ContributionBounds | undefined
  /** The name of the bound where reading stopped at a fault, if it did */
  stop?: string
}

/**
 * The bounds as the checks read them, each at most once, so that what is
 * checked is what is used: the profile verifier's turn-away and every event's
 * proof check see the same values, and `createDeploymentPolicy` keeps the
 * bounds it checked. Reading stops where the checks stop, at the first fault
 * in the order the bounds are given:
 * - a bound that is an object, under a name that is not blank, is copied as
 *   its min, max, integer and required read, frozen and with no prototype,
 *   and reading stops after it if the checks find a fault in it;
 * - a bound that is null, a list or not an object, or one under a blank name,
 *   is kept as given, unread, and reading stops there;
 * - every bound after the first fault is kept as given, unread.
 * `stop` names the bound where reading stopped. The copy lists names that are
 * array indices first, as any ordinary object does, so for bounds given in
 * another order the fault is named by checking that bound alone.
 */
export function readBounds(bounds: ContributionBounds | undefined, order?: readonly string[]): BoundsRead {
  if (typeof bounds !== 'object' || bounds === null || Array.isArray(bounds) || isCollection(bounds)) return { bounds }
  // No prototype, so that a bound named __proto__ is kept as a key
  const read = Object.create(null) as Record<string, ContributionBound>
  let fault = false
  let stop: string | undefined
  // In the order given where the caller kept it, as a copy cannot keep it
  const listed = order === undefined
    ? Object.entries(bounds)
    : order.map(name => [name, (bounds as Record<string, ContributionBound>)[name]] as const)
  for (const [name, bound] of listed) {
    if (fault || name.trim() === '' || typeof bound !== 'object' || bound === null || Array.isArray(bound) || isCollection(bound)) {
      if (!fault) stop = name
      read[name] = bound
      fault = true
      continue
    }
    const min = field(bound, 'min')
    const max = field(bound, 'max')
    const integer = field(bound, 'integer')
    const required = field(bound, 'required')
    const copy = Object.create(null) as Record<string, unknown>
    if (min !== undefined) copy.min = min
    if (max !== undefined) copy.max = max
    if (integer !== undefined) copy.integer = integer
    if (required !== undefined) copy.required = required
    read[name] = Object.freeze(copy) as ContributionBound
    if (contributionBoundProblem(copy, name) !== undefined) fault = true
    if (fault) stop = name
  }
  return { bounds: Object.freeze(read), stop }
}

/** The bounds as the checks read them: see {@link readBounds} */
export function boundsAsRead(bounds: ContributionBounds | undefined): ContributionBounds | undefined {
  return readBounds(bounds).bounds
}
