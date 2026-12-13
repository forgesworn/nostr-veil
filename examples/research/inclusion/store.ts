// Node-only rehearsal. Each process acts for one party, with no network access.
import { lstatSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  buildAdvisoryMotion, contributeEventAssertion, createAdvisoryVote, createTrustCircle, signEvent,
  type AdvisoryVote, type Contribution, type RecordedAdvisoryBallot, type SignedEvent,
} from 'nostr-veil'
import {
  openCollector, receiptMatches, reviewClose, sealIntake, validateClosePolicy, type ClosePolicy, type Observation, type Receipt, type Seal,
} from '../inclusion.js'

interface Brief extends ClosePolicy {
  motion: SignedEvent
  organiser: string
  members: string[]
}

type State = { brief: Brief, lastTime: number } & (
  | { role: 'collector', snapshot: string, seal?: Seal }
  | { role: 'witness', log: Observation[] }
)

const newSecret = () => bytesToHex(schnorr.utils.randomSecretKey())
const publicKey = (secret: string) => bytesToHex(schnorr.getPublicKey(hexToBytes(secret)))
function privateFile(dir: string, path: string) {
  const folder = lstatSync(dir)
  const file = lstatSync(path)
  if (!folder.isDirectory() || !file.isFile() || file.nlink !== 1 ||
    [folder, file].some(s => (s.mode & 0o077) || (process.getuid && process.getuid() !== s.uid))) {
    throw new Error('Private operator directory and files required')
  }
  return path
}

const secretAt = (dir: string) => readFileSync(privateFile(dir, join(dir, 'secret.key')), 'utf8')
const database = (dir: string) => join(dir, 'state.sqlite')

function read<T>(file: string, maxBytes = 128 * 1024): T {
  const stat = statSync(file)
  if (!stat.isFile() || stat.size > maxBytes) throw new Error('Expected a small JSON file')
  return JSON.parse(readFileSync(file, 'utf8'))
}

function createKey(dir: string) {
  mkdirSync(dir, { mode: 0o700 })
  const secret = newSecret()
  writeFileSync(join(dir, 'secret.key'), secret, { flag: 'wx', mode: 0o600 })
  return publicKey(secret)
}

function openVote(brief: Brief) {
  if (!Array.isArray(brief.members) || brief.members.length !== 4 || brief.collectors.includes(brief.organiser)) {
    throw new Error('Expected four synthetic voters and separate operators')
  }
  const vote = createAdvisoryVote(brief.motion, createTrustCircle(brief.members), brief.organiser)
  validateClosePolicy(vote, brief)
  return vote
}

// Make disposable ballots, never the collectors' keys. The organiser and voters
// share this synthetic fixture generator solely for convenience.
function prepare(dir: string, [first, second, duration, appeals]: string[], now: number) {
  if (![duration, appeals].every(value => /^[1-9][0-9]{0,5}$/.test(value))) throw new Error('Expected durations in seconds')
  const organiser = createKey(dir)
  const voters = Array.from({ length: 4 }, newSecret)
  const members = voters.map(publicKey)
  const circle = createTrustCircle(members)
  const closesAt = now + Number(duration)
  const motion = signEvent(buildAdvisoryMotion({
    roundId: 'inclusion', question: 'Open an hour earlier?', circleId: circle.circleId, quorum: 2, opensAt: now, closesAt,
  }), secretAt(dir))
  const brief: Brief = { motion, members, organiser, collectors: [first, second], appealUntil: closesAt + Number(appeals) }
  openVote(brief)
  const save = (name: string, value: unknown) =>
    writeFileSync(join(dir, name + '.json'), JSON.stringify(value), { flag: 'wx', mode: 0o600 })
  save('brief', brief)
  const cast = (i: number, rank: number) => contributeEventAssertion(circle, motion.id, { rank },
    voters[i], circle.members.indexOf(members[i]), { proofVersion: 'v2' })
  voters.forEach((_, i) => save('ballot-' + (i + 1), cast(i, i === 1 ? 0 : 1)))
  save('conflict', cast(0, 0))
  return { motionId: motion.id, closesAt, appealUntil: brief.appealUntil }
}

async function initialise(dir: string, brief: Brief, witness: boolean, now: number) {
  const vote = openVote(brief)
  let state: State
  if (witness) {
    mkdirSync(dir, { mode: 0o700 })
    state = { role: 'witness', brief, lastTime: now, log: [] }
  } else {
    const secret = secretAt(dir)
    if (!brief.collectors.includes(publicKey(secret))) throw new Error('Unappointed collector')
    const box = await openCollector(vote, secret)
    state = { role: 'collector', brief, lastTime: now, snapshot: box.snapshot() }
  }
  // Explicit initialisation only. Never replace an existing store on restart.
  writeFileSync(database(dir), '', { flag: 'wx', mode: 0o600 })
  const db = new DatabaseSync(database(dir))
  try {
    db.exec('CREATE TABLE state(id INTEGER PRIMARY KEY CHECK(id = 1), data TEXT NOT NULL)')
    db.prepare('INSERT INTO state VALUES(1, ?)').run(JSON.stringify(state))
  } finally {
    db.close()
  }
  return { role: state.role, motionId: vote.motionId }
}

