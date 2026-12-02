/*
 * Whether a value is a Map, Set, WeakMap or WeakSet. Each holds its entries
 * where no reading of named fields sees them, so a map of bounds given as one
 * reads as holding none. Each is found by a built-in method that reads its
 * internal slot, so none of the value's own code runs, in any realm. A proxy
 * over one has no such slot and is not found.
 *
 * Internal: not re-exported from `nostr-veil/proof`.
 */

/** Built-in methods that throw unless called on their own kind of collection, taken once */
const SLOT_METHODS: readonly unknown[] = [
  Object.getOwnPropertyDescriptor(Map.prototype, 'size')?.get,
  Object.getOwnPropertyDescriptor(Set.prototype, 'size')?.get,
  WeakMap.prototype.has,
  WeakSet.prototype.has,
]
const SLOT_READERS = SLOT_METHODS.filter((read): read is Function => typeof read === 'function')

export function isCollection(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  for (const read of SLOT_READERS) {
    try {
      Reflect.apply(read, value, [{}])
      return true
    } catch {
      // Not this kind
    }
  }
  return false
}

/** The built-in methods that read a Map's or a Set's internal slot, and throw on any other value, taken once */
const MAP_SIZE: unknown = Object.getOwnPropertyDescriptor(Map.prototype, 'size')?.get
const SET_SIZE: unknown = Object.getOwnPropertyDescriptor(Set.prototype, 'size')?.get
const MAP_FOR_EACH: unknown = Map.prototype.forEach

/**
 * How many entries a Set holds, read from its internal slot, so none of its
 * own code runs, in any realm; undefined for any other value, a proxy over a
 * Set among them.
 */
export function setSize(value: unknown): number | undefined {
  if (typeof value !== 'object' || value === null || typeof SET_SIZE !== 'function') return undefined
  try {
    return Reflect.apply(SET_SIZE, value, []) as number
  } catch {
    return undefined
  }
}

/**
 * The entries a Map holds, as name and value, read from its internal slot
 * with the built-in forEach, so none of its own code runs, in any realm;
 * undefined for any other value, a proxy over a Map among them.
 */
export function mapEntries(value: unknown): Array<[unknown, unknown]> | undefined {
  if (typeof value !== 'object' || value === null || typeof MAP_SIZE !== 'function' || typeof MAP_FOR_EACH !== 'function') return undefined
  try {
    Reflect.apply(MAP_SIZE, value, [])
  } catch {
    return undefined
  }
  const entries: Array<[unknown, unknown]> = []
  Reflect.apply(MAP_FOR_EACH, value, [(entry: unknown, name: unknown) => { entries.push([name, entry]) }])
  return entries
}
