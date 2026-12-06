import { once } from 'node:events'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'
import { verifySignedEvent } from 'nostr-veil'
import { startWokRoomSync } from './anonymous-admission-wok.js'
import type { EventTemplate, SignedEvent } from 'nostr-veil'
import type { AdmissionChallenge, AnonymousAdmissionGate, AnonymousAdmissionRequest, CommitAnonymousAdmission } from 'nostr-veil/profiles'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { WokRoomOptions } from './anonymous-admission-wok.js'

const HTTP_AUTH_KIND = 27235
const AUTH_LIFETIME = 60
const MAX_BODY_BYTES = 16 * 1024
const MAX_PENDING_CHALLENGES = 256

interface CommunityOptions {
  gate: AnonymousAdmissionGate
  databasePath: string
  /** The HTTPS origin configured at the reverse proxy. Defaults to loopback. */
  publicOrigin?: string
  port?: number
  writeDelaySeconds: number
  writesPerMinute: number
  now?: () => number
  wokRoom?: WokRoomOptions
}

type WriteResult = 'written' | 'invalid-authorization' | 'session-inactive' | 'revoked' | 'write-delay' | 'replayed' | 'rate-limited'

function postTags(url: string, body: Uint8Array): string[][] {
  return [['u', url], ['method', 'POST'], ['payload', bytesToHex(sha256(body))]]
}

/** Sign this template with the admitted session key and send it as NIP-98 authorisation. */
export function buildCommunityPostAuthorization(url: string, body: string, now = Math.floor(Date.now() / 1000)): EventTemplate {
  return { kind: HTTP_AUTH_KIND, created_at: now, content: '', tags: postTags(url, utf8ToBytes(body)) }
}

function verifyPostAuthorization(header: string | undefined, url: string, body: Uint8Array, now: number): SignedEvent | undefined {
  if (header === undefined || header.length > 2048) return undefined
  const match = /^Nostr ([A-Za-z0-9+/]+={0,2})$/u.exec(header)
  if (match === null) return undefined
  try {
    const event = JSON.parse(Buffer.from(match[1], 'base64').toString('utf8')) as SignedEvent
    if (event?.kind !== HTTP_AUTH_KIND || event.content !== '' || !Number.isSafeInteger(event.created_at)
      || event.created_at > now || now - event.created_at >= AUTH_LIFETIME
      || !Array.isArray(event.tags) || event.tags.length !== 3 || typeof event.pubkey !== 'string'
      || event.pubkey.length !== 64 || !/^[0-9a-f]{64}$/u.test(event.pubkey)) return undefined
    const matches = postTags(url, body).every(([name, value]) =>
      event.tags.some(tag => Array.isArray(tag) && tag.length === 2 && tag[0] === name && tag[1] === value),
    )
    if (matches && verifySignedEvent(event)) return event
  } catch {
    // An invalid authorisation never reaches the store.
  }
  return undefined
}

