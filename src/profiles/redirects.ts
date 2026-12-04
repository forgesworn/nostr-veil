/**
 * Redirects on the library's own fetch: the requests the evidence helpers make
 * with the global fetch where the caller gives none. On a platform whose URL
 * parser may write a host it cannot read back, the platform is not left to
 * follow a redirect: the library follows each one itself, as the Fetch
 * standard and the platform's fetch follow one. A fetch that follows none
 * asks the platform not to, and reads a redirect it is handed as the answer.
 */
import { optionalField } from '../field.js'
import { readBackError } from './url.js'

/** The statuses the Fetch standard follows */
const REDIRECT_STATUSES: ReadonlySet<unknown> = new Set([301, 302, 303, 307, 308])
/** The most redirects the Fetch standard follows in one fetch */
const REDIRECT_LIMIT = 20
/** The headers that describe a request's body, which go with it */
const BODY_HEADERS: ReadonlySet<string> = new Set(['content-encoding', 'content-language', 'content-location', 'content-type'])
/** The headers that carry credentials, which are not sent on to another origin */
const CREDENTIAL_HEADERS: ReadonlySet<string> = new Set(['authorization', 'proxy-authorization', 'cookie'])
/** The methods the Fetch standard writes in upper case, in whatever case they are given */
const NORMALISED_METHODS: ReadonlySet<string> = new Set(['DELETE', 'GET', 'HEAD', 'OPTIONS', 'POST', 'PUT'])

/** The platform's fetch, as the library calls it */
export type PlatformFetch = (input: unknown, init: Record<string, unknown>) => Promise<unknown>

/** A fetch that failed, as the platform's fetch reports one, with what failed it */
function failed(cause: unknown): TypeError {
  return new TypeError('fetch failed', { cause })
}

/** The method as the Fetch standard compares it: one of its six in upper case, any other as given */
function normalisedMethod(method: unknown): string {
  const given = method === undefined ? 'GET' : String(method)
  const upper = given.replace(/[a-z]/g, letter => letter.toUpperCase())
  return NORMALISED_METHODS.has(upper) ? upper : given
}

/** The headers given, without those named, compared in lower case */
function without(headers: unknown, names: ReadonlySet<string>): Record<string, string> | undefined {
  if (headers === undefined) return undefined
  return Object.fromEntries(Object.entries(headers as Record<string, string>).filter(([name]) => !names.has(name.toLowerCase())))
}

/**
 * The request sent on after a redirect of the status given, as the Fetch
 * standard sends it: a POST after a 301 or a 302, and anything but a GET or a
 * HEAD after a 303, goes on as a GET with no body and none of the headers that
 * describe one, and a request to another origin goes on without the headers
 * that carry credentials. A 307 or a 308 keeps the method and the body.
 */
function sentOn(request: Record<string, unknown>, status: number, toAnotherOrigin: boolean): Record<string, unknown> {
  const method = normalisedMethod(optionalField(request, 'method'))
  let next = { ...request }
  if (((status === 301 || status === 302) && method === 'POST') || (status === 303 && method !== 'GET' && method !== 'HEAD')) {
    next = Object.fromEntries(Object.entries(next).filter(([name]) => name !== 'body'))
    next.method = 'GET'
    next.headers = without(optionalField(request, 'headers'), BODY_HEADERS)
  }
  if (toAnotherOrigin) next.headers = without(optionalField(next, 'headers'), CREDENTIAL_HEADERS)
  return next
}

/** A redirect's Location as the response gives it, or none where it gives none */
function locationOf(response: unknown): string | undefined {
  try {
    const headers = optionalField(response, 'headers')
    const get = optionalField(headers, 'get')
    const value: unknown = typeof get === 'function' ? Reflect.apply(get, headers, ['location']) : undefined
    return typeof value === 'string' ? value : undefined
  } catch {
    // Headers that cannot be read give no Location, and the redirect is the answer
    return undefined
  }
}

/** Whether the Location is a valid header value: no space or tab at either end, and no NUL, CR or LF */
function validHeaderValue(value: string): boolean {
  const first = value[0]
  const last = value[value.length - 1]
  return first !== ' ' && first !== '\t' && last !== ' ' && last !== '\t'
    && !value.includes('\n') && !value.includes('\r') && !value.includes('\0')
}

/** The error the platform's fetch fails with on a Location that is not a valid header value, made as it makes it */
function notAUrl(location: string): unknown {
  try {
    (location as unknown as Record<string, unknown>).hash = ''
  } catch (error) {
    return error
  }
  return new TypeError(`Cannot create property 'hash' on string '${location}'`)
}

/**
 * A Location as the platform's fetch resolves one: one holding bytes outside
 * printable ASCII is read as UTF-8, a byte order mark at its start kept.
 */
function decoded(location: string): string {
  for (let index = 0; index < location.length; index += 1) {
    const code = location.charCodeAt(index)
    if (code < 0x20 || code > 0x7e) {
      return new TextDecoder('utf-8', { ignoreBOM: true }).decode(Uint8Array.from(location, char => char.charCodeAt(0) & 0xff))
    }
  }
  return location
}

