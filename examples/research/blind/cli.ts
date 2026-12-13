// Synthetic enrolment only. See docs/research/blind.md for the private channels.
import { privateCommand } from '../private-command.js'
import { run } from './desks.js'

async function main() {
  const [role, command, directory] = process.argv.slice(2)
  if (process.argv.length !== 5 || !directory || !['issuer', 'registrar', 'applicant'].includes(role)) {
    throw new Error('Invalid invocation')
  }
  return privateCommand(command, directory, (db, input) => run(db, role, command, input))
}

try {
  process.stdout.write(JSON.stringify(await main()) + '\n')
} catch {
  // Neither the input nor an exception quoting it belongs in the logs.
  process.stderr.write('Blind enrolment command refused\n')
  process.exitCode = 1
}
