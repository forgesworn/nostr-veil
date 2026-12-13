import { execFile } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { rosterHash } from '../../examples/research/roster/verify.js'
import sample from '../../examples/research/roster/fixture.json'

const { policy, roster, now, member, request } = sample
const pin = { policy, roster, room: request.room }
const session = randomBytes(32).toString('hex')
const spend = { session, nonce: request.nonce, proof: member }
let dir: string
// Only the test harness controls the clock, RNG and interrupted commits.
// The installed command has no switches for these.
function door(command: string, data: unknown, time = now, crash = '') {
  const script = `
    import { DatabaseSync } from 'node:sqlite'
    Date.now = () => ${time} * 1000
    crypto.getRandomValues = a => { a.set(Buffer.from('${request.nonce}', 'hex')); return a }
    const exec = DatabaseSync.prototype.exec
    DatabaseSync.prototype.exec = function(sql) {
      if (sql === 'COMMIT' && '${crash}' === 'before') process.kill(process.pid, 'SIGKILL')
      const result = exec.call(this, sql)
      if (sql === 'COMMIT' && '${crash}' === 'after') process.kill(process.pid, 'SIGKILL')
      return result
    }
    await import('./examples/research/roster/door-cli.ts')
  `
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script,
      '--', 'door', command, join(dir, 'round')], { timeout: 12000 }, (error, stdout, stderr) => {
      if (error) return reject(Object.assign(error, { stdout, stderr }))
      try { resolve(JSON.parse(stdout)) } catch (e) { reject(e) }
    })
    child.stdin!.end(JSON.stringify(data))
  })
}

async function start() {
  await door('init', pin)
  expect(await door('request', { session })).toEqual({ request, digest: policy.digest })
}

describe.skipIf(!isBuiltin('node:sqlite'))('one place across the doors of a private room', () => {
  beforeEach(() => { dir = mkdtempSync(join(process.cwd(), 'node_modules/.doors-')) })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('admits once across two processes and records a decision without storing a proof or session secret', async () => {
    await start()
    const results = await Promise.all([door('admit', spend), door('admit', spend)])
    expect(results).toEqual(expect.arrayContaining([{ admitted: true }, { admitted: false }]))
    expect(await door('admit', spend)).toEqual({ admitted: false })
    expect(await door('status', { session })).toEqual({ recorded: true })
    const bytes = readFileSync(join(dir, 'round/state.sqlite'))
    for (const secret of [session, member.points[0], member.signals[1]]) expect(bytes.includes(secret)).toBe(false)
  })

  it('distinguishes a lost reply from an interrupted write and never grants entry through status', async () => {
    await start()
    await expect(door('admit', spend, now, 'before')).rejects.toMatchObject({ signal: 'SIGKILL', stdout: '' })
    expect(await door('status', { session })).toEqual({ recorded: false })
    await expect(door('admit', spend, now, 'after')).rejects.toMatchObject({ signal: 'SIGKILL', stdout: '' })
    expect(await door('status', { session })).toEqual({ recorded: true })
    expect(await door('admit', spend)).toEqual({ admitted: false })
    expect(await door('status', { session: 'a'.repeat(64) })).toEqual({ recorded: false })
  })

  it('does not let a holder invent a challenge, change sessions, send an old path or spend an expired nonce', async () => {
    await door('init', pin)
    expect(await door('admit', spend)).toEqual({ admitted: false })
    await door('request', { session })
    for (const change of [{ session: 'a'.repeat(64) }, { proof: sample.obsolete }, { proof: null }]) {
      expect(await door('admit', { ...spend, ...change })).toEqual({ admitted: false })
    }
    expect(await door('admit', spend, request.expiresAt)).toEqual({ admitted: false })
    await expect(door('admit', spend)).rejects.toMatchObject({ stdout: '' }) // clock rolled back
    await expect(door('purge', {}, request.expiresAt)).rejects.toMatchObject({ stdout: '' })
    expect(await door('purge', {}, roster.expiresAt)).toEqual({ purged: true })
    await expect(door('request', { session })).rejects.toMatchObject({ stdout: '' })
    await expect(door('init', pin)).rejects.toMatchObject({ stdout: '' })
  })

  it('accepts a signed advance but refuses a stale, forked, differently timed or re-keyed roster', async () => {
    const signers = [schnorr.keygen(), schnorr.keygen()]
    const signed = (changes = {}, keys = signers) => {
      const terms = { ...roster, ...changes }
      const hash = rosterHash(terms)
      return { room: pin.room, policy: { digest: bytesToHex(hash), approvers: keys.map(k => bytesToHex(k.publicKey)) },
        roster: { ...terms, signatures: keys.map(k => bytesToHex(schnorr.sign(hash, k.secretKey))) } }
    }
    const initial = signed()
    await door('init', initial)
    await expect(door('suspend', {})).rejects.toMatchObject({ stdout: '' })
    expect(await door('suspend', { until: 3 })).toEqual({ suspended: true })
    await expect(door('request', { session })).rejects.toMatchObject({ stdout: '' })
    await door('update', initial) // retrying an old acknowledgement cannot reopen admission
    await expect(door('request', { session })).rejects.toMatchObject({ stdout: '' })
    const next = signed({ revision: 3 })
    await door('update', next)
    for (const other of [initial, signed({ revision: 3, root: '2' }), signed({ revision: 4, opensAt: now }),
      signed({ revision: 4, expiresAt: roster.expiresAt + 1 }), signed({ revision: 4 }, [schnorr.keygen(), ...signers.slice(1)]),
      { ...next, room: 'elsewhere' }, { ...next, roster: { ...next.roster, revision: 4 } }]) {
      await expect(door('update', other)).rejects.toMatchObject({ stdout: '' })
    }
    expect(await door('request', { session })).toMatchObject({ digest: next.policy.digest })

    // The door hears that revision 5 withdraws a place before it gets revision 4.
    const delayed = signed({ revision: 4 })
    await door('suspend', { until: 5 })
    await expect(door('suspend', { until: 4 })).rejects.toMatchObject({ stdout: '' })
    await expect(door('update', delayed)).rejects.toMatchObject({ stdout: '' })
    await expect(door('request', { session })).rejects.toMatchObject({ stdout: '' })
    const withdrawn = signed({ revision: 5 })
    await door('update', withdrawn)
    await expect(door('update', delayed)).rejects.toMatchObject({ stdout: '' })
    expect(await door('request', { session })).toMatchObject({ digest: withdrawn.policy.digest })
  })

  it('requires the correct signature, private storage and a fresh random session', async () => {
    await expect(door('init', { ...pin, roster: { ...roster, size: 20 } })).rejects.toMatchObject({ stdout: '' })
    rmSync(join(dir, 'round'), { recursive: true, force: true })
    await start()
    await expect(door('request', { session: 'name' })).rejects.toMatchObject({ stdout: '' })
    chmodSync(join(dir, 'round/state.sqlite'), 0o644)
    await expect(door('admit', spend)).rejects.toMatchObject({ stdout: '' })
  })
})

it('a separate terminal verifies before forwarding only its challenge reference and proof', async () => {
  const { forward } = await import('../../examples/research/roster/terminal.js')
  const { member: proof, request, roster, now, policy } = sample
  const context = { request, roster, now, policy }
  expect(forward(context, proof)).toEqual({ proof, nonce: request.nonce })
  expect(() => forward(context, sample.extra)).toThrow()
  expect(() => forward({ ...context, now: request.expiresAt }, proof)).toThrow()
  expect(() => forward(context, { ...proof, session })).toThrow()
})
