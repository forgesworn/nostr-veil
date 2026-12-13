// One affirmative statement. An absent proof is an unknown, never a "no".
// The opening AND the closing digest must come from the reader's own agreement.
import { utf8ToBytes } from '@noble/hashes/utils.js'
import { approvedRoster, verifyMembershipProof, type Context, type Presentation } from '../roster/verify.js'
import { digest, maxPacket } from './check.js'

type Opening = Pick<Context, 'roster' | 'policy'> & { round: string, question: string }
const perPacket = 8
function statement({ question, round, policy }: Opening) {
  return digest('anonymous-statement', policy.digest, policy.approvers, round, question)
}

/** Holders retain the agreed statement per round across requests. */
export function reserveCountOpening(opening: Opening, rounds: Map<string, string>) {
  const { roster, policy, round, question } = opening
  if (typeof round !== 'string' || !/^[0-9a-f]{64}$/.test(round) ||
    typeof question !== 'string' || !question.trim() || question.length > 512 ||
    !approvedRoster(policy, roster)) throw new Error('Invalid opening')
  const key = digest('anonymous-round', roster.group, round)
  const agreed = statement(opening)
  if (rounds.has(key) && rounds.get(key) !== agreed) throw new Error('A different statement is already reserved')
  rounds.set(key, agreed)
  return countInputs(opening)
}

function countInputs(opening: Opening) {
  const reduce = (hash: string) => BigInt('0x' + hash) >> 8n
  return {
    scope: reduce(digest('anonymous-round', opening.roster.group, opening.round)),
    message: reduce(statement(opening)),
  }
}

export function closingHash(opening: Opening, packets: string[]) {
  return digest('anonymous-close', statement(opening), packets.map(p => digest('anonymous-packet', p)))
}

export function packProofs(proofs: Presentation[]) {
  // Do not transmit the registration or arrival order.
  const sorted = [...proofs].sort((a, b) => a.signals[1] < b.signals[1] ? -1 : a.signals[1] > b.signals[1] ? 1 : 0)
  const packets: string[] = []
  for (let i = 0; i < sorted.length; i += perPacket) packets.push(JSON.stringify(sorted.slice(i, i + perPacket)))
  return packets
}

export function checkAnonymousCount(opening: Opening & { close: string }, packets: string[], maxChecks: number) {
  try {
    const { roster, policy, round, question, close } = opening
    if (typeof round !== 'string' || !/^[0-9a-f]{64}$/.test(round) ||
      typeof question !== 'string' || !question.trim() || question.length > 512 ||
      !Number.isSafeInteger(maxChecks) || maxChecks < 1 || !approvedRoster(policy, roster) ||
      !Array.isArray(packets) || !packets.length || packets.length > Math.ceil(Math.min(roster.size, maxChecks) / perPacket)) return
    const proofs: Presentation[] = []
    let previous = ''
    const { message, scope } = countInputs(opening)
    for (const [i, text] of packets.entries()) {
      if (typeof text !== 'string' || text.length > maxPacket || utf8ToBytes(text).length > maxPacket) return
      const rows = JSON.parse(text)
      if (!Array.isArray(rows) || !rows.length || rows.length > perPacket ||
        (i !== packets.length - 1 && rows.length !== perPacket)) return
      for (const { points, signals } of rows) {
        if (!Array.isArray(signals) || signals[0] !== roster.root || typeof signals[1] !== 'string' ||
          signals[1] <= previous || signals[2] !== String(message) || signals[3] !== String(scope)) return
        previous = signals[1]
        proofs.push({ points, signals })
      }
      if (JSON.stringify(proofs.slice(-rows.length)) !== text) return
    }
    if (proofs.length > roster.size || proofs.length > maxChecks || closingHash(opening, packets) !== close) return
    if (proofs.every(verifyMembershipProof)) return proofs.length
  } catch { return }
}
