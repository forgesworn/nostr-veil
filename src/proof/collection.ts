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
