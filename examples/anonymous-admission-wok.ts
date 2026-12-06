import { createConnection } from 'node:net'
import { resolve } from 'node:path'

const LEASE_SECONDS = 15
const RENEW_MS = 3000
const CONTROL_TIMEOUT_MS = 5000
const MAX_RECEIPT_BYTES = 1024
const MAX_ROOM_PERIOD = 30 * 86_400
const KEY = /^[0-9a-f]{64}$/u

export interface WokRoomOptions {
  /** Private control socket of a dedicated wok-roomd instance. */
  controlSocket: string
  roomId: string
  inviterPubkey: string
}

interface WokSession {
  sessionPubkey: string
  expiresAt: number
  write: boolean
}

interface WokSnapshot {
  rooms: { room: string; inviter: string; ends: number }[]
  grants: { room: string; device: string; expires: number; read: boolean; write: boolean }[]
}

const emptySnapshot: WokSnapshot = { rooms: [], grants: [] }

function isKey(value: unknown): value is string {
  return typeof value === 'string' && value.length === 64 && KEY.test(value)
}

async function sendSnapshot(path: string, snapshot: WokSnapshot): Promise<void> {
  const socket = createConnection({ path, signal: AbortSignal.timeout(CONTROL_TIMEOUT_MS) })
  try {
    socket.end(JSON.stringify({ v: 1, op: 'sync', ...snapshot }))
    const chunks: Buffer[] = []
    let length = 0
    for await (const chunk of socket as AsyncIterable<Buffer>) {
      length += chunk.length
      if (length > MAX_RECEIPT_BYTES) throw new Error('Oversized control receipt')
      chunks.push(chunk)
    }
    const receipt = JSON.parse(Buffer.concat(chunks, length).toString('utf8'))
    if (receipt?.v !== 1 || receipt?.ok !== true || receipt.result?.leaseSeconds !== LEASE_SECONDS) {
      throw new Error('Wok did not acknowledge the v1 snapshot')
    }
  } catch (cause) {
    throw new Error('Wok room synchronisation failed', { cause })
  } finally {
    socket.destroy()
  }
}

/** Project committed session keys into the whole allowlist of one local room relay. */
export async function startWokRoomSync(
  options: WokRoomOptions,
  period: { startsAt: number; endsAt: number },
  now: () => number,
  activeSessions: (at: number) => WokSession[],
) {
  const { startsAt, endsAt } = period
  const { controlSocket, roomId: room, inviterPubkey: inviter } = options
  if (typeof controlSocket !== 'string' || controlSocket.length === 0 || !isKey(room) || !isKey(inviter)
    || endsAt - startsAt > MAX_ROOM_PERIOD) {
    throw new Error('Invalid Wok room, control socket or admission period')
  }
  const socketPath = resolve(controlSocket)
  let tail = Promise.resolve()
  let retryAt = 0
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let closing: Promise<void> | undefined

  function refresh() {
    const sent = tail.then(async () => {
      const checkedAt = now()
      if (checkedAt < retryAt) throw new Error('Wok room synchronisation failed: earlier grants may still be active')
      if (stopped || checkedAt < startsAt || checkedAt >= endsAt) return sendSnapshot(socketPath, emptySnapshot)
      const leaseEnd = Math.min(endsAt, checkedAt + LEASE_SECONDS)
      const grants = activeSessions(checkedAt).map(session => ({
        room, device: session.sessionPubkey, read: true, write: session.write,
        expires: Math.min(session.expiresAt, leaseEnd),
      }))
      try {
        await sendSnapshot(socketPath, { rooms: [{ room, inviter, ends: endsAt }], grants })
      } catch (error) {
        // A lost receipt can leave a sync in progress. Let its grants expire
        // before an older snapshot could overwrite a newer withdrawal.
        if (grants.length > 0) retryAt = leaseEnd
        throw error
      }
    })
    tail = sent.catch(() => {})
    return sent
  }

  function scheduleRenewal() {
    if (stopped) return
    timer = setTimeout(() => {
      void refresh().catch(() => {}).finally(scheduleRenewal)
    }, RENEW_MS)
    timer.unref()
  }

  await refresh()
  scheduleRenewal()
  return {
    sync: () => stopped ? Promise.reject(new Error('Wok room synchronisation is closed')) : refresh(),
    close() {
      stopped = true
      clearTimeout(timer)
      closing ??= refresh()
      return closing
    },
  }
}
