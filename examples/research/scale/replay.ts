// Headless Node / Node.js Mobile runner. Only use synthetic files produced by crowd.ts.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { replayJourney } from '../journey.js'
import sample from '../roster/journey.json' with { type: 'json' }
import { checkAnonymousCount, closingHash } from './anonymous.js'

const [file, expected] = process.argv.slice(2)
const bytes = readFileSync(file)
const hash = createHash('sha256').update(bytes).digest('hex')
assert.equal(hash, expected)
const { opening, packets } = JSON.parse(bytes.toString())
const now = () => Math.round(performance.now())
const first = now()
const journey = replayJourney(sample)
assert(Object.values(journey).every(Boolean))
const started = now()
console.log(JSON.stringify({ platform: process.platform, node: process.version, hash, journey, journeyMs: started - first }))
assert.equal(checkAnonymousCount(opening, packets.slice(1), 2048), undefined)
assert.equal(checkAnonymousCount(opening, packets, 2047), undefined)
const repeated = packets.slice()
repeated[1] = packets[0]
assert.equal(checkAnonymousCount({ ...opening, close: closingHash(opening, repeated) }, repeated, 2048), undefined)
const results = []
for (let pass = 1; pass <= 2; pass++) {
  const start = now()
  const count = checkAnonymousCount(opening, packets, 2048)
  const ms = now() - start
  assert.equal(count, 2048)
  results.push({ pass, count, ms, maxRssKiB: process.resourceUsage().maxRSS })
  console.log(JSON.stringify(results.at(-1)))
}
