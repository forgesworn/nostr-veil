/**
 * Reading a parsed URL. The subject helpers and the evidence fetches write a
 * URL from the parts a parsed URL gives, and never set a part of one.
 */

/** Whether the URL parser reads the host back as itself, in a URL of the scheme given */
export function hostReadsBack(protocol: string, host: string): boolean {
  try {
    return new URL(`${protocol}//${host}/`).hostname === host
  } catch {
    return false
  }
}

/**
 * What the URL parser makes of the URL as it is written: none where it reads
 * it back with the same host, or the error it gives, a `TypeError` where it
 * reads the URL back with another host.
 */
export function readBackError(url: URL): unknown {
  try {
    return new URL(url.href).hostname === url.hostname ? undefined : new TypeError('Invalid URL')
  } catch (error) {
    return error
  }
}

/**
 * The host a parsed URL would hold with its hostname set to the value, a
 * hostname with no port, user name or path: the value as the URL parser
 * writes it in a URL of the same scheme, or the host it holds already where
 * the parser does not take the value as a host.
 */
export function hostnameSetTo(url: URL, value: string): string {
  try {
    return new URL(`${url.protocol}//${value}/`).hostname
  } catch {
    return url.hostname
  }
}

/** A parsed URL's port as the URL writes it: `:` and the port, or nothing where it has none */
export function writtenPort(url: URL): string {
  return url.port === '' ? '' : `:${url.port}`
}

/** A parsed URL's user name and password as the URL writes them, `@` included, or nothing where it has neither */
export function writtenCredentials(url: URL): string {
  if (url.username === '' && url.password === '') return ''
  return `${url.username}${url.password === '' ? '' : `:${url.password}`}@`
}

/** The parsed URL as it writes itself, split before its query and before its fragment */
function hrefParts(url: URL): { beforeQuery: string, query: string, fragment: string } {
  const href = url.href
  const fragmentAt = href.indexOf('#')
  const fragment = fragmentAt === -1 ? '' : href.slice(fragmentAt)
  const beforeFragment = fragmentAt === -1 ? href : href.slice(0, fragmentAt)
  const queryAt = beforeFragment.indexOf('?')
  return {
    beforeQuery: queryAt === -1 ? beforeFragment : beforeFragment.slice(0, queryAt),
    query: queryAt === -1 ? '' : beforeFragment.slice(queryAt),
    fragment,
  }
}

/** A parsed URL's query as the URL writes it: `?` and the query, `?` alone for an empty one, or nothing for none */
export function writtenQuery(url: URL): string {
  return hrefParts(url).query
}

/**
 * The URL with the query parameter given the value, as setting it through the
 * URL's search parameters writes it: the first parameter of that name takes
 * the value and any others are left out, or the parameter is added last.
 */
export function withQueryParameter(url: URL, name: string, value: string): string {
  const { beforeQuery, fragment } = hrefParts(url)
  const entries = [...new URLSearchParams(url.search)]
  const first = entries.findIndex(([key]) => key === name)
  const parameters = first === -1
    ? [...entries, [name, value]]
    : entries.flatMap(([key, entryValue], index) => {
      if (key !== name) return [[key, entryValue]]
      return index === first ? [[name, value]] : []
    })
  return `${beforeQuery}?${new URLSearchParams(parameters).toString()}${fragment}`
}
