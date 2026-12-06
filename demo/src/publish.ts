import { SimplePool, type Event as NostrEvent, type Filter } from 'nostr-tools'

export const DEMO_RELAY = 'wss://relay.trotters.cc'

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

/** One-shot query against the demo relay. */
export async function queryRelay(filter: Filter): Promise<NostrEvent[]> {
  const pool = new SimplePool()
  try {
    await pool.ensureRelay(DEMO_RELAY, { connectionTimeout: 5000 })
    return await pool.querySync([DEMO_RELAY], filter, { maxWait: 5000 })
  } finally {
    pool.close([DEMO_RELAY])
  }
}
