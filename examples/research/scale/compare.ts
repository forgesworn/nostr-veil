import { verifyProof, verifySignedEvent } from 'nostr-veil'
import { circle, members, subject, firstPublisher, events, verifyShardedCount } from '../../use-cases/sharded-counts.js'
import { exampleNow, signScopedCount } from '../../use-cases/_shared.js'
import { createRound } from './generate.js'
import { checkCount } from './check.js'
import large from './fixture.json' with { type: 'json' }
import { checkPresentation } from '../roster/verify.js'
import membership from '../roster/fixture.json' with { type: 'json' }

function measure(name: string, records: string[], verify: () => boolean) {
  const bytes = records.map(x => new TextEncoder().encode(x).length)
  function timed() {
    const start = performance.now()
    if (!verify()) throw new Error('Verification failed for ' + name)
    return Math.round((performance.now() - start) * 10) / 10
  }
  return { name, bytes: bytes.reduce((a,b) => a+b), largest: Math.max(...bytes), firstMs: timed(), repeatMs: timed() }
}

// Synthetic, resident inputs. First and repeat calls exclude key generation,
// module initialisation, network and serialisation by the sender.
export function compare() {
  const single = signScopedCount(circle, subject, members.slice(0, 7), firstPublisher)
  const small = createRound(12, 7)
  return [
    measure('LSAG 7/12', [JSON.stringify(single)], () => {
      const result = verifyProof(single, {
        acceptedCircleIds: [circle.circleId], expectedKind: 30383, requireProofVersion: 'v2',
        requireAggregate: 'sum', contributionBounds: { rank: { min: 1, max: 1, integer: true, required: true } },
      })
      return verifySignedEvent(single) && result.valid && result.distinctSigners === 7
    }),
    measure('Sharded LSAG 7/12 (one repeated)', events.map(e => JSON.stringify(e)),
      () => verifyShardedCount(events, exampleNow)?.distinctSigners === 7),
    measure('Round keys 7/12', small.packets, () => checkCount(small.policy, small.packets) === 7),
    measure('One private admission / 2048', [JSON.stringify(membership.member)],
      () => checkPresentation(membership, membership.member, new Set())),
    measure('Round keys 2048/2048', large.packets, () => checkCount(large.policy, large.packets) === 2048),
  ]
}
