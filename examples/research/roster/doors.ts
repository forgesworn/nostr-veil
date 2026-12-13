// One SQLite file per room and round, on one host. Only the door processes
// open it. Neither the member nor the proof supplies a clock or a pin.
import type { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { bytesToHex } from '@noble/hashes/utils.js'
import { approvedRoster, checkPresentation, type Challenge, type Context, type Presentation } from './verify.js'

type Pin = Pick<Context, 'policy' | 'roster'> & { room: string }
type Input = Record<string, unknown>

function requireThat(condition: unknown): asserts condition {
  if (!condition) throw new Error('Private door refused')
}

function fields(value: unknown, ...names: string[]) {
  requireThat(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).length === names.length && names.every(key => Object.hasOwn(value, key)))
}

function pin(input: Input): Pin {
  fields(input, 'policy', 'roster', 'room')
  fields(input.policy, 'approvers', 'digest')
  fields(input.roster, 'group', 'revision', 'root', 'size', 'opensAt', 'expiresAt', 'signatures')
  const { room, policy, roster } = input as Pin
  requireThat(typeof room === 'string' && room.length > 0 && room.length <= 128 && approvedRoster(policy, roster))
  return { room, policy, roster }
}

function digest(kind: string, value: string) {
  return createHash('sha256').update('veil:door:v1:' + kind + ':' + value).digest('hex')
}

function tick(db: DatabaseSync) {
  const now = Math.floor(Date.now() / 1000)
  requireThat(Number.isSafeInteger(now) && now >= 0)
  requireThat(db.prepare('UPDATE round SET last = ? WHERE last <= ?').run(now, now).changes === 1)
  return now
}

function hex(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

/** Caller holds BEGIN IMMEDIATE until the returned decision has committed. */
export function door(db: DatabaseSync, command: string, input: Input) {
  if (command === 'init') {
    const initial = pin(input)
    db.exec(`
      CREATE TABLE round (pin TEXT NOT NULL, last INTEGER NOT NULL, resume_revision INTEGER NOT NULL);
      CREATE TABLE attempts (
        session TEXT PRIMARY KEY, nonce TEXT UNIQUE NOT NULL, issued INTEGER NOT NULL,
        expires INTEGER NOT NULL, spent TEXT UNIQUE
      ) WITHOUT ROWID;
    `)
    db.prepare('INSERT INTO round VALUES (?, 0, 0)').run(JSON.stringify(initial))
    requireThat(tick(db) < initial.roster.expiresAt)
    return { digest: initial.policy.digest }
  }

  const now = tick(db)
  const row = db.prepare('SELECT pin, resume_revision FROM round').get()
  requireThat(typeof row?.pin === 'string' && typeof row.resume_revision === 'number')
  const current = pin(JSON.parse(row.pin))
  const { room, roster, policy } = current
  if (command === 'purge') {
    fields(input)
    requireThat(now >= roster.expiresAt)
    db.exec('DELETE FROM attempts; DELETE FROM round')
    return { purged: true }
  }
  requireThat(now < roster.expiresAt)
  if (command === 'suspend') {
    fields(input, 'until')
    const { until } = input
    requireThat(typeof until === 'number' && Number.isSafeInteger(until) &&
      until > roster.revision && until >= row.resume_revision)
    db.prepare('UPDATE round SET resume_revision = ?').run(until)
    db.exec('DELETE FROM attempts WHERE spent IS NULL')
    return { suspended: true }
  }
  if (command === 'update') {
    const next = pin(input)
    requireThat(next.room === room && next.roster.group === roster.group &&
      next.roster.opensAt === roster.opensAt && next.roster.expiresAt === roster.expiresAt &&
      next.policy.approvers.every((key, i) => key === policy.approvers[i]))
    if (next.policy.digest !== policy.digest) {
      requireThat(next.roster.revision > roster.revision && next.roster.revision >= row.resume_revision)
      db.prepare('UPDATE round SET pin = ?, resume_revision = 0').run(JSON.stringify(next))
      db.exec('DELETE FROM attempts WHERE spent IS NULL')
    }
    return { digest: next.policy.digest }
  }

  requireThat(now >= roster.opensAt && hex(input.session))
  const session = digest('session', input.session)
  const saved = db.prepare('SELECT * FROM attempts WHERE session = ?').get(session)
  if (command === 'status') {
    fields(input, 'session')
    return { recorded: typeof saved?.spent === 'string' }
  }
  requireThat(row.resume_revision === 0)
  if (command === 'request') {
    fields(input, 'session')
    db.prepare('DELETE FROM attempts WHERE spent IS NULL AND expires <= ?').run(now)
    requireThat(!saved?.spent)
    if (saved && Number(saved.expires) > now) {
      return { request: { room, nonce: saved.nonce, issuedAt: saved.issued, expiresAt: saved.expires }, digest: policy.digest }
    }
    const count = db.prepare('SELECT count(*) AS n FROM attempts').get()
    requireThat(Number(count?.n) < 8192)
    const request = { room, nonce: bytesToHex(crypto.getRandomValues(new Uint8Array(32))),
      issuedAt: now, expiresAt: Math.min(now + 60, roster.expiresAt) }
    db.prepare('INSERT INTO attempts VALUES (?, ?, ?, ?, NULL)').run(session, request.nonce, now, request.expiresAt)
    return { request, digest: policy.digest }
  }
  requireThat(command === 'admit')
  fields(input, 'session', 'nonce', 'proof')
  if (!saved || saved.spent !== null || !hex(input.nonce) || saved.nonce !== input.nonce) return { admitted: false }
  const request: Challenge = { room, nonce: input.nonce, issuedAt: Number(saved.issued), expiresAt: Number(saved.expires) }
  if (!checkPresentation({ policy, roster, request, now }, input.proof, new Set())) return { admitted: false }
  // One unique constraint consumes the scoped nullifier across all sessions,
  // including those accepted on older revisions. Never retain the proof.
  const code = digest('code', (input.proof as Presentation).signals[1])
  if (tick(db) >= request.expiresAt || db.prepare('SELECT 1 FROM attempts WHERE spent = ?').get(code)) {
    return { admitted: false }
  }
  const result = db.prepare('UPDATE attempts SET spent = ? WHERE session = ? AND spent IS NULL').run(code, session)
  requireThat(result.changes === 1)
  return { admitted: true }
}
