// Reads of a field by name that a field added to Object.prototype cannot reach. Object.prototype
// here is always this realm's, the one nostr-veil runs in.
//
// Where Object.prototype holds nothing by the name read but its own built-ins, as the platform
// made them, each read here is exactly `value[name]` or `name in value`: the same getters, and
// the same proxy traps, in the same order. Where a field has been added there under that name,
// as an ordinary assignment to Object.prototype adds one, the read takes that field off
// Object.prototype, reads exactly as above, and puts the field back as it was before the read,
// undoing anything the read did to it. The read, its getters and its proxy traps are then those
// of a process without the field; a getter or a trap of the caller's that runs during the read
// sees Object.prototype without it. Where the read itself leaves Object.prototype unable to take
// the field back, the field stays as the read left it.
//
// A field that cannot be taken off and put back (one that is not configurable, or any field
// while Object.prototype cannot be extended) is read past instead: the read finds the field in
// the first object of the value's own chain that holds it, stopping before Object.prototype.
// There a proxy is asked for its own fields and its prototype, not through `get` or `has`: one
// that answers through `get` alone keeps its answer unless that answer is the value
// Object.prototype holds, or the field held there is a getter; one that answers through `has`
// alone reads as not holding the field.

const OBJECT_PROTOTYPE = Object.prototype
const hasOwn = Object.hasOwn
const getPrototypeOf = Object.getPrototypeOf
const getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor
const defineProperty = Object.defineProperty
const isExtensible = Object.isExtensible
const assign = Object.assign
const create = Object.create
const deleteProperty = Reflect.deleteProperty
const reflectGet = Reflect.get
const sameValue = Object.is

// Object.prototype's own fields, as the platform makes them: a function each, and the __proto__
// accessor. One of these is a field added there only once it no longer holds a function.
const BUILT_IN = new Set([
  'constructor', 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toLocaleString', 'toString', 'valueOf',
  '__defineGetter__', '__defineSetter__', '__lookupGetter__', '__lookupSetter__', '__proto__',
])

/** The descriptor of a field added to this realm's Object.prototype under `name`, if there is one */
function added(name: string): PropertyDescriptor | undefined {
  const held = getOwnPropertyDescriptor(OBJECT_PROTOTYPE, name)
  if (held === undefined || !BUILT_IN.has(name)) return held
  // Each field of a descriptor is its own: getOwnPropertyDescriptor gives every one
  const platform = hasOwn(held, 'value') ? typeof held.value === 'function' : typeof held.get === 'function'
  return platform ? undefined : held
}

/**
 * What `read` gives while Object.prototype does not hold `name`, which is then put back as it
 * was. Where it cannot be taken off and put back, what `otherwise` gives.
 */
function withoutHeld<T>(name: string, held: PropertyDescriptor, read: () => T, otherwise: () => T): T {
  if (held.configurable !== true || !isExtensible(OBJECT_PROTOTYPE)) return otherwise()
  // Put back from a descriptor of no prototype, so that no field Object.prototype holds is read
  // as part of it
  const restore = assign(create(null), held) as PropertyDescriptor
  deleteProperty(OBJECT_PROTOTYPE, name)
  try {
    return read()
  } finally {
    try {
      defineProperty(OBJECT_PROTOTYPE, name, restore)
    } catch {
      // Object.prototype was made fixed during the read: the field stays off
    }
  }
}

/** The first object in the chain of `value` that holds `name` as its own, before this realm's Object.prototype */
function holder(value: object, name: string): object | undefined {
  // Only a proxy can report a chain that comes back on itself
  const seen = new Set<object>()
  for (let at: object | null = value; at !== null && at !== OBJECT_PROTOTYPE; at = getPrototypeOf(at) as object | null) {
    if (seen.has(at)) return undefined
    seen.add(at)
    if (hasOwn(at, name)) return at
  }
  return undefined
}

/** `value[name]`, read past Object.prototype's field, as a field that cannot be taken off is read */
function readPast(value: unknown, name: string, held: PropertyDescriptor): unknown {
  const target = Object(value) as object
  const found = holder(target, name)
  if (found !== undefined) return reflectGet(found, name, value)
  if (!hasOwn(held, 'value')) return undefined
  const read: unknown = reflectGet(target, name, value)
  return sameValue(read, held.value) ? undefined : read
}

/**
 * `value[name]`, read as a process whose Object.prototype holds no field added under `name`
 * reads it. See the top of this file for how, and for the fields that cannot be taken off.
 */
export function field<T extends object, K extends keyof T & string>(value: T, name: K): T[K]
export function field(value: unknown, name: string): unknown
export function field(value: unknown, name: string): unknown {
  if (!hasOwn(OBJECT_PROTOTYPE, name) || value === null || value === undefined) return (value as Record<string, unknown>)[name]
  const held = added(name)
  if (held === undefined) return (value as Record<string, unknown>)[name]
  return withoutHeld(name, held, () => (value as Record<string, unknown>)[name], () => readPast(value, name, held))
}

/** `value?.[name]`, read as {@link field} reads it */
export function optionalField<T extends object, K extends keyof T & string>(value: T | null | undefined, name: K): T[K] | undefined
export function optionalField(value: unknown, name: string): unknown
export function optionalField(value: unknown, name: string): unknown {
  return value === null || value === undefined ? undefined : field(value, name)
}

/** `name in value`, read as {@link field} reads a field */
export function hasField(value: object, name: string): boolean {
  if (!hasOwn(OBJECT_PROTOTYPE, name)) return name in value
  const held = added(name)
  if (held === undefined) return name in value
  return withoutHeld(name, held, () => name in value, () => holder(value, name) !== undefined)
}
