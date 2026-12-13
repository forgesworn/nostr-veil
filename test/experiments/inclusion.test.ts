import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  buildAdvisoryMotion, contributeEventAssertion, createAdvisoryVote, createTrustCircle,
  signEvent, validateAssertionStrict, type SignedEvent,
} from 'nostr-veil'
import {
  compareCollectors, openCollector, receiptMatches, reconcile, reviewClose, runInclusion, sealIntake,
  type ClosePolicy, type Seal,
} from '../../examples/research/inclusion.js'

function key(n: number) {
  const secret = n.toString(16).padStart(64, '0')
  return { secret, pubkey: bytesToHex(schnorr.getPublicKey(hexToBytes(secret))) }
}

const organiser = key(1)
const collector = key(2)
const secondCollector = key(6)
const members = [3, 4, 5].map(key)
const circle = createTrustCircle(members.map(member => member.pubkey))
function round(roundId = 'first') {
  const motion = signEvent(buildAdvisoryMotion({
    roundId, question: 'Open earlier?', circleId: circle.circleId, quorum: 2, opensAt: 10, closesAt: 20,
  }), organiser.secret)
  return createAdvisoryVote(motion, circle, organiser.pubkey)
}
const vote = round()
function ballot(index: number, rank: number, motionId = vote.motionId) {
  const { pubkey, secret } = members[index]
  return contributeEventAssertion(circle, motionId, { rank }, secret, circle.members.indexOf(pubkey), { proofVersion: 'v2' })
}

async function fixture() {
  const box = await openCollector(vote, collector.secret)
  const receipts = [await box.submit(ballot(0, 1), 11), await box.submit(ballot(1, 0), 12)]
  const tally = signEvent(vote.buildTally(box.records(), 20), organiser.secret)
  return { box, receipts, tally }
}

