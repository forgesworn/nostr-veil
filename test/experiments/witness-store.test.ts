import { execFile } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { cast, readTally, receiptMatches, votingPlan } from '../../examples/research/confidential.js'
import { contributeEventAssertion, createTrustCircle } from 'nostr-veil'
import { agreement, ratingPlan, ratingReceipt, readRating } from '../../examples/research/inclusion/witness.js'

let root: string
let now: number
const caller = (role: string, command: string, input: unknown = {}, args: string[] = [], path = join(root, role)) => {
  const trustee = role.startsWith('trustee')
  const script = trustee ? 'confidential/cli' : 'inclusion/observer-cli'
  const params = trustee ? [command, path, ...args] : [role.split('-')[0], command, join(root, role)]
  return new Promise<any>((resolve, reject) => {
    const child = execFile(process.execPath, ['--import', 'tsx', '--import', 'data:text/javascript,Date.now=()=>' + now * 1000,
      'examples/research/' + script + '.ts', ...params], { timeout: 18000 }, (error, out) => {
      if (error) return reject(error)
      try { resolve(JSON.parse(out)) } catch (error) { reject(error) }
    })
    child.stdin!.end(JSON.stringify(input))
  })
}

function save(name: string, data: unknown) {
  const file = join(root, name)
  writeFileSync(file, JSON.stringify(data), { mode: 0o600 })
  return file
}

