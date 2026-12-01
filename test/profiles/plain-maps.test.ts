import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { createDeploymentPolicy, USER_REPUTATION_ABUSE_REPORTING_PROFILE } from '../../src/index.js'

const profile = USER_REPUTATION_ABUSE_REPORTING_PROFILE
const gate = { acceptedCircleIds: ['ab'.repeat(32)], expectedSubject: 'cd'.repeat(32), now: 1_778_000_000 }
const realm = createContext({})
const bounds = { metricPolicies: { required: true, min: 90, max: 100 }, contributionBounds: { min: 90, max: 100 } }
type Field = keyof typeof bounds
const fields: Field[] = ['metricPolicies', 'contributionBounds']
const build = (field: Field, value: unknown) => createDeploymentPolicy(profile, { ...gate, [field]: value } as never)

// createDeploymentPolicy takes metricPolicies and contributionBounds as plain
// data, as the bundle signer takes a policy: objects whose prototype is this
// realm's plain one or none, with every field an enumerable value under a name
describe('the policy builder takes its maps of bounds as plain data', () => {
  const notAMap = (field: Field): Array<[string, () => unknown]> => [
    ['a list', () => [{ ...bounds[field] }]],
    ['a string', () => 'rank'],
    ['a number', () => 5],
    ['true', () => true],
    ['a Map', () => new Map([['rank', { ...bounds[field] }]])],
    ['a Set', () => new Set([{ ...bounds[field] }])],
  ]

  it.each(fields.flatMap(field => notAMap(field).map(([what, make]) => [field, what, make] as const)))('refuses %s given as %s, as not an object keyed by metric name', (field, _what, make) => {
    expect(() => build(field, make())).toThrow(new RegExp(`^${field} must be an object keyed by metric name$`))
  })

  const notPlain = (field: Field): Array<[string, () => unknown, string]> => {
    const bound = bounds[field]
    return [
      ['a class instance', () => new (class Bounds { rank = { ...bound } })(), `${field} is not a plain object or list`],
      ['an object from another realm', () => runInContext(`({ rank: ${JSON.stringify(bound)} })`, realm) as unknown, `${field} is not a plain object or list`],
      ['an object inheriting its entry', () => Object.create({ rank: { ...bound } }) as object, `${field} is not a plain object or list`],
      ['an entry given through a getter', () => Object.defineProperty({}, 'rank', { enumerable: true, get: () => ({ ...bound }) }), `${field}.rank is read through an accessor`],
      ['an entry that is not enumerable', () => Object.defineProperty({}, 'rank', { value: { ...bound } }), `${field}.rank is not enumerable`],
      ['a field under a symbol', () => ({ rank: { ...bound }, [Symbol('note')]: 1 }), `${field} has a field under a symbol`],
      ['an entry that is a class instance', () => ({ rank: new (class Bound { min = 90 })() }), `${field}.rank is not a plain object or list`],
      ['an entry from another realm', () => ({ rank: runInContext(`(${JSON.stringify(bound)})`, realm) as unknown }), `${field}.rank is not a plain object or list`],
      ['an entry that is a Map', () => ({ rank: new Map(Object.entries(bound)) }), `${field}.rank is not a plain object or list`],
      ['an entry whose bound is given through a getter', () => ({ rank: Object.defineProperty({}, 'min', { enumerable: true, get: () => 90 }) }), `${field}.rank.min is read through an accessor`],
      ['an entry whose bound is inherited', () => ({ rank: Object.create({ min: 90 }) as object }), `${field}.rank is not a plain object or list`],
      ['a map that holds itself', () => {
        const map: Record<string, unknown> = {}
        map.rank = map
        return map
      }, `${field}.rank holds itself`],
    ]
  }

  it.each(fields.flatMap(field => notPlain(field).map(([what, make, problem]) => [field, what, make, problem] as const)))('refuses %s given as %s, as not plain data', (field, _what, make, problem) => {
    expect(() => build(field, make())).toThrow(`${field} must be plain data: ${problem}`)
  })

  // As before: plain data, however it is made
  const plain = (field: Field): Array<[string, () => unknown]> => {
    const bound = bounds[field]
    return [
      ['a plain object', () => ({ rank: { ...bound } })],
      ['an object with no prototype', () => Object.assign(Object.create(null) as object, { rank: Object.assign(Object.create(null) as object, bound) })],
      ['a frozen object', () => Object.freeze({ rank: Object.freeze({ ...bound }) })],
      ['an object read from JSON', () => JSON.parse(JSON.stringify({ rank: bound })) as unknown],
      ['a proxy over a plain object', () => new Proxy({ rank: new Proxy({ ...bound }, {}) }, {})],
      ['an entry with a field left undefined', () => ({ rank: { ...bound, integer: undefined } })],
    ]
  }

  it.each(fields.flatMap(field => plain(field).map(([what, make]) => [field, what, make] as const)))('builds %s given as %s as its plain twin', (field, _what, make) => {
    let held: unknown
    expect(() => { held = build(field, make())[field] }).not.toThrow()

    expect(JSON.stringify(held)).toBe(JSON.stringify(build(field, { rank: { ...bounds[field] } })[field]))
  })

  it.each(fields)('names a %s bound that is not a finite number as before', field => {
    expect(() => build(field, { rank: { min: Infinity } })).toThrow(`${field}.rank.min must be a finite number`)
    expect(() => build(field, { rank: { min: Number.NaN } })).toThrow(`${field}.rank.min must be a finite number`)
  })

  it.each(fields)('refuses a %s entry that is undefined, a list or not an object', field => {
    for (const entry of [undefined, [90, 100], '90', 90]) {
      expect(() => build(field, { rank: entry })).toThrow(`${field}.rank must be an object with min, max, integer or required`)
    }
  })

  it('reads metric policies left out, or null, as none, as before', () => {
    expect(build('metricPolicies', undefined).metricPolicies).toEqual({})
    expect(build('metricPolicies', null).metricPolicies).toEqual({})
  })

  it('reads a metric policy given as null as unset, as before', () => {
    expect(build('metricPolicies', { rank: null, reach: { min: 1 } }).metricPolicies).toEqual({ reach: { min: 1 } })
  })

  it.each(fields)('reads %s nested too deeply as not plain data', field => {
    let deep: Record<string, unknown> = {}
    const top = { rank: deep }
    for (let level = 0; level < 101; level++) {
      const next: Record<string, unknown> = {}
      deep.min = next
      deep = next
    }

    expect(() => build(field, top)).toThrow(`${field} must be plain data: ${field} is nested more than 100 levels deep`)
  })
})
