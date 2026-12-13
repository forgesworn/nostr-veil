// Synthetic, offline file exchange only. Only key prints a raw public key.
import { runCommand } from './store.js'

try {
  const result = await runCommand(process.argv.slice(2))
  console.log(process.argv[2] === 'key' ? result : JSON.stringify(result))
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Command failed')
  process.exitCode = 1
}
