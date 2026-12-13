// Synthetic enrolment only. See docs/research/blind.md for the private channels.
import { lstatSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { run } from './desks.js'

async function readInput() {
  if (process.stdin.isTTY) return {}
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of process.stdin) {
    size += chunk.length
    if (size > 16_384) throw new Error('Input too large')
    chunks.push(chunk)
  }
  return size === 0 ? {} : JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

async function main() {
  process.umask(0o077)
  const [role, command, directory] = process.argv.slice(2)
  if (process.argv.length !== 5 || !directory || !['issuer', 'registrar', 'applicant'].includes(role)) {
    throw new Error('Invalid invocation')
  }
  const input = await readInput()
  const file = join(directory, 'state.sqlite')
  if (command === 'init') mkdirSync(directory, { mode: 0o700 })
  const dir = lstatSync(directory)
  if (!dir.isDirectory() || (dir.mode & 0o077) || (process.getuid && dir.uid !== process.getuid())) throw new Error('Private directory required')
  if (command !== 'init') {
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o077) || (process.getuid && stat.uid !== process.getuid())) throw new Error('Private database required')
  }

  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA busy_timeout = 10000; PRAGMA synchronous = FULL; PRAGMA secure_delete = ON')
    // One command per process. The writer lock serialises both desks even
    // while WebCrypto yields. Closing without commit rolls back on failure.
    db.exec('BEGIN IMMEDIATE')
    const result = await run(db, role, command, input)
    db.exec('COMMIT')
    return result
  } finally {
    db.close()
  }
}

try {
  process.stdout.write(JSON.stringify(await main()) + '\n')
} catch {
  // Neither the input nor an exception quoting it belongs in the logs.
  process.stderr.write('Blind enrolment command refused\n')
  process.exitCode = 1
}
