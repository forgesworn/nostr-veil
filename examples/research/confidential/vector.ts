// Synthetic public transcript for readers in other languages. No secrets.
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { cast, createTrustee, openBox, readTally, votingPlan } from '../confidential.js'
import { agreement, seal } from '../inclusion/witness.js'

const key = () => {
  const { secretKey, publicKey } = schnorr.keygen()
  return { secret: bytesToHex(secretKey), pub: bytesToHex(publicKey) }
}
const trustees = [createTrustee(), createTrustee()]
const observers = [key(), key()]
const people = [key(), key(), key(), key()]
const collector = key()
const election = {
  question: 'Café “Étoile”\nOpen on Sunday? 📚', round: 'reading-room', opensAt: 10, closesAt: 20,
  voters: people.map(p => p.pub), collector: collector.pub, trustees: trustees.map(t => t.key),
}
const plan = votingPlan(election, observers.map(p => p.pub), 30)
const box = openBox(election, collector.secret)
const ballots = ([1, 0, 1] as const).map((answer, i) => cast(election, people[i].secret, answer))
const receipts = ballots.map((b, i) => box.submit(b, 10 + i))
const seals = observers.map(w => seal(plan, receipts, w.secret, 30))
agreement(plan, receipts, seals, 30)
const shares = trustees.map(t => t.release(election, ballots, receipts, 30))
const result = readTally(election, ballots, receipts, shares, 30)
console.log(JSON.stringify({ election, plan, ballots, receipts, seals, shares, result }, null, 2))
