// Offline process rehearsal with synthetic inputs only. See docs/research/confidential.md.
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { cast, electionId, openBox, readTally, votingPlan, type ConfidentialElection, type Receipt } from '../confidential.js'
import { agreement, planId, type Plan, type Seal } from '../inclusion/witness.js'
import { clock, initialise, transact } from './store.js'

function read<T>(file: string): T {
  const info = lstatSync(file)
  if (!info.isFile() || info.size > 128 * 1024) throw new Error('Expected a small JSON file')
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new Error('Invalid JSON file')
  }
}

// A disposable organiser generates voters. The only trustee material this
// process receives is two public keys. Tests may request a second, forked view.
function prepare(dir: string, a: string, b: string, seconds: string, fork: boolean) {
  if (!/^[1-9][0-9]{0,3}$/.test(seconds)) throw new Error('Expected a duration in seconds')
  const fresh = () => bytesToHex(schnorr.utils.randomSecretKey())
  const publicKey = (secret: string) => bytesToHex(schnorr.getPublicKey(hexToBytes(secret)))
  const voters = Array.from({ length: 4 }, fresh)
  const collector = fresh()
  const opensAt = clock()
  const election: ConfidentialElection = {
    round: 'reading-room', question: 'Open the reading room on Sunday?', opensAt, closesAt: opensAt + Number(seconds),
    voters: voters.map(publicKey), collector: publicKey(collector), trustees: [read(a), read(b)],
  }
  const id = electionId(election)
  const ballots = voters.slice(0, fork ? 4 : 3).map((secret, i) => cast(election, secret, i === 1 ? 0 : 1))
  mkdirSync(dir, { mode: 0o700 })
  const save = (name: string, value: unknown) =>
    writeFileSync(join(dir, name + '.json'), JSON.stringify(value), { mode: 0o600, flag: 'wx' })
  function intake(prefix: string, start: number) {
    const box = openBox(election, collector)
    const receipts = ballots.slice(start, start + 3).map(ballot => box.submit(ballot, clock()))
    if (clock() >= election.closesAt) throw new Error('Too little time for fixture')
    save(prefix + 'ballots', box.ballots())
    save(prefix + 'receipts', receipts)
  }
  intake('', 0)
  if (fork) intake('other-', 1)
  save('brief', election)
  return { electionId: id, closesAt: election.closesAt }
}

function run([command, path, ...args]: string[]) {
  if (path) {
    if (command === 'key' && args.length === 0) return initialise(path)
    if (command === 'prepare' && (args.length === 3 || (args.length === 4 && args[3] === '--fork'))) {
      return prepare(path, args[0], args[1], args[2], args[3] === '--fork')
    }
    if (command === 'verify-observed' && args.length === 4) {
      const { election, plan } = read<{ election: ConfidentialElection, plan: Plan }>(path)
      const { receipts, seals } = read<{ receipts: Receipt[], seals: Seal[] }>(args[0])
      const now = clock()
      if (planId(plan) !== planId(votingPlan(election, plan.witnesses, plan.appealsUntil))) throw new Error('Wrong witness plan')
      agreement(plan, receipts, seals, now)
      return readTally(election, read(args[1]), receipts, [read(args[2]), read(args[3])], now)
    }
    if (command === 'verify' && args.length === 4) {
      return readTally(read(path), read(args[1]), read(args[0]), [read(args[2]), read(args[3])], clock())
    }
    if (args.length === 1) {
      if (command === 'pin-observed') {
        const { election, plan } = read<{ election: ConfidentialElection, plan: Plan }>(args[0])
        return transact(path, { action: command, election, plan })
      }
      if (command === 'agree') {
        const { receipts, seals } = read<{ receipts: Receipt[], seals: Seal[] }>(args[0])
        return transact(path, { action: command, receipts, seals })
      }
      if (command === 'pin') return transact(path, { action: command, election: read(args[0]) })
      if (command === 'witness') return transact(path, { action: command, receipts: read(args[0]) })
      if (command === 'release') return transact(path, { action: command, ballots: read(args[0]) })
    }
  }
  throw new Error('Expected key, prepare, pin, pin-observed, witness, agree, release, verify or verify-observed with documented arguments')
}

try {
  console.log(JSON.stringify(run(process.argv.slice(2))))
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Command failed')
  process.exitCode = 1
}
