import { execFile, execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { verifyRoster } from '../../examples/research/blind/desks.js'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  aggregateEventContributions, createTrustCircle, parseAssertion, signEvent,
  validateAssertionStrict, verifyProof, verifySignedEvent,
} from 'nostr-veil'

const ticket = () => randomBytes(32).toString('hex')
const issueTime = 1_800_000_000
const redeemAt = issueTime + 600
const expiresAt = redeemAt + 600
const scope = 'synthetic-readers'
let root: string

// Each command runs in a separate process. Set the fixture clock in the
// harness so the desks themselves have no caller-controlled clock option.
function desk(name: string, command: string, input: unknown = {}, now = issueTime, reject = false) {
  const role = name.split('-')[0]
  const args = [
    '--disable-warning=ExperimentalWarning', '--import', 'tsx',
    '--import', 'data:text/javascript,Date.now=()=>' + now * 1000,
    'examples/research/blind/cli.ts', role, command, join(root, name),
  ]
  return new Promise<any>((resolve, fail) => {
    const child = execFile(process.execPath, args, {
      env: { ...process.env, TSX_DISABLE_CACHE: '1' }, timeout: 15_000,
    }, (error, stdout, stderr) => {
      try {
        if (reject) {
          expect(error?.code).toBe(1)
          expect(stdout).toBe('')
          expect(stderr).toBe('Blind enrolment command refused\n')
          resolve(undefined)
        } else {
          expect(error, stderr).toBeNull()
          expect(stderr).toBe('')
          resolve(JSON.parse(stdout))
        }
      } catch (e) { fail(e) }
    })
    child.stdin!.end(JSON.stringify(input))
  })
}

const refused = (name: string, command: string, input: unknown, now = issueTime) =>
  desk(name, command, input, now, true)

async function setup(tickets: string[]) {
  const issuer = await desk('issuer', 'init', { scope, redeemAt, expiresAt, tickets })
  expect(Object.keys(issuer).sort()).toEqual(['expiresAt', 'issuerKey', 'redeemAt', 'scope'])
  const policy = await desk('registrar', 'init', issuer)
  expect(policy).toEqual({
    ...issuer, challenge: expect.stringMatching(/^[0-9a-f]{64}$/),
    registrarKey: expect.stringMatching(/^[0-9a-f]{64}$/),
  })
  return policy
}

async function enrolment(name: string, policy: unknown, ticket: string) {
  const request = await desk(name, 'init', { policy, ticket })
  const answer = await desk('issuer', 'issue', request)
  expect(await desk(name, 'finish', answer)).toEqual({ status: 'ready' })
  return desk(name, 'present', {}, redeemAt)
}

