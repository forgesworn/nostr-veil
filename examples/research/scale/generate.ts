import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, randomBytes } from '@noble/hashes/utils.js'
import { chunkSize, close, digest, message } from './check.js'

export function createRound(size: number, turnout = size) {
  if (!Number.isSafeInteger(size) || size < 1 || size > 4096 ||
    !Number.isSafeInteger(turnout) || turnout < 0 || turnout > size) throw new Error('Invalid round size')
  const round = bytesToHex(randomBytes(32))
  const members = Array.from({ length: size }, () => {
    const { secretKey, publicKey } = schnorr.keygen()
    return { pub: bytesToHex(publicKey), secretKey }
  }).sort((a, b) => a.pub < b.pub ? -1 : 1)
  const roster = digest('roster', members.map(k => k.pub))
  const rows = members.map(({ pub, secretKey }, i) => [
    pub, i < turnout ? bytesToHex(schnorr.sign(message(round, roster, pub), secretKey)) : null,
  ])
  const packets: string[] = []
  for (let i = 0; i < size; i += chunkSize) packets.push(JSON.stringify(rows.slice(i, i + chunkSize)))
  return { policy: { round, roster, size, close: close(packets), maxChecks: size }, packets, close }
}
