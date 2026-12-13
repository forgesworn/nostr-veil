import { Group } from '@semaphore-protocol/group'
import { Identity } from '@semaphore-protocol/identity'
import { groth16 } from 'snarkjs'
import { fileURLToPath } from 'node:url'
import { inputs, verifyMembershipProof, type Challenge, type Roster } from './verify.js'
import key from './semaphore-12.json' with { type: 'json' }

const circuit = fileURLToPath(new URL('./node_modules/@zk-kit/semaphore-artifacts/semaphore-12', import.meta.url))

/** The path is given only to the holder. The membership list stays with the stewards. */
export async function present(
  holder: Identity, path: ReturnType<Group['generateMerkleProof']>, roster: Roster, request: Challenge,
) {
  return proveStatement(holder, path, inputs(roster, request))
}

export async function proveStatement(
  holder: Identity, path: ReturnType<Group['generateMerkleProof']>, fields: { message: bigint, scope: bigint },
) {
  if (path.leaf !== holder.commitment || path.siblings.length > 12) throw new Error('Unexpected membership path')
  const siblings = path.siblings.slice()
  while (siblings.length < 12) siblings.push(0n)
  const { proof, publicSignals: signals } = await groth16.fullProve({
    secret: holder.secretScalar, merkleProofLength: path.siblings.length, merkleProofIndex: path.index,
    merkleProofSiblings: siblings, ...fields,
  }, circuit + '.wasm', circuit + '.zkey')
  const points: string[] = [
    ...proof.pi_a.slice(0, 2), ...proof.pi_b[0], ...proof.pi_b[1], ...proof.pi_c.slice(0, 2),
  ]
  if (signals[0] !== path.root.toString() || !await groth16.verify(key, signals, proof) ||
    !verifyMembershipProof({ points, signals })) throw new Error('Membership proof failed cross-check')
  return { points, signals: signals as string[] }
}