describe.skipIf(!isBuiltin('node:sqlite'))('confidential receipt reconciliation', () => {
  beforeEach(() => { root = mkdtempSync(join(process.cwd(), 'node_modules/.observer-')); now = 9 })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('keeps individual ratings out of the witness messages, retries the exact final event and retires all stores', async () => {
    const observers = ['witness-a', 'witness-b']
    const witnesses = await Promise.all(observers.map(role => caller(role, 'init')))
    const collector = await caller('collector', 'init')
    const secrets = Array.from({ length: 3 }, () => bytesToHex(schnorr.utils.randomSecretKey()))
    const keys = secrets.map(s => bytesToHex(schnorr.getPublicKey(hexToBytes(s))))
    const circle = createTrustCircle(keys)
    const plan = ratingPlan(circle, 'e'.repeat(64), collector, witnesses, 10, 20, 30)
    await caller('collector', 'pin', { plan })
    await Promise.all(observers.map(role => caller(role, 'pin', plan)))
    now = 10
    const ratings = [65, 78, 91].map((rank, i) => contributeEventAssertion(circle, plan.subject, { rank },
      secrets[i], circle.members.indexOf(keys[i]), { proofVersion: 'v2' }))
    await expect(caller('collector', 'submit', { ...ratings[0], ticket: 'unwanted' })).rejects.toThrow()
    await expect(caller('collector', 'submit', { ...ratings[0], keyImage: ratings[1].keyImage })).rejects.toThrow()
    const receipts = await Promise.all(ratings.map(r => caller('collector', 'submit', r)))
    for (const receipt of receipts) {
      expect(Object.keys(receipt).sort()).toEqual(['id', 'receivedAt', 'signature'])
      await Promise.all(observers.map(role => caller(role, 'record', receipt)))
    }
    now = 20
    const event = await caller('collector', 'close')
    await expect(caller('collector', 'purge')).rejects.toThrow()
    now = 30
    expect(await caller('collector', 'close')).toEqual(event)
    const seals = await Promise.all(observers.map(role => caller(role, 'seal')))
    expect(readRating(plan, circle, receipts, seals, event, now)).toBe(78)
    for (const role of [...observers, 'collector']) {
      expect(await caller(role, 'purge')).toEqual({ purged: true })
      await expect(caller(role, role === 'collector' ? 'close' : 'seal')).rejects.toThrow()
    }
  }, 90000)

  it.each(['contradictory time', 'overflow'])('persists a hold on %s and requires explicit retirement', async fault => {
    const key = () => bytesToHex(schnorr.utils.randomSecretKey())
    const pub = (secret: string) => bytesToHex(schnorr.getPublicKey(hexToBytes(secret)))
    const signers = [key(), key(), key()], collector = key()
    const circle = createTrustCircle(signers.map(pub))
    const witness = await caller('witness-a', 'init')
    const plan = ratingPlan(circle, 'e'.repeat(64), pub(collector), [witness, pub(key())], 10, 20, 30)
    await caller('witness-a', 'pin', plan)
    const sign = (signer: string, rank: number) => contributeEventAssertion(circle, plan.subject, { rank }, signer,
      circle.members.indexOf(pub(signer)), { proofVersion: 'v2' })
    const contributions = signers.map(s => sign(s, 74))
    const receipts = contributions.map(c => ratingReceipt(plan, collector, c, 10))
    const conflict = fault === 'overflow' ? sign(signers[0], 75) : contributions[0]
    now = 12
    for (const receipt of receipts) await caller('witness-a', 'record', receipt)
    expect(await caller('witness-a', 'record', ratingReceipt(plan, collector, conflict, 11))).toEqual({ held: true })
    await expect(caller('witness-a', 'record', receipts[0])).rejects.toThrow()
    await expect(caller('witness-a', 'purge', { retireHeld: true })).rejects.toThrow()
    now = 30
    await expect(caller('witness-a', 'seal')).rejects.toThrow()
    await expect(caller('witness-a', 'purge')).rejects.toThrow()
    expect(await caller('witness-a', 'purge', { retireHeld: true })).toEqual({ purged: true })
  }, 90000)

  it('withholds decryption until two separately pinned witnesses close the exact accepted set', async () => {
    const trustees = ['trustee-a', 'trustee-b']
    const observers = ['witness-a', 'witness-b']
    const keys = await Promise.all(trustees.map(role => caller(role, 'key')))
    const witnesses = await Promise.all(observers.map(role => caller(role, 'init')))
    const collector = await caller('collector', 'init')
    const voters = Array.from({ length: 4 }, () => bytesToHex(schnorr.utils.randomSecretKey()))
    const election = {
      collector, voters: voters.map(k => bytesToHex(schnorr.getPublicKey(hexToBytes(k)))),
      trustees: keys, round: 'workshop', question: 'Open on Sunday?', opensAt: 10, closesAt: 20,
    }
    const plan = votingPlan(election, witnesses, 30)
    const pinned = save('pinned', { election, plan })
    await Promise.all(trustees.map(role => caller(role, 'pin-observed', {}, [pinned])))
    await expect(caller(trustees[0], 'pin', {}, [save('plain', election)])).rejects.toThrow()
    await Promise.all(observers.map(role => caller(role, 'pin', plan)))
    await caller('collector', 'pin', { election, plan })
    now = 10
    const ballots = voters.map((key, i) => cast(election, key, i === 1 ? 0 : 1))
    const receipts = await Promise.all(ballots.slice(0, 3).map(ballot => caller('collector', 'submit', ballot)))
    expect(receipts.every((r, i) => receiptMatches(election, ballots[i], r))).toBe(true)
    expect(await caller('collector', 'submit', ballots[0])).toEqual(receipts[0])
    await expect(caller('collector', 'submit', cast(election, voters[0], 0))).rejects.toThrow()
    for (const [i, role] of observers.entries()) {
      await Promise.all(receipts.slice(0, 3 - i).map(r => caller(role, 'record', r)))
      await expect(caller(role, 'record', { ...receipts[0], id: receipts[1].id })).rejects.toThrow()
    }
    now = 20
    await expect(caller('collector', 'submit', ballots[3])).rejects.toThrow()
    expect(await caller('collector', 'recover', ballots[0])).toEqual(receipts[0])
    await expect(caller('witness-a', 'seal')).rejects.toThrow()
    await expect(caller('trustee-a', 'witness', {}, [save('unsealed', receipts)])).rejects.toThrow()
    await caller('witness-b', 'record', receipts[2]) // holder appeals with the missing receipt
    const closing = await caller('collector', 'close')
    expect(closing).toHaveLength(3)
    now = 30
    const seals = await Promise.all(observers.map(role => caller(role, 'seal')))
    expect(await caller('witness-a', 'seal')).toEqual(seals[0])
    expect(agreement(plan, receipts, seals, now)).toBe(seals[0].commitment)
    await expect(caller('witness-a', 'record', receipts[0])).rejects.toThrow()
    await expect(caller('trustee-a', 'agree', {}, [save('split', { receipts, seals: [seals[0], seals[0]] })])).rejects.toThrow()
    const records = save('agreement', { receipts, seals })
    await Promise.all(trustees.map(role => caller(role, 'agree', {}, [records])))
    await expect(caller('trustee-a', 'release', {}, [save('swap', ballots.slice(1))])).rejects.toThrow()
    const file = save('close', closing)
    const shares = await Promise.all(trustees.map(role => caller(role, 'release', {}, [file])))
    const expected = { turnout: 3, ayes: 2, noes: 1 }
    expect(readTally(election, closing, receipts, shares, now)).toEqual(expected)
    const paths = shares.map((share, i) => save('share-' + i, share))
    expect(await caller('trustee-reader', 'verify-observed', {}, [records, file, ...paths], pinned)).toEqual(expected)
    await expect(caller('trustee-reader', 'verify-observed', {}, [join(root, 'split'), file, ...paths], pinned)).rejects.toThrow()
    expect(await caller('trustee-a', 'release', {}, [file])).toEqual(shares[0])
    await expect(caller('trustee-b', 'witness', {}, [save('plain-receipts', receipts)])).rejects.toThrow()
  }, 90000)
})
