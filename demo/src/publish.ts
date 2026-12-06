import { SimplePool, type Event as NostrEvent } from 'nostr-tools'

export const DEMO_RELAY = 'wss://relay.primal.net'

/** One explicit publication to the public relay. */
export async function publishToRelay(event: NostrEvent): Promise<void> {
  const pool = new SimplePool()
  try {
    const [accepted] = pool.publish([DEMO_RELAY], event, { maxWait: 5000 })
    await accepted
  } finally {
    pool.close([DEMO_RELAY])
  }
}

/** Read back only the IDs of events the visitor has published. */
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