describe.skipIf(Number(process.versions.node.split('.')[0]) < 22)('Separate blind enrolment desks', () => {
  beforeEach(() => { root = mkdtempSync(join(process.cwd(), 'node_modules/.blind-test-')) })
  afterEach(() => { rmSync(root, { recursive: true, force: true }) })

  it('recovers lost replies across restarts and races both transactions without adding another place', async () => {
    const pass = ticket()
    const policy = await setup([pass])
    const request = await desk('applicant', 'init', { policy, ticket: pass })
    expect(Object.keys(request).sort()).toEqual(['blinded', 'ticket'])
    expect(await desk('applicant', 'request')).toEqual(request)
    await refused('issuer', 'issue', { ...request, ticket: ticket() })
    await refused('issuer', 'issue', { ...request, blinded: 'ff'.repeat(256) })
    await refused('issuer', 'issue', { ...request, identity: 'synthetic' })
    // Simulate a writer exiting mid-transaction on the real issuer database.
    execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', `
      import { DatabaseSync } from 'node:sqlite'
      const db = new DatabaseSync(process.argv[1])
      db.exec('BEGIN IMMEDIATE; DELETE FROM tickets')
      process.exit(0)
    `, join(root, 'issuer', 'state.sqlite')])
    const [a, b] = await Promise.all([desk('issuer', 'issue', request), desk('issuer', 'issue', request)])
    expect(a).toEqual({ signed: expect.stringMatching(/^[0-9a-f]{512}$/) })
    expect(b).toEqual(a)
    const other = await desk('applicant-other', 'init', { policy, ticket: pass })
    await refused('issuer', 'issue', other)
    await refused('applicant-other', 'finish', a)
    const retry = await desk('issuer', 'issue', request)
    expect(retry).toEqual(a)
    await desk('applicant', 'finish', retry)
    await refused('applicant', 'request', {})
    await refused('applicant', 'present', {})
    await refused('issuer', 'issue', request, redeemAt)
    const claim = await desk('applicant', 'present', {}, redeemAt)
    expect(Object.keys(claim).sort()).toEqual(['expiresAt', 'nonce', 'possession', 'pubkey', 'scope', 'signature'])
    for (const change of [{ ticket: pass }, { scope: 'other' }, { nonce: ticket() }, { pubkey: ticket() },
      { expiresAt: expiresAt + 1 }, { possession: '00'.repeat(64) }, { signature: [claim.signature] }]) {
      await refused('registrar', 'redeem', { ...claim, ...change }, redeemAt)
    }
    await refused('registrar', 'redeem', claim, redeemAt - 1)
    // Another registrar with the same issuer key and schedule sets a different challenge.
    const issuer = await desk('issuer', 'policy')
    await desk('registrar-other', 'init', issuer)
    await refused('registrar-other', 'redeem', claim, redeemAt)
    await refused('issuer', 'init', { scope, redeemAt, expiresAt, tickets: [pass] })
    const race = await Promise.all([desk('registrar', 'redeem', claim, redeemAt), desk('registrar', 'redeem', claim, redeemAt)])
    expect(race.map(r => r.status).sort()).toEqual(['already enrolled', 'enrolled'])
    expect(await desk('registrar', 'redeem', claim, redeemAt + 1)).toEqual({ status: 'already enrolled' })
    await refused('registrar', 'redeem', claim, expiresAt)
    await refused('registrar', 'roster', {}, expiresAt - 1)
    const roster = await desk('registrar', 'roster', {}, expiresAt)
    expect(roster).toEqual({ scope, expiresAt, members: [claim.pubkey], signature: expect.stringMatching(/^[0-9a-f]{128}$/) })
    expect(await desk('registrar', 'roster', {}, expiresAt + 1)).toEqual(roster)
    await refused('registrar', 'redeem', claim, redeemAt) // A clock rollback cannot reopen a closed roster.
    // Search actual retained bytes for cross-desk identifiers, including in retired pages.
    for (const [name, forbidden] of [
      ['issuer', [pass, claim.pubkey, claim.signature, claim.nonce, claim.possession, policy.challenge]],
      ['registrar', [pass, request.blinded, a.signed, claim.nonce, claim.signature, claim.possession]],
      ['applicant', [pass, request.blinded, a.signed]],
    ] as const) {
      const path = join(root, name, 'state.sqlite')
      expect(statSync(path).mode & 0o077).toBe(0)
      const db = readFileSync(path)
      for (const value of forbidden) expect(db.includes(value), name).toBe(false)
    }
  }, 60_000)

  it('honours only signed withdrawals, including a cancellation delivered before redemption', async () => {
    const tickets = [ticket(), ticket()]
    const policy = await setup(tickets)
    for (const [index, pass] of tickets.entries()) {
      const person = 'applicant-' + index
      const claim = await enrolment(person, policy, pass)
      const withdrawal = await desk(person, 'withdraw', {}, redeemAt)
      await refused('registrar', 'withdraw', claim, redeemAt)
      await refused('registrar', 'redeem', withdrawal, redeemAt)
      if (!index) await desk('registrar', 'redeem', claim, redeemAt)
      expect(await desk('registrar', 'withdraw', withdrawal, redeemAt)).toEqual({ status: 'withdrawn' })
      expect(await desk('registrar', 'withdraw', withdrawal, redeemAt)).toEqual({ status: 'withdrawn' })
      await refused('registrar', 'redeem', claim, redeemAt + 1)
    }
    expect((await desk('registrar', 'roster', {}, expiresAt)).members).toEqual([])
  }, 60_000)

  it('carries a closed, sorted roster into a signed kind 30383 rating with no ticket or credential fields', async () => {
    const tickets = [ticket(), ticket(), ticket()]
    const policy = await setup(tickets)
    const claims = []
    for (const [index, pass] of tickets.entries()) claims.push(await enrolment('applicant-' + index, policy, pass))
    for (const claim of [...claims].reverse()) await desk('registrar', 'redeem', claim, redeemAt)
    const roster = await desk('registrar', 'roster', {}, expiresAt)
    expect(verifyRoster(policy, roster)).toBe(true)
    expect(verifyRoster({ ...policy, challenge: ticket() }, roster)).toBe(false)
    expect(roster.members).toEqual(claims.map(c => c.pubkey).sort())
    const note = signEvent({ kind: 1, tags: [], content: 'Synthetic reading room' }, ticket())
    const forged = { ...roster, members: [...roster.members, ticket()].sort() }
    await refused('applicant-0', 'rate', { roster: forged, eventId: note.id, rank: 60 }, expiresAt)
    const contributions = []
    for (const [index, rank] of [44, 72, 90].entries()) {
      const rating = { roster, eventId: note.id, rank }
      contributions.push(await desk('applicant-' + index, 'rate', rating, expiresAt))
    }
    const circle = createTrustCircle(roster.members)
    const template = aggregateEventContributions(circle, note.id, contributions)
    const event = signEvent(template, ticket())
    expect(verifySignedEvent(event)).toBe(true)
    expect(validateAssertionStrict(event).valid).toBe(true)
    expect(parseAssertion(event)).toMatchObject({ kind: 30383, subject: note.id, metrics: { rank: '72' } })
    expect(verifyProof(event, {
      expectedKind: 30383, acceptedCircleIds: [circle.circleId], requireProofVersion: 'v2',
      requireAggregate: 'median', contributionBounds: { rank: { required: true, integer: true, min: 0, max: 100 } },
    })).toMatchObject({ valid: true, distinctSigners: 3 })
    for (const secret of [...tickets, ...claims.flatMap(c => [c.nonce, c.signature, c.possession])]) {
      expect(JSON.stringify(event)).not.toContain(secret)
    }
  }, 60_000)
})