function publish(dir: string, records: RecordedAdvisoryBallot[], now: number) {
  const brief = read<Brief>(join(dir, 'brief.json'))
  const vote = openVote(brief)
  const secret = secretAt(dir)
  if (publicKey(secret) !== brief.organiser || now < vote.closesAt || now >= brief.appealUntil) {
    throw new Error('Cannot publish tally')
  }
  // Choose the agreed close second so retrying the same set preserves its ID.
  return signEvent(vote.buildTally(records, vote.closesAt), secret)
}

async function check(file: string, [collector, ballot, receipt]: string[]) {
  const brief = read<Brief>(file)
  const vote = openVote(brief)
  if (!brief.collectors.includes(collector)
    || !await receiptMatches(vote, collector, read<Receipt>(receipt), read<Contribution>(ballot, 16 * 1024))) {
    throw new Error('Invalid acknowledgement')
  }
  return true
}

async function update(state: State, vote: AdvisoryVote, dir: string, action: string, args: string[], now: number) {
  const { brief } = state
  if (state.role === 'witness') {
    if (action === 'record') {
      const [type, path] = args
      if (!['seal', 'tally', 'appeal'].includes(type)) throw new Error('Unknown evidence type')
      const item = { type, value: read(path), seenAt: now } as Observation
      state.log.push(item)
    } else if (action !== 'decision') throw new Error('Expected a witness command')
    const { decision, log } = reviewClose(vote, brief, state.log, now)
    // At most eight distinct receipts, two seals and one closing event can
    // agree in this four-member rehearsal. Leave room for contrary evidence.
    if (log.length > 32) throw new Error('Witness log full')
    state.log = log
    const tally = log.find(item => item.type === 'tally')
    return { decision, eventId: decision === 'accepted' ? tally?.value.id : undefined }
  }

  const secret = secretAt(dir)
  const box = await openCollector(vote, secret, state.snapshot)
  switch (action) {
    case 'submit': {
      const receipt = await box.submit(read<Contribution>(args[0], 16 * 1024), now)
      state.snapshot = box.snapshot()
      return receipt
    }
    case 'recover': {
      const ballot = read<Contribution>(args[0], 16 * 1024)
      const receipt = box.intake().receipts.find(r => r.keyImage === ballot.keyImage)
      if (!receipt || !await receiptMatches(vote, publicKey(secret), receipt, ballot)) throw new Error('No matching receipt')
      return receipt
    }
    case 'seal':
      state.seal ??= sealIntake(vote, brief, secret, box.intake(), now)
      return state.seal
    case 'records':
      if (!state.seal) throw new Error('Seal intake first')
      return box.records()
    default:
      throw new Error('Expected a collector command')
  }
}

/** One command per process. File arguments carry private data, never private keys.
 * Only integration tests supply a clock. The CLI has no override for a deadline. */
export async function runCommand(argv: string[], clock = () => Math.floor(Date.now() / 1000)): Promise<unknown> {
  const [action, dir, ...args] = argv
  if (!dir) throw new Error('Expected a command and private directory')
  if (action === 'check') return check(dir, args)
  if (action === 'key') return createKey(dir)
  if (action === 'prepare') return prepare(dir, args, clock())
  if (action === 'watch' || action === 'pin') return initialise(dir, read(args[0]), action === 'watch', clock())
  if (action === 'publish') return publish(dir, read(args[0]), clock())

  const db = new DatabaseSync(privateFile(dir, database(dir)))
  try {
    // A single signed snapshot for this four-voter experiment. Serialise both
    // writers before checking time and uniqueness. Never acknowledge early.
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA synchronous = FULL; BEGIN IMMEDIATE')
    const row = db.prepare('SELECT data FROM state WHERE id = 1').get()
    if (typeof row?.data !== 'string') throw new Error('Missing state')
    const state = JSON.parse(row.data) as State
    const vote = openVote(state.brief)
    const now = clock()
    if (!Number.isSafeInteger(now) || now < state.lastTime) throw new Error('Clock moved backwards')
    const result = await update(state, vote, dir, action, args, now)
    state.lastTime = now
    db.prepare('UPDATE state SET data = ? WHERE id = 1').run(JSON.stringify(state))
    const end = clock()
    if (!Number.isSafeInteger(end) || end < now) throw new Error('Clock moved backwards')
    if (action === 'submit' && end >= vote.closesAt) throw new Error('vote-not-open')
    if (action === 'record' && end >= state.brief.appealUntil) throw new Error('Outside appeal window')
    db.exec('COMMIT')
    return result
  } finally {
    // Closing rolls back an interrupted transaction.
    db.close()
  }
}
