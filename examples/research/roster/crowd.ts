// Reproducible workload, fresh synthetic participants. Never pass a real list.
import { Group } from '@semaphore-protocol/group'
import { Identity } from '@semaphore-protocol/identity'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js'
import { strict as assert } from 'node:assert'
import { writeFileSync } from 'node:fs'
import { rosterHash, type Presentation } from './verify.js'
import { proveStatement } from './prove.js'
import { checkAnonymousCount, closingHash, reserveCountOpening, packProofs } from '../scale/anonymous.js'

async function count() {
  const [mode, target] = process.argv.slice(2)
  if (!['sample', 'full'].includes(mode)) throw new Error('Choose sample or full')
  const start = performance.now()
  const size = 2048
  const holders = Array.from({ length: size }, () => new Identity())
  const group = new Group(holders.map(h => h.commitment))
  const terms = { group: 'workshop', revision: 1, root: String(group.root), size, opensAt: 1800000000, expiresAt: 1800003600 }
  const stewards = [schnorr.keygen(), schnorr.keygen()]
  const hash = rosterHash(terms)
  const policy = { digest: bytesToHex(hash), approvers: stewards.map(k => bytesToHex(k.publicKey)) }
  const roster = { ...terms, signatures: stewards.map(k => bytesToHex(schnorr.sign(hash, k.secretKey))) }
  const brief = { policy, roster, round: bytesToHex(randomBytes(32)), question: 'Please send us a written recap.' }
  const rounds = new Map<string, string>()
  const fields = reserveCountOpening(brief, rounds)
  assert.throws(() => reserveCountOpening({ ...brief, question: 'A second question?' }, rounds))
  const turnout = mode === 'sample' ? 9 : size
  const proofs: Presentation[] = []
  for (let i = 0; i < turnout; i++) {
    proofs.push(await proveStatement(holders[i], group.generateMerkleProof(i), fields))
    if (proofs.length % 128 === 0) console.error(proofs.length, 'cross-checked', Math.round((performance.now() - start) / 1000), 's')
  }
  const packets = packProofs(proofs)
  const opening = { ...brief, close: closingHash(brief, packets) }
  const generated = performance.now()
  assert.equal(checkAnonymousCount(opening, packets, turnout), turnout)
  const checked = performance.now()
  assert.equal(checkAnonymousCount(opening, packets.slice(0, -1), turnout), undefined)
  assert.equal(checkAnonymousCount(opening, packets, turnout - 1), undefined)
  const repeat = await proveStatement(holders[0], group.generateMerkleProof(0), fields)
  assert.notDeepEqual(repeat.points, proofs[0].points)
  assert.equal(repeat.signals[1], proofs[0].signals[1])
  const repeated = packProofs([...proofs.slice(0, -1), repeat])
  assert.equal(checkAnonymousCount({ ...opening, close: closingHash(opening, repeated) }, repeated, turnout), undefined)
  if (target) writeFileSync(target, JSON.stringify({ opening, packets }, null, 2) + '\n', { flag: 'wx' })
  console.log(JSON.stringify({ size, turnout, packets: packets.length, bytes: packets.reduce((n,p) => n + p.length, 0),
    largest: Math.max(...packets.map(p => p.length)), generateAndCheckMs: Math.round(generated - start),
    readMs: Math.round(checked - generated), maxRssKiB: process.resourceUsage().maxRSS, duplicateRefused: true }))
}

await count().then(() => process.exit(0), e => { console.error(e); process.exit(1) })
