import { checkCount, close } from './scale/check.js'
import fixture from './scale/fixture.json' with { type: 'json' }
export { checkCount } from './scale/check.js'

/** This reproducible, all-present fixture measures verification alone.
 * The expected digests are part of the lab, never learned from a sender. */
export function runScale() {
  const { policy, packets } = fixture
  const start = performance.now()
  const accepted = checkCount(policy, packets)
  const checkMs = Math.round(performance.now() - start)
  const bytes = packets.map(p => new TextEncoder().encode(p).length)
  const duplicate = packets.slice()
  duplicate[1] = duplicate[0]
  const altered = packets.slice()
  const rows = JSON.parse(altered[0])
  rows[0][1] = rows[1][1]
  altered[0] = JSON.stringify(rows)
  return {
    accepted, checkMs, chunks: packets.length, largestBytes: Math.max(...bytes),
    totalBytes: bytes.reduce((a, b) => a + b, 0),
    missingRejected: checkCount(policy, packets.slice(1)) === undefined,
    duplicateRejected: checkCount({ ...policy, close: close(duplicate) }, duplicate) === undefined,
    alteredRejected: checkCount({ ...policy, close: close(altered) }, altered) === undefined,
    priorRoundRejected: checkCount({ ...policy, round: '0'.repeat(64) }, packets) === undefined,
    budgetRejected: checkCount({ ...policy, maxChecks: policy.size - 1 }, packets) === undefined,
  }
}
