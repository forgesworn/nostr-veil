/*
 * The walk that reads a value as plain data, as JSON carries it: the bundle
 * signer's, and the deployment policy builder's for its maps of bounds. Each
 * check is of a value's own fields, the rules and the result are read from
 * their own fields, and each field and entry it copies, and each name it
 * lists, is defined from a descriptor with no prototype, so that a field
 * added to Object.prototype is not taken for any of them.
 *
 * Internal: not re-exported from `nostr-veil/profiles`.
 */

/** What JSON carries as given */
export type PlainData = null | string | number | boolean | readonly PlainData[] | { readonly [name: string]: PlainData }

/** How deeply a value read as plain data may nest its objects and lists */
export const MAX_POLICY_DEPTH = 100

/** How a walk reads what it finds */
export interface PlainRules {
  /** The name of what the walk starts from, for the message where it nests too deep */
  readonly root: string
  /** Every number taken as given, for the caller's own checks, where a signed number must be finite */
  readonly anyNumber?: boolean
  /** A field of the root that is undefined kept, for the caller's own checks, where JSON would leave it out */
  readonly keepUndefinedFields?: boolean
  /** Copied into objects with no prototype, so a field the value did not hold reads as undefined however Object.prototype is changed */
  readonly nullPrototype?: boolean
  /**
   * Where given, the names of the root's fields are added to it in the order
   * the walk listed them, which an ordinary object cannot keep for names that
   * look like indices, so the caller can read the copy in the order given
   */
  readonly order?: string[]
}

/** What a walk gives: a plain copy, or where the value is not plain data */
export type PlainRead = { copy: PlainData } | { problem: string }

/** Whether a walk found a problem, read from the result's own field */
export function isProblem(read: PlainRead): read is { problem: string } {
  return Object.hasOwn(read, 'problem')
}

/** Rules frozen on no prototype, so a rule left out reads as unset whatever Object.prototype holds */
export function plainRules(rules: PlainRules): PlainRules {
  return Object.freeze(Object.assign(Object.create(null) as PlainRules, rules))
}

/** The bundle signer's rules: a signed policy */
const SIGNED = plainRules({ root: 'policy' })

/**
 * A data field defined from a descriptor with no prototype, so that no field
 * of Object.prototype is read as part of the descriptor. Defined, not
 * assigned, so a field named __proto__ is kept as a field.
 */
function define(target: object, name: string, value: unknown): void {
  const field = Object.create(null) as PropertyDescriptor
  field.value = value
  field.writable = true
  field.enumerable = true
  field.configurable = true
  Object.defineProperty(target, name, field)
}

/**
 * A plain copy of a value, its fields listed once and each read once from its
 * own property, or a problem where the value is not plain data: strings,
 * numbers, booleans and null, in lists and in objects whose prototype is this
 * realm's plain one or none, every field of them an enumerable value under a
 * name, nested no more than MAX_POLICY_DEPTH deep. An entry of a list that is
 * undefined is a problem, as JSON would write null.
 *
 * Under the signer's rules, the default, a field that is undefined is left
 * out, as JSON leaves it out, and a number that is not finite throws its own
 * error: JSON would write it as null, so `1e999` and `null` would be signed as
 * the same value. Other rules can keep a field of the root that is undefined,
 * take any number, copy into objects with no prototype, and list the root's
 * names in order.
 */
export function plainCopy(
  value: unknown,
  path: string,
  holding: Set<object>,
  depth: number,
  rules: PlainRules = SIGNED,
): PlainRead {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return { copy: value }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) && rules.anyNumber !== true) throw new Error('a signed value cannot hold a number that is not finite')
    return { copy: value }
  }
  if (value === undefined) return { problem: `${path} is undefined` }
  if (typeof value !== 'object') return { problem: `${path} is a ${typeof value}` }
  if (holding.has(value)) return { problem: `${path} holds itself` }
  if (depth >= MAX_POLICY_DEPTH) return { problem: `${rules.root} is nested more than ${MAX_POLICY_DEPTH} levels deep` }
  const list = Array.isArray(value)
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== null && prototype !== (list ? Array.prototype : Object.prototype)) {
    return { problem: `${path} is not a plain object or list` }
  }
  holding.add(value)
  try {
    let length = 0
    if (list) {
      const given: unknown = Object.getOwnPropertyDescriptor(value, 'length')?.value
      if (typeof given !== 'number') return { problem: `${path} has a length that is not a number` }
      length = given
    }
    const entries: PlainData[] = []
    const fields: Record<string, PlainData> = rules.nullPrototype === true ? Object.create(null) as Record<string, PlainData> : {}
    // Listed once, so a proxy cannot list one set of fields for their names
    // and another for their symbols
    for (const name of Reflect.ownKeys(value)) {
      if (typeof name === 'symbol') return { problem: `${path} has a field under a symbol` }
      if (list && name === 'length') continue
      const place = list ? `${path}[${name}]` : `${path}.${name}`
      const field = Object.getOwnPropertyDescriptor(value, name)
      // A name listed with no field, as a proxy can list one, is skipped, as JSON skips it
      if (field === undefined) continue
      // A field of the descriptor's own, so a value on Object.prototype is never taken for one
      if (!Object.hasOwn(field, 'value')) return { problem: `${place} is read through an accessor` }
      if (!field.enumerable) return { problem: `${place} is not enumerable` }
      // A name past the list's length is a field, however it looks
      if (list && !(/^(0|[1-9]\d*)$/u.test(name) && Number(name) < length)) {
        return { problem: `${place} is not an entry of its list` }
      }
      // Left out, as JSON leaves it out, so in a map such as metricPolicies the
      // entry is gone from the copy as it is from the JSON, unless the rules
      // keep a field of the root, for the caller's own checks
      if (!list && field.value === undefined) {
        if (rules.keepUndefinedFields === true && depth === 0) {
          define(fields, name, undefined)
          if (rules.order !== undefined) define(rules.order, String(rules.order.length), name)
        }
        continue
      }
      const inner = plainCopy(field.value, place, holding, depth + 1, rules)
      if (isProblem(inner)) return inner
      if (list) define(entries, name, inner.copy)
      else {
        define(fields, name, inner.copy)
        if (depth === 0 && rules.order !== undefined) define(rules.order, String(rules.order.length), name)
      }
    }
    // A gap in a list is written as null
    if (list && Object.keys(entries).length < length) return { problem: `${path} has a gap` }
    return { copy: list ? entries : fields }
  } finally {
    holding.delete(value)
  }
}
