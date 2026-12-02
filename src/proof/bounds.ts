import type { ContributionBounds } from './types.js'
import { isCollection } from './collection.js'
import { field } from '../field.js'

/** An object whose bounds are its fields: not a list, and not a Map, Set or other collection */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && !isCollection(value)
}

/**
 * Describe what is wrong with the bound for one metric, or return `undefined`
 * when it is well formed.
 *
 * @param bound - The value to check
 * @param label - Name used in the message, for example `contributionBounds.rank`
 */
export function contributionBoundProblem(bound: unknown, label: string): string | undefined {
  if (!isPlainObject(bound)) return `${label} must be an object with min, max, integer or required`

  const min = field(bound, 'min')
  const max = field(bound, 'max')
  const integer = field(bound, 'integer')
  const required = field(bound, 'required')
  if (min !== undefined && (typeof min !== 'number' || !Number.isFinite(min))) {
    return `${label}.min must be a finite number`
  }
  if (max !== undefined && (typeof max !== 'number' || !Number.isFinite(max))) {
    return `${label}.max must be a finite number`
  }
  if (typeof min === 'number' && typeof max === 'number' && min > max) {
    return `${label}.min must be <= max`
  }
  if (integer !== undefined && typeof integer !== 'boolean') {
    return `${label}.integer must be a boolean`
  }
  if (required !== undefined && typeof required !== 'boolean') {
    return `${label}.required must be a boolean`
  }

  return undefined
}

/**
 * Describe what is wrong with a set of contribution bounds, or return
 * `undefined` when they are well formed.
 *
 * Bounds arrive from deployment policy and signed bundles as well as from
 * code, so they are checked before use and a malformed set fails closed.
 *
 * @param bounds - The value to check
 * @param label - Name used in the message, for example `policy.contributionBounds`
 */
export function contributionBoundsProblem(bounds: unknown, label = 'contributionBounds'): string | undefined {
  if (!isPlainObject(bounds)) return `${label} must be an object keyed by metric name`

  for (const [name, bound] of Object.entries(bounds)) {
    if (name.trim() === '') return `${label} metric name must be non-empty`
    const problem = contributionBoundProblem(bound, `${label}.${name}`)
    if (problem !== undefined) return problem
  }

  return undefined
}

/**
 * List how one contribution's metrics break the given bounds. An empty array
 * means the contribution is inside them.
 *
 * `aggregateContributions` and `verifyProof` apply this to every contribution
 * when `contributionBounds` is set. An aggregator can call it directly to drop
 * a bad contribution before it aggregates the rest.
 *
 * @param metrics - The metrics of one contribution
 * @param bounds - Well-formed bounds; see {@link contributionBoundsProblem}
 *
 * @example
 * contributionBoundViolations({ rank: 3 }, { rank: { min: 0, max: 1, integer: true } })
 * // ['metric "rank" value 3 is above the contribution maximum 1']
 *
 * @example
 * contributionBoundViolations({}, { rank: { required: true } })
 * // ['metric "rank" is missing, as the contribution bounds require']
 */
export function contributionBoundViolations(
  metrics: Readonly<Record<string, number>>,
  bounds: ContributionBounds,
): string[] {
  const violations: string[] = []

  for (const [name, value] of Object.entries(metrics)) {
    if (!Object.hasOwn(bounds, name)) continue
    const bound = bounds[name]

    if (field(bound, 'min') !== undefined && value < (field(bound, 'min') as number)) {
      violations.push(`metric "${name}" value ${value} is below the contribution minimum ${field(bound, 'min') as number}`)
    }
    if (field(bound, 'max') !== undefined && value > (field(bound, 'max') as number)) {
      violations.push(`metric "${name}" value ${value} is above the contribution maximum ${field(bound, 'max') as number}`)
    }
    if (field(bound, 'integer') === true && !Number.isInteger(value)) {
      violations.push(`metric "${name}" value ${value} is not an integer, as the contribution bounds require`)
    }
  }

  // A signer who leaves the metric out still counts towards the threshold
  for (const [name, bound] of Object.entries(bounds)) {
    if (field(bound, 'required') === true && !Object.hasOwn(metrics, name)) {
      violations.push(`metric "${name}" is missing, as the contribution bounds require`)
    }
  }

  return violations
}
