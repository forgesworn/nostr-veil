/**
 * A list the operator keeps of what must not pass: revoked applicants, used
 * challenges, revoked circles. Each entry is a 64-character hex value. A key
 * is the same key in any case and with spaces around it, so an entry is read
 * trimmed and in lower case. An entry that is still not such a value, or a
 * list that is not a list, cannot be trusted to hold what it should, so the
 * caller reports it and fails what the list guards. Nothing here throws.
 *
 * Internal: not exported from the package.
 */

const HEX64_RE = /^[0-9a-f]{64}$/
// Longer than any key with spaces around it a person would write; anything
// longer is not read at all, so a vast entry costs nothing
const MAX_ENTRY_LENGTH = 256

export interface HexList {
  /** The readable entries, trimmed and in lower case */
  values: Set<string>
  /** What is wrong with the list, or undefined when every entry was read */
  problem: string | undefined
}

/**
 * Reads a list given as an option. `label` names the option in the problem,
 * `items` says what the list holds and `item` what one entry is.
 */
export function readHexList(given: unknown, label: string, items: string, item: string): HexList {
  const values = new Set<string>()
  if (given === undefined) return { values, problem: undefined }
  const notAList = `${label} must be a list of ${items}`
  // A string is iterable, but a key on its own is not a list of them
  if (given === null || typeof given !== 'object') return { values, problem: notAList }
  let first = -1
  let unreadable = 0
  try {
    // Read inside the guard: a proxy or a getter can throw on the read itself
    if (typeof (given as Iterable<unknown>)[Symbol.iterator] !== 'function') return { values, problem: notAList }
    let index = 0
    for (const entry of given as Iterable<unknown>) {
      const value = hexListKey(entry)
      if (value !== undefined && HEX64_RE.test(value)) {
        values.add(value)
      } else {
        if (first === -1) first = index
        unreadable++
      }
      index++
    }
  } catch {
    // What was read before the list failed still counts, so an applicant on
    // it is still revoked; the list as a whole is still reported
    return { values, problem: notAList }
  }
  if (unreadable === 0) return { values, problem: undefined }
  const more = unreadable > 1 ? ` (and ${unreadable - 1} more)` : ''
  return { values, problem: `${label}[${first}] is not a 64-character hex ${item}${more}` }
}

/**
 * A value to look up in a list read by {@link readHexList}: trimmed and in
 * lower case where it is a string short enough to be a key, otherwise
 * undefined, which no list holds.
 */
export function hexListKey(value: unknown): string | undefined {
  return typeof value === 'string' && value.length <= MAX_ENTRY_LENGTH ? value.trim().toLowerCase() : undefined
}
