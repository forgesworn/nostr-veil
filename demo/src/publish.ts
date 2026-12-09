import { SimplePool, type Event as NostrEvent } from 'nostr-tools'

export const DEMO_RELAY = 'wss://relay.primal.net'

export type RelayPublication = 'accepted' | 'refused' | 'unconfirmed' | 'not-sent'

/** One explicit publication to the public relay. */
export function publishToRelay(event: NostrEvent): Promise<RelayPublication> {
  return new Promise(resolve => {
    let socket: WebSocket
    try {
      socket = new WebSocket(DEMO_RELAY)
    } catch {
      resolve('not-sent')
      return
    }

    let sent = false
    let settled = false
    const finish = (result: RelayPublication) => {
      if (settled) return
      settled = true
      window.clearTimeout(timeout)
      resolve(result)
      if (socket.readyState < WebSocket.CLOSING) socket.close()
    }
    const interrupted = () => finish(sent ? 'unconfirmed' : 'not-sent')
    const timeout = window.setTimeout(interrupted, 5000)

    socket.addEventListener('open', () => {
      if (settled || socket.readyState !== WebSocket.OPEN) return
      try {
        socket.send(JSON.stringify(['EVENT', event]))
        sent = true
      } catch {
        finish('not-sent')
      }
    }, { once: true })
    socket.addEventListener('message', ({ data }) => {
      if (!sent || settled || typeof data !== 'string') return
      let reply: unknown
      try {
        reply = JSON.parse(data)
      } catch {
        return
      }
      if (!Array.isArray(reply) || reply[0] !== 'OK' || reply[1] !== event.id ||
          typeof reply[2] !== 'boolean' || typeof reply[3] !== 'string') return
      finish(reply[2] ? 'accepted' : 'refused')
    })
    socket.addEventListener('error', interrupted)
    socket.addEventListener('close', interrupted)
  })
}

/** Read back only the supplied event IDs. */
export async function fetchPublishedEvents(ids: string[]): Promise<NostrEvent[]> {
  if (ids.length === 0) return []
  const pool = new SimplePool()
  try {
    await pool.ensureRelay(DEMO_RELAY, { connectionTimeout: 5000 })
    return await pool.querySync([DEMO_RELAY], { ids }, { maxWait: 5000 })
  } finally {
    pool.close([DEMO_RELAY])
  }
}
