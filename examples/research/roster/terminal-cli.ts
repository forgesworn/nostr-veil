// One synthetic session. The harness provides the terminal's trusted context
// alongside the proof. A real terminal must obtain the two independently.
import { forward } from './terminal.js'

async function preflight() {
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of process.stdin) {
    length += chunk.length
    if (length > 8192) throw new Error('Overlong input')
    chunks.push(chunk)
  }
  const { context, proof } = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const submission = forward(context, proof)
  process.stdout.write(JSON.stringify({ platform: process.platform, submission }) + '\n')
}
preflight().catch(() => { process.exitCode = 1 })
