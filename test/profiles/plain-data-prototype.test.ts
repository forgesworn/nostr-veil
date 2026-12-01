import { describe, expect, it } from 'vitest'
import { createDeploymentPolicy, createSignedDeploymentBundle, USER_REPUTATION_ABUSE_REPORTING_PROFILE } from '../../src/index.js'
import type { UseCaseDeploymentPolicy } from '../../src/index.js'

const profile = USER_REPUTATION_ABUSE_REPORTING_PROFILE
const NOW = 1_778_000_000
const gate = { acceptedCircleIds: ['ab'.repeat(32)], expectedSubject: 'cd'.repeat(32), now: NOW }
const bounds = { metricPolicies: { required: true, min: 90, max: 100 }, contributionBounds: { min: 90, max: 100 } }
type Field = keyof typeof bounds
const fields: Field[] = ['metricPolicies', 'contributionBounds']
const build = (field: Field, value: unknown): unknown => createDeploymentPolicy(profile, { ...gate, [field]: value } as never)[field]
const sign = (policy: unknown): unknown => createSignedDeploymentBundle(policy as UseCaseDeploymentPolicy, { id: 'gate', issuedAt: NOW, privateKey: '44'.repeat(32) }).policy

/** What a call gives, as JSON, or the error it throws */
type Outcome = { gives: string } | { throws: string }

function named(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : `throws ${String(error)}`
}

function outcome(run: () => unknown): Outcome {
  try {
    return { gives: JSON.stringify(run()) }
  } catch (error) {
    return { throws: named(error) }
  }
}

/**
 * What a call gives while Object.prototype holds a field, read once the field
 * is gone again, so that nothing but the call runs while it is there
 */
function outcomeWhileHeld(name: string, value: unknown, run: () => unknown): Outcome {
  const prototype = Object.prototype as Record<string, unknown>
  Object.defineProperty(prototype, name, { value, enumerable: true, configurable: true, writable: true })
  let given: unknown
  let thrown: { error: unknown } | undefined
  try {
    given = run()
  } catch (error) {
    thrown = { error }
  } finally {
    delete prototype[name]
  }
  return thrown === undefined ? { gives: JSON.stringify(given) } : { throws: named(thrown.error) }
}

// Every name the plain-data walk, the builder's two maps and their checks
// read by name from an object that may not hold it, and every field of a
// property descriptor
const names = ['value', 'get', 'set', 'writable', 'enumerable', 'configurable', 'problem', 'copy', 'root', 'anyNumber', 'keepUndefinedFields', 'nullPrototype', 'order', 'min', 'max', 'integer', 'required']
const held: Array<[string, unknown]> = [['true', true], ['a number', 0], ['a string', 'held'], ['an object', { min: 0, max: 1_000_000 }], ['a function', () => 1]]

/** Each input is made before Object.prototype is given anything, and the call alone runs while it holds the field */
function differences(inputs: Array<[string, () => unknown]>, name: string, run: (given: unknown) => unknown, values = held): string[] {
  const found: string[] = []
  for (const [what, make] of inputs) {
    const expected = JSON.stringify(outcome(() => run(make())))
    for (const [kind, value] of values) {
      const given = make()
      const whileHeld = JSON.stringify(outcomeWhileHeld(name, value, () => run(given)))
      if (whileHeld !== expected) found.push(`${what}, holding ${kind}: ${whileHeld} where otherwise ${expected}`)
    }
  }
  return found
}

