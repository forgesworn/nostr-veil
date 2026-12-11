// Optional local sizing run. Deliberately outside the normal test suite.
// Run from the repository root with node --import tsx test/experiments/measure.ts
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { contributeEventAssertion, createTrustCircle } from '../../src/index.js'
import { supportRound } from './support-round.js'

const opens = 1_800_000_000
for (const [size, target] of [[8, 3], [16, 4], [25, 25], [50, 16]]) {
  const keys = Array.from({ length: size }, () => schnorr.utils.randomSecretKey())
  const roster = keys.map(key => bytesToHex(schnorr.getPublicKey(key)))
  const circle = createTrustCircle(roster)
  const round = supportRound({
    statement: 'I support this request.', nonce: crypto.randomUUID(), target, circle,
    opens, closes: opens + 120, publisher: bytesToHex(schnorr.utils.randomSecretKey()),
  })
  let result
  for (let i = 0; i < target; i++) {
    const contribution = contributeEventAssertion(
      circle, round.request.id, { rank: 1 }, bytesToHex(keys[i]), circle.members.indexOf(roster[i]),
    )
    result = round.offer(contribution, opens + 1)
  }
  if (!result) throw new Error('Expected a proof at threshold')
  const wire = JSON.stringify(result)
  const start = performance.now()
  if (round.confirmed(JSON.parse(wire), opens + 2) !== target) throw new Error('Unexpected count')
  const readerMs = Math.round(performance.now() - start)
  console.log({ size, target, bytes: new TextEncoder().encode(wire).length, readerMs })
}
