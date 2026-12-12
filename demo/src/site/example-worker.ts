import { verifyProof, verifyFederation, type EventTemplate } from 'nostr-veil'
import type { UseCaseResult } from '../../../examples/use-cases/_shared.js'

// The same modules run in npm run test:use-cases. Load only the chosen recipe.
// Each new worker gets a fresh module cache and discards all example keys on exit.
const recipes = import.meta.glob<{ result: UseCaseResult }>([
  '../../../examples/use-cases/*.ts', '!../../../examples/use-cases/_*.ts',
])

function metric(event: EventTemplate) {
  const tag = event.tags.find(t => t[0] === 'rank')
    ?? event.tags.find(t => ['reaction_cnt', 'reports_cnt_recd'].includes(t[0]))
  if (!tag || !Number.isFinite(Number(tag[1]))) throw new Error('Missing example metric')
  return tag
}

export interface Run {
  events: EventTemplate[]
  changed: EventTemplate[]
  rejected: boolean
  keys: number
  signatures: number
  members: number
  method: 'median' | 'sum'
  values: string[]
  edited: string
}

async function run(slug: string): Promise<Run> {
  const load = recipes[`../../../examples/use-cases/${slug}.ts`]
  if (!load) throw new Error('Unknown example')
  const { result } = await load()
  if (!result.proof.valid || result.slug !== slug) throw new Error('Example failed')
  const events = 'events' in result ? result.events : [result.assertion]
  const method = events[0].tags.find(t => t[0] === 'veil-agg')?.[1]
  if (method !== 'median' && method !== 'sum') throw new Error('Unexpected aggregate')
  const options = { requireAggregate: method, requireProofVersion: 'v2' } as const
  const verify = (items: EventTemplate[]) => items.length > 1
    ? verifyFederation(items, options).valid
    : verifyProof(items[0], options).valid
  if (!verify(events)) throw new Error('Cannot repeat verification')
  const changed = structuredClone(events)
  const field = metric(changed[0])
  field[1] = String(Number(field[1]) === 100 ? 99 : Number(field[1]) + 1)
  const members = new Set(events.flatMap(e => e.tags.find(t => t[0] === 'veil-ring')!.slice(1)))
  return {
    events, changed, rejected: !verify(changed), keys: result.proof.distinctSigners,
    signatures: events.reduce((n, e) => n + e.tags.filter(t => t[0] === 'veil-sig').length, 0),
    members: members.size, method, values: events.map(e => metric(e)[1]), edited: field[1],
  }
}

self.onmessage = ({ data }: MessageEvent<string>) => {
  void run(data).then(value => self.postMessage(value)).catch(() => self.postMessage(null))
}
