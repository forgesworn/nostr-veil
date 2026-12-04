/**
 * Whether the platform's URL parser may write a host in a form it cannot read
 * back. Where the parser may do so, the library follows the evidence helpers'
 * redirects itself and checks a relay URL's host before the platform's own
 * socket is made. Elsewhere both are left to the platform, as
 * before. The probe URLs below are asked on every platform, whatever its
 * process says or leaves out.
 */
import { field, optionalField } from '../field.js'
import { readBackError } from './url.js'

/**
 * URLs whose host such a parser writes in a form it cannot read back. One is
 * written in ASCII alone, with percent escapes, and one in full-width
 * letters, which the parser maps to the same label, so a URL class that
 * refuses the plainer forms does not hide the parser behind it.
 */
export const READ_BACK_PROBES: readonly string[] = [
  'https://üxn--.example/',
  'https://간xn--/',
  'https://Қxn---XN--Ƌ/',
  'https://zPⅆￎ.วxn--/',
  'https://kva.※xn--ⒻʒX.com/',
  'https://%C3%BCxn--.example/',
  'https://üｘｎ－－.example/',
]

/** Whether the URL parser reads the host of the URL back as it writes it: a URL it refuses is not written, so it reads back */
export function probeReadsBack(input: string): boolean {
  let url: URL
  try {
    url = new URL(input)
  } catch {
    return true
  }
  return readBackError(url) === undefined
}

/**
 * The decision for a platform with the version list given, and the read-back
 * check given. The URL parser may write such a host where the list gives its
 * version and that version's major is 3, or is not written as
 * major.minor.patch, and wherever the parser writes the host of any probe URL
 * in a form it cannot read back. A list that gives no parser version, or no
 * Node version, leaves the decision to the probe URLs. A version list or a
 * probe that cannot be read is taken as one that may.
 */
export function mayWriteUnreadableHosts(versions: unknown, readsBack: (input: string) => boolean): boolean {
  try {
    const parser = optionalField(versions, 'ada')
    if (parser !== undefined) {
      const major = typeof parser === 'string' ? /^(\d+)\.\d+\.\d+/.exec(parser)?.[1] : undefined
      if (major === undefined || major === '3') return true
    }
    return READ_BACK_PROBES.some(input => !readsBack(input))
  } catch {
    return true
  }
}

let decided: boolean | undefined

/** The decision for this platform, made once. A platform whose version list cannot be read is taken as one that may */
export function hostsMayNotReadBack(): boolean {
  if (decided === undefined) {
    try {
      decided = mayWriteUnreadableHosts(optionalField(field(globalThis, 'process'), 'versions'), probeReadsBack)
    } catch {
      decided = true
    }
  }
  return decided
}