describe('experimental advisory inclusion', () => {
  it('finds omission and same-total substitution across three valid NIP-85 results', async () => {
    const expected = { kind: 30383, metric: 'rank', value: 2, turnout: 3, ayes: 2, noes: 1 }
    expect(await runInclusion()).toEqual({
      receipts: 3, retryMatched: true, conflictRejected: true,
      collectors: { agreedAfterRestore: true, shared: 2, onlyFirst: 1, onlySecond: 1 },
      decisions: {
        complete: 'accepted', omitted: 'ballot-mismatch', substituted: 'ballot-mismatch',
        split: 'collector-disagreement', fork: 'forked-close', pending: 'appeals-open', appealed: 'receipt-conflict',
      },
      complete: { ...expected, matched: 3, missing: 0, unwitnessed: 0 },
      omitted: { ...expected, value: 1, turnout: 2, ayes: 1, matched: 2, missing: 1, unwitnessed: 0 },
      substituted: { ...expected, matched: 2, missing: 1, unwitnessed: 1 },
    })
  })

  it('binds the exact acceptance times, motion, collector appointments and deadline into a seal', async () => {
    const { box } = await fixture()
    const policy: ClosePolicy = { collectors: [collector.pubkey, secondCollector.pubkey], appealUntil: 30 }
    const seal = sealIntake(vote, policy, collector.secret, box.intake(), 20)
    const review = (value: Seal, agreement = policy, motion = vote) =>
      reviewClose(motion, agreement, [{ type: 'seal', value, seenAt: 21 }], 30)
    expect(review(seal).decision).toBe('incomplete')
    expect(() => review(seal, { ...policy, appealUntil: 31 })).toThrow('Invalid seal')
    expect(() => review(seal, { ...policy, collectors: [collector.pubkey, key(7).pubkey] })).toThrow('Invalid seal')
    expect(() => review(seal, policy, round('another'))).toThrow()
    const later = await openCollector(vote, collector.secret)
    for (const record of box.records()) await later.submit(record.contribution, 19)
    // Same image and commitment pairs, each receipt still correctly signed.
    expect(() => review({ ...seal, intake: later.intake() })).toThrow('Invalid seal')
    expect(() => sealIntake(vote, policy, collector.secret, box.intake(), 30)).toThrow('Cannot seal intake')
  })

  it('compares restored intake despite different keys, times, order and repeated receipt delivery', async () => {
    const { box } = await fixture()
    const second = await openCollector(vote, secondCollector.secret)
    const [aye, no] = box.records()
    await second.submit(no.contribution, 14)
    await second.submit(aye.contribution, 15)
    const restored = await openCollector(vote, secondCollector.secret, second.snapshot())
    const first = box.intake()
    const other = restored.intake()
    expect(other.receipts[1].signature).not.toBe(first.receipts[0].signature)
    expect(other.receipts[1].receivedAt).not.toBe(first.receipts[0].receivedAt)
    other.receipts.reverse()
    other.receipts.push(await restored.submit(aye.contribution, 16))
    expect(compareCollectors(vote, collector.pubkey, secondCollector.pubkey, first, other))
      .toEqual({ shared: 2, onlyFirst: 0, onlySecond: 0 })
    await restored.submit(ballot(2, 1), 17)
    expect(compareCollectors(vote, collector.pubkey, secondCollector.pubkey, first, restored.intake()))
      .toEqual({ shared: 2, onlyFirst: 0, onlySecond: 1 })
    expect(compareCollectors(vote, secondCollector.pubkey, collector.pubkey, restored.intake(), first))
      .toEqual({ shared: 2, onlyFirst: 1, onlySecond: 0 })
  })

  it('treats conflicting choices under the same image as different contributions across collectors', async () => {
    const { box } = await fixture()
    const other = await openCollector(vote, secondCollector.secret)
    await other.submit(ballot(0, 0), 15)
    await other.submit(box.records()[1].contribution, 16)
    expect(compareCollectors(vote, collector.pubkey, secondCollector.pubkey, box.intake(), other.intake()))
      .toEqual({ shared: 1, onlyFirst: 1, onlySecond: 1 })
  })

  it('refuses collector confusion, foreign or edited receipts, unsigned truncation and a foreign motion', async () => {
    const { box } = await fixture()
    const other = await openCollector(vote, secondCollector.secret)
    await other.submit(box.records()[0].contribution, 15)
    const first = box.intake()
    const second = other.intake()
    const foreign = round('other')
    const outside = await openCollector(foreign, secondCollector.secret)
    const receipt = await outside.submit(ballot(0, 1, foreign.motionId), 15)
    const check = (candidate: typeof second) => compareCollectors(vote, collector.pubkey, secondCollector.pubkey, first, candidate)
    expect(() => compareCollectors(vote, collector.pubkey, collector.pubkey, first, first)).toThrow()
    expect(() => check(first)).toThrow()
    expect(() => check(outside.intake())).toThrow()
    expect(() => check({ ...second, signature: first.signature })).toThrow()
    expect(() => check({ ...second, receipts: [] })).toThrow()
    for (const bad of [first.receipts[0], receipt, { ...second.receipts[0], receivedAt: 17 }]) {
      expect(() => check({ ...second, receipts: [bad] })).toThrow('Invalid receipt')
    }
  })

  it('recovers a lost reply after a serialised restart, with no second acceptance', async () => {
    const box = await openCollector(vote, collector.secret)
    const input = ballot(0, 1)
    const [a, b] = await Promise.all([box.submit(input, 10), box.submit(input, 11)])
    expect(a).toEqual(b)
    const restarted = await openCollector(vote, collector.secret, box.snapshot())
    expect(await restarted.submit(input, 19)).toEqual(a)
    expect(restarted.records()).toHaveLength(1)
    expect(await receiptMatches(vote, collector.pubkey, a, input)).toBe(true)
    expect(await receiptMatches(vote, collector.pubkey, a, ballot(0, 0))).toBe(false)
    await expect(restarted.submit(ballot(0, 0), 19)).rejects.toThrow('Conflicting ballot')
    await expect(restarted.submit(ballot(2, 1), 20)).rejects.toThrow('vote-not-open')
    await expect(restarted.submit(ballot(2, 2), 19)).rejects.toThrow('invalid-ballot')
    await expect(restarted.submit(ballot(2, 1, round('other').motionId), 19)).rejects.toThrow('invalid-ballot')
    expect(restarted.records()).toHaveLength(1)
  })

  it('refuses changed state or restoration under another collector or motion', async () => {
    const { box } = await fixture()
    const snapshot = box.snapshot()
    expect(snapshot).not.toContain(collector.secret)
    await expect(openCollector(vote, organiser.secret, snapshot)).rejects.toThrow()
    await expect(openCollector(round('other'), collector.secret, snapshot)).rejects.toThrow()
    const edited = JSON.parse(snapshot)
    edited.entries.pop()
    await expect(openCollector(vote, collector.secret, JSON.stringify(edited))).rejects.toThrow()
    await expect(openCollector(vote, collector.secret, snapshot.slice(0, -5))).rejects.toThrow()
  })

  it('requires separately retained evidence to notice a rollback to an older authentic snapshot', async () => {
    const { box, receipts } = await fixture()
    const earlier = box.snapshot()
    const later = await box.submit(ballot(2, 1), 15)
    const restored = await openCollector(vote, collector.secret, earlier)
    const tally = signEvent(vote.buildTally(restored.records(), 20), organiser.secret)
    expect(reconcile(vote, collector.pubkey, receipts, tally, 20).missing).toBe(0)
    expect(reconcile(vote, collector.pubkey, [...receipts, later], tally, 20).missing).toBe(1)
  })

  it('compares proof fields independently of ballot order or JSON property order', async () => {
    const { receipts, tally } = await fixture()
    const tags = tally.tags.map(tag => {
      if (tag[0] !== 'veil-sig') return tag
      const fields = Object.entries(JSON.parse(tag[1])).reverse()
      return [tag[0], JSON.stringify(Object.fromEntries(fields)), tag[2]]
    })
    const reordered = signEvent({ ...tally, tags }, organiser.secret)
    expect(reconcile(vote, collector.pubkey, receipts.reverse(), reordered, 20).matched).toBe(2)
  })

  it('counts repeated evidence once and reports gaps in witness coverage', async () => {
    const { receipts: [a], tally } = await fixture()
    expect(validateAssertionStrict(tally).valid).toBe(true)
    expect(tally.tags).toContainEqual(['d', vote.motionId])
    expect(tally.tags).toContainEqual(['e', vote.motionId])
    expect(tally.tags).toContainEqual(['rank', '1'])
    expect(JSON.stringify(tally)).not.toContain(a.signature)
    expect(reconcile(vote, collector.pubkey, [a, a], tally, 20)).toMatchObject({
      matched: 1, missing: 0, unwitnessed: 1,
    })
    expect(reconcile(vote, collector.pubkey, [], tally, 20)).toMatchObject({
      matched: 0, missing: 0, unwitnessed: 2,
    })
  })

  it('matches the signed contribution even when a different ballot reuses the same image', async () => {
    const { receipts, tally } = await fixture()
    const other = await openCollector(vote, collector.secret)
    const conflicting = await other.submit(ballot(0, 0), 11)
    expect(conflicting.keyImage).toBe(receipts[0].keyImage)
    expect(reconcile(vote, collector.pubkey, [conflicting], tally, 20)).toMatchObject({
      matched: 0, missing: 1, unwitnessed: 2,
    })
    expect(() => reconcile(vote, collector.pubkey, [...receipts, conflicting], tally, 20))
      .toThrow('Conflicting receipts')
  })

  it('refuses invalid evidence and unauthorised or altered results before comparing sets', async () => {
    const { receipts, tally } = await fixture()
    const [a] = receipts
    const other = await openCollector(round('second'), collector.secret)
    const foreign = await other.submit(ballot(0, 1, round('second').motionId), 11)
    for (const invalid of [foreign, { ...a, receivedAt: 12 }, { ...a, commitment: receipts[1].commitment },
      { ...a, keyImage: receipts[1].keyImage }, { ...a, signature: '00'.repeat(64) }]) {
      expect(() => reconcile(vote, collector.pubkey, [invalid], tally, 20)).toThrow('Invalid receipt')
    }
    expect(() => reconcile(vote, organiser.pubkey, receipts, tally, 20)).toThrow('Invalid receipt')
    const changed = (name: string, replacement: string) => signEvent({
      ...tally, tags: tally.tags.map(tag => tag[0] === name ? [name, replacement] : tag),
    }, organiser.secret)
    const check = (event: SignedEvent) => reconcile(vote, collector.pubkey, receipts, event, 20)
    for (const invalid of [signEvent(tally, collector.secret), { ...tally, content: 'changed' },
      changed('rank', '2'), changed('e', '0'.repeat(64)), changed('d', '0'.repeat(64)),
      changed('veil-agg', 'max'), signEvent({ ...tally, kind: 30384 }, organiser.secret)]) {
      expect(() => check(invalid)).toThrow()
    }
  })
})
