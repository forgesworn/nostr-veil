// A participation count, never a secret ballot. The two digests come from
// the reader's independent agreement at enrolment and close respectively.
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'
import { sha256 } from '@noble/hashes/sha2.js'

export interface CountPolicy {
  round: string
  roster: string
  size: number
  close: string
  maxChecks: number
}
export const chunkSize = 32
export const maxPacket = 8192
const key = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
export function digest(domain: string, ...parts: unknown[]) {
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify(['nostr-veil:research:count:v1', domain, ...parts]))))
}
export function close(packets: string[]) {
  return digest('close', packets.map(p => digest('packet', p)))
}
export function message(round: string, roster: string, pub: string) {
  return hexToBytes(digest('participate', round, roster, pub))
}

export function checkCount(policy: CountPolicy, packets: string[]): number | undefined {
  try {
    const { round, roster, size, maxChecks } = policy
    if (!key(round) || !key(roster) || !key(policy.close) || !Number.isSafeInteger(size) || size < 1 || size > 4096 ||
      !Number.isSafeInteger(maxChecks) || maxChecks < size ||
      !Array.isArray(packets) || packets.length !== Math.ceil(size / chunkSize)) return
    const keys: string[] = []
    const signatures: (string | null)[] = []
    for (const packet of packets) {
      if (typeof packet !== 'string' || packet.length > maxPacket || utf8ToBytes(packet).length > maxPacket) return
      const rows = JSON.parse(packet)
      if (!Array.isArray(rows) || rows.length !== Math.min(chunkSize, size - keys.length)) return
      for (const row of rows) {
        if (!Array.isArray(row) || row.length !== 2) return
        const [pub, sig] = row
        if (!key(pub) || pub <= (keys.at(-1) ?? '') ||
          (sig !== null && (typeof sig !== 'string' || !/^[0-9a-f]{128}$/.test(sig)))) return
        keys.push(pub)
        signatures.push(sig)
      }
      if (JSON.stringify(rows) !== packet) return
    }
    if (digest('roster', keys) !== roster || close(packets) !== policy.close) return
    let count = 0
    for (const [i, pub] of keys.entries()) {
      const sig = signatures[i]
      if (sig === null) {
        // Abstentions still have to be valid BIP-340 public keys.
        schnorr.Point.fromBytes(hexToBytes('02' + pub))
      } else {
        if (!schnorr.verify(hexToBytes(sig), message(round, roster, pub), hexToBytes(pub))) return
        count++
      }
    }
    return count
  } catch { return }
}
