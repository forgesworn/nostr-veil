import { Group } from '@semaphore-protocol/group'
import { Identity } from '@semaphore-protocol/identity'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js'
import { strict as assert } from 'node:assert'
import { writeFileSync } from 'node:fs'
import { checkPresentation, rosterHash } from './verify.js'
import { present } from './prove.js'

async function rehearse() {
  const now = 1_800_000_000
  const request = { room: 'reading-room', nonce: bytesToHex(randomBytes(32)), issuedAt: now, expiresAt: now + 60 }
  const holder = new Identity()
  const removed = new Identity()
  const members = [holder.commitment, ...Array.from({ length: 2047 }, () => new Identity().commitment)]
  const tree = new Group([...members, removed.commitment])
  const formerPath = tree.generateMerkleProof(0)
  const revokedPath = tree.generateMerkleProof(members.length)
  tree.removeMember(members.length)
  assert.equal(tree.indexOf(removed.commitment), -1)
  const currentPath = tree.generateMerkleProof(0)
  const terms = {
    group: 'example-club', revision: 2, size: members.length, root: tree.root.toString(),
    opensAt: now - 60, expiresAt: now + 3600,
  }
  const stewards = [schnorr.keygen(), schnorr.keygen()]
  const digest = rosterHash(terms)
  const policy = { digest: bytesToHex(digest), approvers: stewards.map(k => bytesToHex(k.publicKey)) }
  const roster = { ...terms, signatures: stewards.map(k => bytesToHex(schnorr.sign(digest, k.secretKey))) }
  const context = { policy, roster, request, now }
  const late = new Identity()
  tree.addMember(late.commitment)
  const laterPath = tree.generateMerkleProof(tree.indexOf(late.commitment))
  // All four provers get the exact same current request, including the
  // expected roster digest. Only one has a path under the approved root.
  const member = await present(holder, currentPath, roster, request)
  const obsolete = await present(holder, formerPath, roster, request)
  const revoked = await present(removed, revokedPath, roster, request)
  const extra = await present(late, laterPath, roster, request)
  const spent = new Set<string>()
  assert(checkPresentation(context, member, spent))
  assert(!checkPresentation(context, member, spent))
  for (const other of [extra, revoked, obsolete]) assert(!checkPresentation(context, other, new Set()))
  const fresh = { ...request, nonce: bytesToHex(randomBytes(32)) }
  const repeat = await present(holder, currentPath, roster, fresh)
  assert(checkPresentation({ ...context, request: fresh }, repeat, new Set()))
  assert(!checkPresentation({ ...context, request: fresh }, repeat, spent))
  if (process.argv.includes('--save-fixture')) {
    const sample = { ...context, member, obsolete, revoked, extra }
    writeFileSync(new URL('./fixture.json', import.meta.url), JSON.stringify(sample, null, 2) + '\n')
  }
  console.log('Verified five proofs with two readers. Admitted one of 2,048 members. Refused a removed member, an obsolete roster, a late addition and a repeated admission.')
}

// snarkjs keeps its worker pool open after the last proof.
await rehearse().then(() => process.exit(0), error => { console.error(error); process.exit(1) })