function transaction<T>(db: DatabaseSync, update: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = update()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

function openStore(options: CommunityOptions, now: () => number) {
  const { gate, databasePath, writeDelaySeconds, writesPerMinute } = options
  const db = new DatabaseSync(databasePath)
  try {
    db.exec(`
      PRAGMA busy_timeout = 3000;
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS admission_periods (id TEXT PRIMARY KEY, gate_id TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS admission_challenges (
        id TEXT PRIMARY KEY, gate_id TEXT NOT NULL, expires_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS admission_grants (
        gate_id TEXT NOT NULL, period_id TEXT NOT NULL, key_image TEXT NOT NULL, session_pubkey TEXT NOT NULL,
        admitted_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0,
        UNIQUE (period_id, key_image), UNIQUE (period_id, session_pubkey)
      );
      CREATE TABLE IF NOT EXISTS community_posts (
        id TEXT PRIMARY KEY, gate_id TEXT NOT NULL, session_pubkey TEXT NOT NULL, accepted_at INTEGER NOT NULL, text TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS community_posts_by_session ON community_posts (gate_id, session_pubkey, accepted_at);
    `)
    db.prepare('INSERT OR IGNORE INTO admission_periods VALUES (?, ?)').run(gate.periodId, gate.id)
    if (db.prepare('SELECT gate_id FROM admission_periods WHERE id = ?').get(gate.periodId)?.gate_id !== gate.id) {
      throw new Error('This admission period already has a different approved roster')
    }
  } catch (error) {
    db.close()
    throw error
  }

  const pending = db.prepare('SELECT 1 FROM admission_challenges WHERE id = ? AND gate_id = ? AND expires_at > ?')
  const findGrant = db.prepare('SELECT admitted_at, expires_at, revoked FROM admission_grants WHERE gate_id = ? AND session_pubkey = ?')
  const findRelaySessions = db.prepare(`
    SELECT session_pubkey AS sessionPubkey, admitted_at AS admittedAt, expires_at AS expiresAt
    FROM admission_grants
    WHERE period_id = ? AND gate_id = ? AND revoked = 0 AND admitted_at <= ? AND expires_at > ?
    ORDER BY session_pubkey
  `)
  const commit: CommitAnonymousAdmission = (challenge, grant) => transaction(db, () => {
    const checkedAt = now()
    if (checkedAt < grant.admittedAt || checkedAt >= challenge.expiresAt || !pending.get(challenge.id, gate.id, checkedAt)) {
      return 'challenge-unavailable'
    }
    const previous = db.prepare('SELECT revoked FROM admission_grants WHERE period_id = ? AND (key_image = ? OR session_pubkey = ?)')
      .all(grant.periodId, grant.keyImage, grant.sessionPubkey)
    if (previous.some(row => row.revoked === 1)) return 'revoked'
    if (previous.length !== 0) return 'already-admitted'
    db.prepare('INSERT INTO admission_grants (gate_id, period_id, key_image, session_pubkey, admitted_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(grant.gateId, grant.periodId, grant.keyImage, grant.sessionPubkey, checkedAt, grant.expiresAt)
    db.prepare('DELETE FROM admission_challenges WHERE id = ?').run(challenge.id)
    return 'admitted'
  })

  return {
    commit,
    issue(challenge: AdmissionChallenge) {
      return transaction(db, () => {
        const checkedAt = now()
        if (checkedAt < challenge.issuedAt || checkedAt >= challenge.expiresAt) return 'expired'
        db.prepare('DELETE FROM admission_challenges WHERE expires_at <= ?').run(checkedAt)
        const pendingCount = db.prepare('SELECT COUNT(*) AS count FROM admission_challenges WHERE gate_id = ?').get(gate.id)?.count as number
        if (pendingCount >= MAX_PENDING_CHALLENGES) return 'full'
        db.prepare('INSERT INTO admission_challenges VALUES (?, ?, ?)').run(challenge.id, gate.id, challenge.expiresAt)
        return 'issued'
      })
    },
    pending(id: string) {
      return pending.get(id, gate.id, now()) !== undefined
    },
    write(event: SignedEvent, text: string): WriteResult {
      return transaction(db, () => {
        const checkedAt = now()
        if (checkedAt < event.created_at || checkedAt - event.created_at >= AUTH_LIFETIME) return 'invalid-authorization'
        const grant = findGrant.get(gate.id, event.pubkey) as { admitted_at: number; expires_at: number; revoked: number } | undefined
        if (grant === undefined || checkedAt >= grant.expires_at || event.created_at < grant.admitted_at) return 'session-inactive'
        if (grant.revoked === 1) return 'revoked'
        if (checkedAt - grant.admitted_at < writeDelaySeconds) return 'write-delay'
        if (db.prepare('SELECT 1 FROM community_posts WHERE id = ?').get(event.id)) return 'replayed'
        const recent = db.prepare('SELECT COUNT(*) AS count FROM community_posts WHERE gate_id = ? AND session_pubkey = ? AND accepted_at > ?')
          .get(gate.id, event.pubkey, checkedAt - 60)?.count as number
        if (recent >= writesPerMinute) return 'rate-limited'
        db.prepare('INSERT INTO community_posts VALUES (?, ?, ?, ?, ?)').run(event.id, gate.id, event.pubkey, checkedAt, text)
        return 'written'
      })
    },
    revokeSession(sessionPubkey: string) {
      return db.prepare('UPDATE admission_grants SET revoked = 1 WHERE gate_id = ? AND session_pubkey = ? AND revoked = 0 AND expires_at > ?')
        .run(gate.id, sessionPubkey, now()).changes === 1
    },
    relaySessions(checkedAt: number) {
      const active = findRelaySessions.all(gate.periodId, gate.id, checkedAt, checkedAt) as Array<{
        sessionPubkey: string; admittedAt: number; expiresAt: number
      }>
      return active.map(({ sessionPubkey, admittedAt, expiresAt }) => ({ sessionPubkey, expiresAt, write: checkedAt - admittedAt >= writeDelaySeconds }))
    },
    listPosts() {
      return db.prepare('SELECT id, text FROM community_posts WHERE gate_id = ? ORDER BY rowid').all(gate.id) as Array<{ id: string; text: string }>
    },
    close: () => db.close(),
  }
}

async function readBody(request: IncomingMessage): Promise<Buffer | undefined> {
  let length = 0
  const chunks: Buffer[] = []
  for await (const chunk of request.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    length += chunk.length
    if (length > MAX_BODY_BYTES) {
      request.resume()
      return undefined
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, length)
}

function reply(response: ServerResponse, status: number, body: object): void {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}

/** A loopback community service. Use a private HTTPS transport for real clients. */
export async function startAnonymousAdmissionCommunity(options: CommunityOptions) {
  const { gate, publicOrigin, port, writeDelaySeconds, writesPerMinute, wokRoom } = options
  if (!Number.isSafeInteger(writeDelaySeconds) || writeDelaySeconds < 0 || !Number.isSafeInteger(writesPerMinute) || writesPerMinute < 1) {
    throw new Error('Invalid community write policy')
  }
  if (publicOrigin !== undefined && (!publicOrigin.startsWith('https://') || new URL(publicOrigin).origin !== publicOrigin)) {
    throw new Error('publicOrigin must be an HTTPS origin without a path')
  }
  const clock = options.now ?? (() => Math.floor(Date.now() / 1000))
  const now = () => {
    const value = clock()
    if (!Number.isSafeInteger(value) || value < 0) throw new Error('The community clock must return Unix seconds')
    return value
  }
  const store = openStore(options, now)
  let postUrl: string

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method !== 'POST' || !['/challenge', '/admit', '/posts'].includes(request.url ?? '')) {
      return reply(response, 404, { reason: 'unknown-route' })
    }
    const body = await readBody(request)
    if (body === undefined) return reply(response, 413, { reason: 'body-too-large' })
    let input: (Partial<AnonymousAdmissionRequest> & { sessionPubkey?: unknown; text?: unknown }) | null
    try {
      input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
    } catch {
      return reply(response, 400, { reason: 'invalid-json' })
    }

    if (request.url === '/challenge') {
      const checkedAt = now()
      if (checkedAt < gate.startsAt || checkedAt >= gate.endsAt || typeof input?.sessionPubkey !== 'string') {
        return reply(response, 400, { reason: 'invalid-challenge-request' })
      }
      let challenge: AdmissionChallenge
      try {
        challenge = gate.createChallenge(input.sessionPubkey, checkedAt)
      } catch {
        return reply(response, 400, { reason: 'invalid-challenge-request' })
      }
      const issued = store.issue(challenge)
      if (issued === 'expired') return reply(response, 409, { reason: 'challenge-unavailable' })
      if (issued === 'full') return reply(response, 429, { reason: 'too-many-pending-challenges' })
      return reply(response, 201, challenge)
    }
    if (request.url === '/admit') {
      const presented = input as AnonymousAdmissionRequest
      if (typeof presented?.challenge?.id !== 'string' || !store.pending(presented.challenge.id)) {
        return reply(response, 409, { reason: 'challenge-unavailable' })
      }
      const decision = await gate.admit(presented, store.commit, now())
      if (decision.admitted) return reply(response, 201, { sessionPubkey: decision.grant.sessionPubkey, expiresAt: decision.grant.expiresAt })
      const { reason } = decision
      const status = reason === 'challenge-unavailable' || reason === 'already-admitted' ? 409
        : reason === 'store-unavailable' ? 503 : 403
      return reply(response, status, { reason })
    }

    if (typeof input?.text !== 'string' || input.text.trim() === '' || input.text.length > 2000) {
      return reply(response, 400, { reason: 'invalid-post' })
    }
    const authorization = verifyPostAuthorization(request.headers.authorization, postUrl, body, now())
    if (authorization === undefined) return reply(response, 401, { reason: 'invalid-authorization' })
    const result = store.write(authorization, input.text)
    if (result === 'written') return reply(response, 201, { id: authorization.id })
    const status = result === 'invalid-authorization' ? 401 : result === 'replayed' ? 409 : result === 'rate-limited' ? 429 : 403
    return reply(response, status, { reason: result })
  }

  const server = createServer({ requestTimeout: 10_000, headersTimeout: 5_000 }, (request, response) => {
    void handle(request, response).catch(() => {
      if (!response.headersSent && !response.destroyed) reply(response, 503, { reason: 'store-unavailable' })
    })
  })
  let relay: Awaited<ReturnType<typeof startWokRoomSync>> | undefined
  try {
    if (wokRoom !== undefined) relay = await startWokRoomSync(wokRoom, gate, now, store.relaySessions)
    await once(server.listen(port ?? 0, '127.0.0.1'), 'listening')
  } catch (error) {
    await relay?.close().catch(() => {})
    store.close()
    throw error
  }
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('Community service did not bind a loopback port')
  const origin = `http://127.0.0.1:${address.port}`
  postUrl = `${publicOrigin ?? origin}/posts`
  let closing: Promise<void> | undefined
  return {
    origin,
    postUrl,
    relay: relay && { sync: relay.sync },
    revokeSession: store.revokeSession,
    listPosts: store.listPosts,
    close() {
      closing ??= new Promise<void>((resolve, reject) => server.close(error => {
        if (error) reject(error)
        else resolve()
      })).finally(async () => {
        try {
          await relay?.close()
        } finally {
          store.close()
        }
      })
      return closing
    },
  }
}
