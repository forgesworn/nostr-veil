// Synthetic, simulated clock. Every command starts a new process. This driver
// plays the applicant, founding members, reviewer and two roster approvers.
import { strict as assert } from 'node:assert'
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { Identity } from '@semaphore-protocol/identity'
import { Group } from '@semaphore-protocol/group'
import { signMembershipRequest as sign, verifyMembershipInvitation } from '../../../src/membership/index.js'
import { freshSecret, prepare, present as redeem, randomId, unblind } from '../blind/protocol.js'
import { bindingHash, ownershipInputs, pathHash } from './desk.js'
import { approvedRoster, rosterHash, type Context, type Presentation } from './verify.js'
import { present, proveStatement } from './prove.js'
import { replayJourney } from '../journey.js'

const here = fileURLToPath(new URL('.', import.meta.url))
const pub = (secret: string) => bytesToHex(schnorr.getPublicKey(hexToBytes(secret)))
const room = 'reading-room'
async function walk(folder: string) {
  let now = 1_800_000_000
  const run = (role: 'registrar' | 'issuer' | 'desk' | 'door', command: string, input = {}, name: string = role) => {
    const args = role === 'registrar' || role === 'issuer'
      ? [join(here, '../blind/cli.ts'), role] : [join(here, role + '-cli.ts')]
    return new Promise<any>((resolve, reject) => {
      const child = execFile(process.execPath, ['--import', 'tsx', '--import', 'data:text/javascript,Date.now=()=>' + now * 1000,
        ...args, command, join(folder, name)], { timeout: 20000 }, (error, out, stderr) => {
        if (error) return reject(new Error(role + ' ' + command + ' failed: ' + stderr))
        try { resolve(JSON.parse(out)) } catch (e) { reject(e) }
      })
      child.stdin!.end(JSON.stringify(input))
    })
  }

  const ticket = randomId()
  const issuer = await run('issuer', 'init', { scope: 'recap', redeemAt: now + 10, expiresAt: now + 20, tickets: [ticket] })
  const policy = await run('registrar', 'init', issuer)
  const rsa = await crypto.subtle.importKey('spki', hexToBytes(issuer.issuerKey),
    { name: 'RSA-PSS', hash: 'SHA-384' }, true, ['verify'])
  const pending = await prepare(rsa, policy)
  const issue = { ticket, blinded: pending.blinded }
  const reply = await run('issuer', 'issue', issue)
  assert.deepEqual(await run('issuer', 'issue', issue), reply)
  const credential = await unblind(rsa, policy, pending, reply.signed)
  const { pubkey } = credential
  now += 10
  const claim = redeem(pending.secret, credential, policy.challenge)
  const race = await Promise.all([run('registrar', 'redeem', claim), run('registrar', 'redeem', claim)])
  assert.deepEqual(race.map(r => r.status).sort(), ['already enrolled', 'enrolled'])
  now += 10
  const closed = await run('registrar', 'roster')
  const binding = async (secret: string, holder: Identity) => {
    const key = pub(secret), commitment = String(holder.commitment)
    const hash = bindingHash(policy.challenge, key, commitment)
    const path = new Group([holder.commitment]).generateMerkleProof(0)
    const ownership = await proveStatement(holder, path, ownershipInputs(policy.challenge, key, commitment))
    return { pubkey: key, commitment, ownership, signature: bytesToHex(schnorr.sign(hash, hexToBytes(secret))) }
  }
  const founders = []
  for (let i = 0; i < 3; i++) founders.push(await binding(freshSecret(), new Identity()))
  const applicant = new Identity()
  const backup = applicant.export()
  const place = await binding(pending.secret, applicant)
  const alternative = await binding(pending.secret, new Identity())
  const registrar = freshSecret(), reviewer = freshSecret()
  const expiresAt = now + 600
  const setup = {
    policy, closed, founders, registrar: pub(registrar), reviewer: pub(reviewer), expiresAt,
  }
  const maximum = { ...setup, closed: { ...closed, members: Array(128).fill(pubkey) },
    founders: [...founders, place] }
  assert(Buffer.byteLength(JSON.stringify(maximum)) < 16_384)
  let current = await run('desk', 'init', setup)
  const stewards = [schnorr.keygen(), schnorr.keygen()]
  const pin = () => {
    const hash = rosterHash(current.terms)
    const policy = { digest: bytesToHex(hash), approvers: stewards.map(k => bytesToHex(k.publicKey)) }
    const roster = { ...current.terms, signatures: stewards.map(k => bytesToHex(schnorr.sign(hash, k.secretKey))) }
    assert(approvedRoster(policy, roster))
    return { room, roster, policy }
  }
  let name = 'door'
  const door = (command: string, input = {}) => run('door', command, input, name)
  await door('init', pin())
  await assert.rejects(run('desk', 'request', { action: 'join', pubkey: pub(freshSecret()) }), /refused/)
  async function decide(action: 'join' | 'renew' | 'revoke' | 'appeal') {
    now++
    const request = await run('desk', 'request', { pubkey, action })
    const signatures = []
    if (action === 'join' || action === 'renew') {
      const invite = sign(request, 'invite', registrar)
      assert(verifyMembershipInvitation(request, invite, {
        registryId: current.terms.group, rosterHash: current.rosterHash, pubkey, registrar: pub(registrar), action,
      }, now))
      signatures.push(invite, sign(request, 'accept', pending.secret), sign(request, 'eligible', registrar))
    } else if (action === 'revoke') signatures.push(sign(request, 'revoke', registrar))
    else signatures.push(sign(request, 'appeal', pending.secret), sign(request, 'overturn', reviewer))
    const decision = { request, signatures, binding: action === 'join' || action === 'renew' ? place : undefined }
    if (action === 'join') {
      // Even a valid disposable-key signature cannot claim someone else's commitment.
      const copied = { ...place, ownership: alternative.ownership }
      await assert.rejects(run('desk', 'apply', { ...decision, binding: copied }), /refused/)
    }
    if (action === 'renew' || (action === 'join' && current.terms.revision > 1)) {
      await assert.rejects(run('desk', 'apply', { ...decision, binding: alternative }), /refused/)
    }
    await door('suspend', { until: current.terms.revision + 1 })
    const previous = pin()
    current = await run('desk', 'apply', decision)
    assert.deepEqual(await run('desk', 'current'), current)
    await assert.rejects(run('desk', 'apply', decision), /refused/)
    await assert.rejects(door('request', { session: randomId() }), /refused/)
    await door('update', pin())
    await assert.rejects(door('update', previous), /refused/)
  }

  await decide('join')
  async function pathRequest() {
    await assert.rejects(run('desk', 'path', { pubkey }), /refused/)
    // A challenge must reveal nothing about any key. A second caller
    // cannot replace the first caller's outstanding challenge.
    await assert.rejects(run('desk', 'path-challenge', { pubkey }), /refused/)
    const { digest, nonce } = await run('desk', 'path-challenge')
    assert.equal(digest, pin().policy.digest)
    const other = await run('desk', 'path-challenge')
    assert.equal(other.digest, digest)
    assert.notEqual(other.nonce, nonce)
    const hash = pathHash(digest, pubkey, nonce)
    const signed = (secret: string) => ({ pubkey, nonce, signature: bytesToHex(schnorr.sign(hash, hexToBytes(secret))) })
    await assert.rejects(run('desk', 'path', signed(freshSecret())), /refused/)
    return signed(pending.secret)
  }
  async function pathForGuest() {
    const signed = await pathRequest()
    const p = await run('desk', 'path', signed)
    await assert.rejects(run('desk', 'path', signed), /refused/)
    assert.deepEqual(p.terms, current.terms)
    const path = { leaf: BigInt(p.leaf), root: BigInt(p.terms.root), index: p.index, siblings: p.siblings.map(BigInt) }
    assert(new Group().leanIMT.verifyProof(path))
    return path
  }
  const expired = await pathRequest()
  now += 60
  await assert.rejects(run('desk', 'path', expired), /refused/)
  let path = await pathForGuest()
  const rounds: (Context & { proof: Presentation })[] = []
  async function attempt(holder: Identity) {
    const session = randomId()
    const { request, digest } = await door('request', { session })
    const { policy, roster } = pin()
    assert.equal(digest, policy.digest)
    const proof = await present(holder, path, roster, request)
    rounds.push({ request, policy, roster, now, proof })
    return { nonce: request.nonce, session, proof }
  }
  const first = await attempt(applicant)
  const second = await attempt(applicant)
  assert.notEqual(first.nonce, second.nonce)
  assert.equal(first.proof.signals[1], second.proof.signals[1])
  // The optional launcher takes a terminal number and exchanges JSON through
  // pipes. The default starts two local processes. No signing key is sent.
  const launcher = process.argv.indexOf('--terminals')
  async function submit(i: number, original: typeof first) {
    const { proof, ...context } = rounds[i]
    const command = launcher < 0 ? process.execPath : process.argv[launcher + 1]
    const args = launcher < 0 ? ['--import', 'tsx', join(here, 'terminal-cli.ts')] : [String(i)]
    const answer = await new Promise<string>((resolve, reject) => {
      const child = execFile(command, args, { timeout: 25000, maxBuffer: 8192 },
        (error, out) => error ? reject(new Error('Terminal failed')) : resolve(out))
      child.stdin!.end(JSON.stringify({ context, proof }))
    })
    const { platform, submission } = JSON.parse(answer)
    assert.deepEqual(submission, { nonce: original.nonce, proof: original.proof })
    console.log('Terminal', i + 1, platform, 'verified a fresh challenge')
    return { ...submission, session: original.session }
  }
  const checked = await Promise.all([submit(0, first), submit(1, second)])
  const results = await Promise.all(checked.map(value => door('admit', value)))
  assert.equal(results.filter(r => r.admitted).length, 1)
  const winner = results[0].admitted ? first : second
  assert.deepEqual(await door('status', { session: winner.session }), { recorded: true })
  await decide('renew')
  const restored = Identity.import(backup)
  assert.equal(restored.commitment, applicant.commitment)
  path = await pathForGuest()
  assert.deepEqual(await door('admit', await attempt(restored)), { admitted: false })
  const outstanding = randomId()
  const stale = await door('request', { session: outstanding })
  assert.equal(stale.digest, pin().policy.digest)
  for (const action of ['revoke', 'appeal'] as const) {
    await decide(action)
    const fresh = await door('request', { session: outstanding })
    assert.notEqual(fresh.request.nonce, stale.request.nonce)
    assert.equal(fresh.digest, pin().policy.digest)
    await assert.rejects(run('desk', 'path', await pathRequest()), /refused/)
    assert.deepEqual(await door('admit', await attempt(restored)), { admitted: false })
  }
  await decide('join')
  path = await pathForGuest()
  assert.deepEqual(await door('admit', await attempt(restored)), { admitted: false })
  for (const [role, forbidden] of [
    ['issuer', [pubkey, place.commitment, policy.challenge]], ['registrar', [ticket, pending.blinded, place.commitment]],
    ['desk', [ticket, pending.blinded, first.proof.signals[1]]], ['door', [pubkey, ticket, place.commitment, first.session]],
  ] as const) {
    const bytes = readFileSync(join(folder, role, 'state.sqlite'))
    for (const value of [...forbidden, pending.secret, backup]) assert(!bytes.includes(value))
  }
  now = expiresAt
  await door('purge')
  current = await run('desk', 'advance', { expiresAt: now + 600 })
  name = 'next'
  await door('init', pin())
  const nextRequest = await run('desk', 'request', { pubkey, action: 'renew' })
  await assert.rejects(run('desk', 'apply', { request: nextRequest, binding: alternative, signatures: [
    sign(nextRequest, 'invite', registrar), sign(nextRequest, 'accept', pending.secret), sign(nextRequest, 'eligible', registrar),
  ] }), /refused/)
  path = await pathForGuest()
  assert.deepEqual(await door('admit', await attempt(restored)), { admitted: true })
  now += 600
  await door('purge')
  await run('desk', 'purge')
  const result = replayJourney({ rounds })
  assert(Object.values(result).every(Boolean))
  if (process.argv.includes('--save-fixture')) writeFileSync(join(here, 'journey.json'), JSON.stringify({ rounds }, null, 2) + '\n')
  console.log(JSON.stringify(result))
}

const dir = mkdtempSync(join(here, 'node_modules/.walk-'))
try { await walk(dir) } catch (error) { console.error(error); process.exitCode = 1 }
finally { rmSync(dir, { recursive: true, force: true }) }
process.exit(process.exitCode ?? 0)