describe('fields added to Object.prototype', () => {
  const inputs = (field: Field): Array<[string, () => unknown]> => {
    const bound = bounds[field]
    return [
      ['plain bounds', () => ({ rank: { ...bound } })],
      ['an entry that leaves its bounds out', () => ({ rank: {} })],
      ['an entry with a field left undefined', () => ({ rank: { ...bound, integer: undefined } })],
      ['an entry that is undefined', () => ({ rank: undefined })],
      ['an entry given through a getter', () => Object.defineProperty({}, 'rank', { enumerable: true, get: () => ({ ...bound }) })],
      ['a bound given through a getter', () => ({ rank: Object.defineProperty({}, 'min', { enumerable: true, get: () => 90 }) })],
      ['an entry that is a class instance', () => ({ rank: new (class Bound { min = 90 })() })],
      ['a bound that is not finite', () => ({ rank: { min: Infinity } })],
      ['bounds named like indices, out of order', () => ({ rank: { ...bound }, 7: { min: 1 }, 3: { min: 2 } })],
    ]
  }

  // The builder's last check is the verifiers' own check of a policy's fields,
  // which reads a metric policy's required and integer flags as any property
  // is read, as before: a metric policy that leaves either out is refused while
  // Object.prototype holds that name as anything but true, false or undefined.
  // That check reads the policy built, not the maps given, so there the two
  // names are held only as true and false, which it takes.
  const readByTheFieldCheck: Record<Field, string[]> = { metricPolicies: ['required', 'integer'], contributionBounds: [] }
  const flags: Array<[string, unknown]> = [['true', true], ['false', false]]

  it.each(fields.flatMap(field => names.map(name => [field, name] as const)))('change nothing the builder does with %s while it holds %s', (field, name) => {
    const values = readByTheFieldCheck[field].includes(name) ? flags : held
    expect(differences(inputs(field), name, given => build(field, given), values)).toEqual([])
  })

  const base = (): Record<string, unknown> => ({ ...createDeploymentPolicy(profile, { ...gate, metricPolicies: { rank: { ...bounds.metricPolicies } }, contributionBounds: { rank: { ...bounds.contributionBounds } } }) })
  const deep = (levels: number): unknown => (levels === 0 ? {} : { inner: deep(levels - 1) })
  const policies: Array<[string, () => unknown]> = [
    ['a policy the builder made', base],
    ['a policy with a field left undefined', () => ({ ...base(), note: undefined })],
    ['a policy holding a number that is not finite', () => ({ ...base(), note: Infinity })],
    ['a policy with a field given through a getter', () => Object.defineProperty(base(), 'note', { enumerable: true, get: () => 'held' })],
    ['a policy nested too deeply', () => ({ ...base(), note: deep(101) })],
  ]

  it.each(names)('change nothing the bundle signer does while it holds %s', name => {
    expect(differences(policies, name, sign)).toEqual([])
  })
})

/**
 * What a call gives while a prototype holds a field at an array index, read
 * once the field is gone again, so that nothing but the call runs while it is
 * there
 */
function outcomeWhileIndexHeld(holder: object, descriptor: PropertyDescriptor, run: () => unknown): Outcome {
  Object.defineProperty(holder, '0', { ...descriptor, configurable: true })
  let given: unknown
  let thrown: { error: unknown } | undefined
  try {
    given = run()
  } catch (error) {
    thrown = { error }
  } finally {
    delete (holder as Record<string, unknown>)['0']
  }
  return thrown === undefined ? { gives: JSON.stringify(given) } : { throws: named(thrown.error) }
}

describe('a field at an array index on a prototype', () => {
  // A field at index 0 of every list: an accessor whose getter names another
  // metric and whose setter keeps nothing, or a field that cannot be written
  const holders: Array<[string, object]> = [['Object.prototype', Object.prototype], ['Array.prototype', Array.prototype]]
  const kinds: Array<[string, PropertyDescriptor]> = [
    ['an accessor', { get: () => 'other', set: () => undefined }],
    ['a field that cannot be written', { value: 'other', writable: false }],
  ]
  const cases = holders.flatMap(([where, holder]) => kinds.map(([kind, descriptor]) => [where, kind, holder, descriptor] as const))

  it.each(cases)('builds contribution bounds as it does otherwise, or refuses them, while %s holds %s at index 0', (_where, _kind, holder, descriptor) => {
    const make = (): unknown => ({ rank: { min: 90, max: 100 }, other: { min: 0, max: 1 } })
    const expected = outcome(() => build('contributionBounds', make()))
    const given = make()
    const found = outcomeWhileIndexHeld(holder, descriptor, () => build('contributionBounds', given))

    const verdict = 'throws' in found ? 'refuses' : JSON.stringify(found) === JSON.stringify(expected) ? 'builds as otherwise' : `builds ${found.gives}`
    expect(['refuses', 'builds as otherwise']).toContain(verdict)
  })

  it.each(cases)('copies a list beside the bounds as it does otherwise while %s holds %s at index 0', (_where, _kind, holder, descriptor) => {
    const make = (): unknown => ({ rank: { min: 90, max: 100, note: [1, 2] } })
    const expected = outcome(() => build('contributionBounds', make()))
    const given = make()

    expect(outcomeWhileIndexHeld(holder, descriptor, () => build('contributionBounds', given))).toEqual(expected)
  })
})
