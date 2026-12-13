import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { aggregateEventContributions, contributeEventAssertion, createTrustCircle, signEvent } from 'nostr-veil'
import { agreement, seal, ratingPlan, ratingReceipt, ratingReceiptMatches, readRating, checkReceipt } from '../../examples/research/inclusion/witness.js'

const secret = () => bytesToHex(schnorr.utils.randomSecretKey())
const pub = (s: string) => bytesToHex(schnorr.getPublicKey(hexToBytes(s)))
function example() {
  const publisher = secret()
  const witnesses = [secret(), secret()]
  const people = [secret(), secret(), secret(), secret()]
  const circle = createTrustCircle(people.map(pub))
  const subject = secret()
  const plan = ratingPlan(circle, subject, pub(publisher), witnesses.map(pub), 10, 20, 30)
  const ratings = [65, 78, 91, 91].map((rank, i) => contributeEventAssertion(circle, subject, { rank },
    people[i], circle.members.indexOf(pub(people[i])), { proofVersion: 'v2' }))
  const receipts = ratings.map((r, i) => ratingReceipt(plan, publisher, r, 10 + i))
  const close = (indices: number[]) => {
    const records = indices.map(i => ratings[i])
    return signEvent({ ...aggregateEventContributions(circle, subject, records, { proofVersion: 'v2' }), created_at: 30 }, publisher)
  }
  const seen = receipts.slice(0, 3)
  const seals = witnesses.map(key => seal(plan, seen, key, 30))
  return { circle, plan, subject, publisher, witnesses, ratings, receipts, seen, seals, close }
}

describe('two witnesses to accepted ratings', () => {
  it('lets a member verify a private receipt without the collector secret', () => {
    const { plan, ratings, receipts } = example()
    expect(ratingReceiptMatches(plan, ratings[2], receipts[2])).toBe(true)
    expect(ratingReceiptMatches(plan, ratings[3], receipts[2])).toBe(false)
    expect(ratingReceiptMatches(plan, ratings[2], { ...receipts[2], receivedAt: 15 })).toBe(false)
  })
  it('blocks a missing, additional or substituted contribution even when the median is unchanged', () => {
    const { plan, circle, seen, seals, close } = example()
    expect(readRating(plan, circle, seen, seals, close([2, 1, 0]), 30)).toBe(78)
    for (const records of [[0, 1], [0, 1, 3], [0, 1, 2, 3]]) {
      expect(() => readRating(plan, circle, seen, seals, close(records), 30)).toThrow()
    }
  })
  it('binds the window, subject, distinct witnesses and exact signed set through the appeal deadline', () => {
    const { plan, circle, subject, seen, seals, witnesses, receipts, close, publisher, ratings } = example()
    const [a, b] = seals
    const other = seal(plan, receipts.slice(1), witnesses[1], 30)
    expect(agreement(plan, [...seen].reverse(), [b, a], 30)).toBe(a.commitment)
    expect(() => agreement(plan, seen, seals, 29)).toThrow()
    expect(() => seal(plan, seen, witnesses[0], 29)).toThrow()
    expect(() => seal(plan, [seen[0], ...seen], witnesses[0], 30)).toThrow()
    expect(() => seal(plan, seen, publisher, 30)).toThrow()
    expect(() => ratingReceipt(plan, publisher, ratings[0], 20)).toThrow()
    expect(() => ratingReceipt({ ...plan, subject: secret() }, publisher, ratings[0], 10)).toThrow()
    expect(() => checkReceipt(plan, { ...seen[0], receivedAt: 12 })).toThrow()
    for (const wrong of [[a, a], [a, other], [b], [a, { ...b, signature: a.signature }]]) {
      expect(() => readRating(plan, circle, seen, wrong, close([0, 1, 2]), 31)).toThrow()
    }
    for (const change of [{ subject: secret() }, { appealsUntil: 31 }, { collector: pub(secret()) }]) {
      expect(() => agreement({ ...plan, ...change }, seen, seals, 32)).toThrow()
    }
    expect(() => ratingPlan(circle, subject, pub(publisher), [pub(witnesses[0]), circle.members[0]], 10, 20, 30)).toThrow()
  })
})
