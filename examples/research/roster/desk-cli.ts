import { privateCommand } from '../private-command.js'
import { desk } from './desk.js'

try {
  const [command, directory] = process.argv.slice(2)
  if (process.argv.length !== 4 || !directory) throw new Error('Expected command and private directory')
  const result = await privateCommand(command, directory, (db, input) => desk(db, command, input))
  process.stdout.write(JSON.stringify(result) + '\n')
} catch {
  process.stderr.write('Private steward command refused\n')
  process.exitCode = 1
}
