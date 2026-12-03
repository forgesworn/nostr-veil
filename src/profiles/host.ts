/**
 * The rule the subject helpers read every host by. A host is a host name in
 * lower case, with a name in another script in the xn-- form the URL parser
 * writes for it, or an IP address as the URL parser writes it. An ASCII name
 * is read by the rules here, so every runtime reads it the same way: the URL
 * parser is asked only to write a name in another script, or an IP address.
 */

// A label of a host name: 1 to 63 letters, digits, hyphens and underscores
const HOST_LABEL_RE = /^[a-z0-9_-]{1,63}$/
// An IPv4 address as the URL parser writes one
const IPV4_RE = /^\d+\.\d+\.\d+\.\d+$/
// An IPv6 address in brackets, as a bare host gives one
const BRACKETED_IPV6_RE = /^\[[0-9a-f:.]+\]$/i
// What a bare host cannot hold: another part of a URL, an escape or a control
const NOT_A_BARE_HOST_RE = /[\x00-\x1f\x7f%/\\?#@:[\]]/
const ASCII_RE = /^[\x00-\x7f]*$/
// A host the URL parser is asked to write (one in another script, in brackets,
// or ending in a number) is refused unread when given longer than this, even
// where the parser would write it within 253 characters, as it writes a name
// padded with characters it drops, such as soft hyphens
const MAX_GIVEN_HOST = 1024

// A capital sharp S, which some URL parsers write as ss and others as a sharp s
const CAPITAL_SHARP_S = '\u1e9e'
let sharpSAsSs: boolean | undefined

/**
 * Whether this runtime's URL parser writes a capital sharp S as ss: then a
 * host that holds one would name another host than it names elsewhere, so it
 * is refused.
 */
function parserWritesSharpSAsSs(): boolean {
  sharpSAsSs ??= parsedHostname(`${CAPITAL_SHARP_S}.example`) === 'ss.example'
  return sharpSAsSs
}

/**
 * Whether the host of a URL as given holds a capital sharp S that this
 * runtime's parser writes as ss, read as the parser reads it: past the scheme
 * and its slashes, up to the path, after any user name, with an escape of the
 * letter read as the letter
 */
export function urlHostHoldsSharpSAsSs(given: string): boolean {
  if (!parserWritesSharpSAsSs()) return false
  const afterScheme = given.replace(/[\t\n\r]/g, '').replace(/^[^:]*:[\\/]*/, '')
  const end = afterScheme.search(/[/?#\\]/)
  const authority = end === -1 ? afterScheme : afterScheme.slice(0, end)
  return /\u1e9e|%e1%ba%9e/i.test(authority.slice(authority.lastIndexOf('@') + 1))
}

function notAHostName(label: string): Error {
  return new Error(`${label} must be a hostname of labels of up to 63 letters, digits, hyphens or underscores, and 253 characters in all`)
}

/** The host of an https URL with this host, as the URL parser writes it, or undefined where there is none */
function parsedHostname(host: string): string | undefined {
  try {
    const parsed = new URL(`https://${host}`)
    if (parsed.host !== parsed.hostname || parsed.pathname !== '/' || parsed.search !== ''
      || parsed.hash !== '' || parsed.username !== '' || parsed.password !== '') {
      return undefined
    }
    return parsed.hostname
  } catch {
    return undefined
  }
}

/** Whether the URL parser reads an ASCII host as an IPv4 address: its last label is a decimal or 0x number */
function endsInANumber(host: string): boolean {
  const labels = host.split('.')
  if (labels.length > 1 && labels[labels.length - 1] === '') labels.pop()
  const last = labels[labels.length - 1]
  return /^[0-9]+$/.test(last) || /^0x[0-9a-f]*$/i.test(last)
}

// RFC 3492 (Punycode)
const PUNYCODE_BASE = 36
const PUNYCODE_TMIN = 1
const PUNYCODE_TMAX = 26

function punycodeBias(delta: number, points: number, first: boolean): number {
  let scaled = first ? Math.floor(delta / 700) : Math.floor(delta / 2)
  scaled += Math.floor(scaled / points)
  let k = 0
  while (scaled > Math.floor(((PUNYCODE_BASE - PUNYCODE_TMIN) * PUNYCODE_TMAX) / 2)) {
    scaled = Math.floor(scaled / (PUNYCODE_BASE - PUNYCODE_TMIN))
    k += PUNYCODE_BASE
  }
  return k + Math.floor(((PUNYCODE_BASE - PUNYCODE_TMIN + 1) * scaled) / (scaled + 38))
}

/**
 * The name the Punycode of an xn-- label stands for (RFC 3492), or undefined
 * where it does not decode. Digits are read in lower case only, as a label is
 * by the time it is decoded.
 */
export function decodePunycode(input: string): string | undefined {
  const output: number[] = []
  const delimiter = input.lastIndexOf('-')
  for (let index = 0; index < delimiter; index += 1) output.push(input.charCodeAt(index))
  let n = 128
  let i = 0
  let bias = 72
  let position = delimiter > 0 ? delimiter + 1 : 0
  while (position < input.length) {
    const previous = i
    let weight = 1
    for (let k = PUNYCODE_BASE; ; k += PUNYCODE_BASE) {
      if (position >= input.length) return undefined
      const code = input.charCodeAt(position)
      position += 1
      const digit = code >= 0x30 && code <= 0x39 ? code - 22 : code >= 0x61 && code <= 0x7a ? code - 0x61 : PUNYCODE_BASE
      if (digit >= PUNYCODE_BASE) return undefined
      i += digit * weight
      const t = k <= bias ? PUNYCODE_TMIN : k >= bias + PUNYCODE_TMAX ? PUNYCODE_TMAX : k - bias
      if (digit < t) break
      weight *= PUNYCODE_BASE - t
      if (i > 0x7fffffff || weight > 0x7fffffff) return undefined
    }
    const points = output.length + 1
    bias = punycodeBias(i - previous, points, previous === 0)
    n += Math.floor(i / points)
    i %= points
    if (n > 0x10ffff) return undefined
    output.splice(i, 0, n)
    i += 1
  }
  return String.fromCodePoint(...output)
}

/**
 * A host by the rule: an IP address as the URL parser writes it, or a host
 * name in lower case without one trailing dot, of labels of 1 to 63 letters,
 * digits, hyphens and underscores, and 253 characters in all. A name with an
 * xn-- label must be the one the parser writes for the name it stands for.
 */
export function canonicalHost(host: string, label: string): string {
  if (host === '' || host.includes('..') || /\s/.test(host)) {
    throw new Error(`${label} must be a non-empty hostname`)
  }
  let name: string | undefined
  if (ASCII_RE.test(host) && !host.startsWith('[') && !endsInANumber(host)) {
    name = host.toLowerCase()
  } else {
    if (host.length > MAX_GIVEN_HOST) throw notAHostName(label)
    if (host.includes(CAPITAL_SHARP_S) && parserWritesSharpSAsSs()) throw new Error(`${label} must be a hostname`)
    // An IPv6 address in brackets may be followed by one trailing dot, as any host may
    name = parsedHostname(host.startsWith('[') ? host.replace(/\]\.$/, ']') : host)
    if (name === undefined) throw new Error(`${label} must be a hostname`)
  }
  name = name.replace(/\.$/, '')
  if (name === '') throw new Error(`${label} must be a non-empty hostname`)
  if (name.startsWith('[') || IPV4_RE.test(name)) return name
  const labels = name.split('.')
  if (name.length > 253 || !labels.every(part => HOST_LABEL_RE.test(part))) throw notAHostName(label)
  if (labels.some(part => part.startsWith('xn--'))) {
    const decoded = labels.map(part => (part.startsWith('xn--') ? decodePunycode(part.slice('xn--'.length)) : part))
    const standsForAName = decoded.every((part, index) => part !== undefined && (!labels[index].startsWith('xn--') || !ASCII_RE.test(part)))
    if (!standsForAName || parsedHostname(decoded.join('.')) !== name) {
      throw new Error(`${label} must give a name in another script in the xn-- form the URL parser writes`)
    }
  }
  return name
}

/** A bare host by the rule: a host, with no other part of a URL, an escape or a control */
export function canonicalBareHost(value: string, label: string, message: string): string {
  const host = value.trim()
  if (host !== '' && !host.includes('..') && !/\s/.test(host) && !BRACKETED_IPV6_RE.test(host.replace(/\.$/, ''))
    && NOT_A_BARE_HOST_RE.test(host)) {
    throw new Error(message)
  }
  return canonicalHost(host, label)
}