/**
 * The getters that give the URL of a URL object and of a Request, read when
 * first needed, so the module loads where neither class is defined
 */
function urlGetters(): Array<((this: unknown) => unknown) | undefined> {
  return [
    typeof URL === 'function' ? Object.getOwnPropertyDescriptor(URL.prototype, 'href')?.get : undefined,
    typeof Request === 'function' ? Object.getOwnPropertyDescriptor(Request.prototype, 'url')?.get : undefined,
  ]
}

/**
 * The URL a fetch was asked for, as text: a string as it is, the href of a
 * URL, the url of a Request, and anything else read as a string.
 */
function textOf(input: unknown): string {
  if (typeof input === 'string') return input
  for (const getter of urlGetters()) {
    if (getter === undefined) continue
    try {
      return Reflect.apply(getter, input, []) as string
    } catch {
      // Not of that kind
    }
  }
  return `${input as string}`
}

/** The URL a response says it came from, or none where it gives no URL */
function urlOf(response: unknown): string | undefined {
  try {
    const url = optionalField(response, 'url')
    return typeof url === 'string' && url !== '' ? url : undefined
  } catch {
    return undefined
  }
}

/** Whether the signal the request was handed has been aborted, as it is once the helper has settled */
function aborted(request: Record<string, unknown>): boolean {
  return optionalField(optionalField(request, 'signal'), 'aborted') === true
}

/** The origin of a URL the platform fetched, or none where it does not parse */
function originOf(url: string): string | undefined {
  try {
    return new URL(url).origin
  } catch {
    return undefined
  }
}

/** Lets go of the body of a redirect that is followed, which is not read */
function discard(response: unknown): void {
  try {
    const body = optionalField(response, 'body')
    const cancel = optionalField(body, 'cancel')
    if (typeof cancel === 'function') Promise.resolve(Reflect.apply(cancel, body, [])).catch(() => undefined)
  } catch {
    // A body that cannot be let go of here is let go of once the helper settles
  }
}

/**
 * Fetches the URL with the platform's fetch, which is not left to follow a
 * redirect. Where `follow` is true, each redirect is followed here as the
 * Fetch standard and the platform's fetch follow one: twenty at most, its
 * Location resolved against the URL that gave it, and sent on with the method
 * and body the standard keeps, the body of each redirect followed let go of.
 * A Location that is not a valid header value or does not parse, or that
 * names a scheme other than http or https, a user name or password, or a host
 * the URL parser does not give back as written, fails the fetch, as a
 * twenty-first redirect does, with the platform's own `fetch failed`. A
 * redirect with no Location, or one `follow` is false for, is the answer, as
 * is a redirect the platform keeps from its caller, as a browser's fetch does:
 * that one is not asked for again. Nothing more is sent once the request's
 * signal is aborted, as it is when the helper settles.
 */
export async function fetchFollowingRedirects(platform: PlatformFetch, input: unknown, init: object | undefined, follow: boolean): Promise<unknown> {
  // The first request is made with the input as given, and each one after it with the URL a redirect names
  let target: unknown = input
  let url: string | undefined
  let request: Record<string, unknown> = { ...init }
  let followed = 0
  for (;;) {
    const response = await platform(target, { ...request, redirect: 'manual' })
    // A redirect the platform keeps from its caller cannot be followed here,
    // and is not handed back to the platform to follow
    if (optionalField(response, 'type') === 'opaqueredirect') return response
    const status = optionalField(response, 'status')
    if (!follow || !REDIRECT_STATUSES.has(status)) return response
    const location = locationOf(response)
    if (location === undefined) return response
    // The checks the platform makes, in its order and with its words, so the
    // fetch fails as it did where the platform followed the redirect
    if (!validHeaderValue(location)) throw failed(notAUrl(location))
    // The Location is resolved against the URL the response came from, as the
    // platform's fetch resolves it, or the URL asked for where the response
    // gives none
    const from = urlOf(response) ?? (url ??= textOf(input))
    let next: URL
    try {
      next = new URL(decoded(location), from)
    } catch (error) {
      throw failed(error)
    }
    if (next.protocol !== 'http:' && next.protocol !== 'https:') throw failed(new Error('URL scheme must be a HTTP(S) scheme'))
    if (followed === REDIRECT_LIMIT) throw failed(new Error('redirect count exceeded'))
    followed += 1
    if (next.username !== '' || next.password !== '') throw failed(new Error('cross origin not allowed for request mode "cors"'))
    const unread = readBackError(next)
    if (unread !== undefined) throw failed(unread)
    request = sentOn(request, status as number, originOf(from) !== next.origin)
    discard(response)
    if (aborted(request)) throw optionalField(optionalField(request, 'signal'), 'reason') ?? new Error('aborted')
    url = next.href
    target = url
  }
}
