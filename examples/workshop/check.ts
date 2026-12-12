// Run with tsx from a checkout after building nostr-veil.
import { readFileSync, statSync } from 'node:fs'
import { verifyWorkshop, type WorkshopPlan } from './verify.js'

function read(path: string): unknown {
  const file = statSync(path)
  if (!file.isFile() || file.size > 1024 * 1024) throw new Error('Expected a JSON file up to 1 MiB')
  return JSON.parse(readFileSync(path, 'utf8'))
}

const args = process.argv.slice(2)
if (args.length !== 2) {
  console.error('Usage: npx tsx examples/workshop/check.ts trusted-plan.json events.json')
  process.exitCode = 2
} else {
  try {
    const plan = read(args[0]) as WorkshopPlan
    const events = read(args[1])
    const result = verifyWorkshop(plan, events, Math.floor(Date.now() / 1000))
    console.log(JSON.stringify(result))
    if (result.decision !== 'approved') process.exitCode = 1
  } catch {
    console.error('Could not check the workshop. Supply two readable JSON files up to 1 MiB each.')
    process.exitCode = 2
  }
}
