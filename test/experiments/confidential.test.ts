import { describe, expect, it } from 'vitest'
import { lsagSign, lsagVerify } from '@forgesworn/ring-sig'
import { schnorr, secp256k1 } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js'
import vector from '../../examples/research/confidential/example.json'
import { agreement } from '../../examples/research/inclusion/witness.js'
import {
  cast, createTrustee, electionId, openBox, readTally, receiptMatches, runConfidential, votingPlan,
  type ConfidentialElection, type EncryptedBallot, type Share,
} from '../../examples/research/confidential.js'

const { BASE, ZERO, fromHex } = secp256k1.Point
const key = (n: number) => n.toString(16).padStart(64, '0')
const pub = (secret: string) => bytesToHex(schnorr.getPublicKey(hexToBytes(secret)))
const voters = [1, 2, 3, 4].map(key)
const collector = key(5)
const hash = (...parts: unknown[]) => bytesToHex(sha256(utf8ToBytes(
  JSON.stringify(['nostr-veil:research:confidential:v1', ...parts]),
)))
const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))

function setup() {
  const a = createTrustee()
  const b = createTrustee()
  const election: ConfidentialElection = {
    round: 'december', question: 'Open the reading room on Sunday?', opensAt: 10, closesAt: 20,
    voters: voters.map(pub), collector: pub(collector), trustees: [a.key, b.key],
  }
  return { election, a, b, box: openBox(election, collector) }
}

function fixture(choices: (0 | 1)[] = [1, 0, 1]) {
  const roles = setup()
  const ballots = choices.map((choice, i) => cast(roles.election, voters[i], choice))
  const receipts = ballots.map((ballot, i) => roles.box.submit(ballot, 10 + i))
  return { ...roles, ballots, receipts }
}

// Reconstruct the LSAG statement separately. Invalid ciphertext tests must pass
// eligibility in their own right, otherwise a broken choice proof could go unseen.
function signAs(election: ConfidentialElection, ballot: EncryptedBallot, secret: string) {
  const ring = [...election.voters].sort()
  const id = electionId(election)
  const { image, pad, data, proof } = ballot
  const message = hash('eligible', id, image, pad, data, proof)
  const sig = lsagSign(message, ring, ring.indexOf(pub(secret)), secret, id)
  expect(sig.keyImage).toBe(image)
  expect(lsagVerify(sig)).toBe(true)
  return { ...ballot, c0: sig.c0, responses: sig.responses }
}

describe('experimental confidential binary tally', () => {
  it('reads the shared Ruby vector and refuses extra fields, mixed case, early release and invalid Unicode', () => {
    function verify(v: typeof vector, now = 30) {
      const plan = votingPlan(v.election, v.plan.witnesses, v.plan.appealsUntil)
      agreement(plan, v.receipts, v.seals, now)
      return readTally(v.election, v.ballots as EncryptedBallot[], v.receipts, v.shares as Share[], now)
    }
    expect(verify(vector)).toEqual(vector.result)
    expect(() => verify(vector, 29)).toThrow()
    for (const change of [
      (v: typeof vector) => v.election, v => v.election.trustees[0], v => v.ballots[0],
      v => v.receipts[0], v => v.seals[0], v => v.shares[0],
    ] as ((record: typeof vector) => object)[]) {
      const v = copy(vector)
      Object.assign(change(v), { extra: 1 })
      expect(() => verify(v)).toThrow()
    }
    const changed = copy(vector)
    changed.ballots[0].image = changed.ballots[0].image.toUpperCase()
    expect(() => verify(changed)).toThrow()
    const duplicate = copy(vector)
    duplicate.ballots[1].image = changed.ballots[0].image
    expect(() => verify(duplicate)).toThrow()
    expect(() => electionId({ ...vector.election, question: String.fromCharCode(0xd800) })).toThrow()
  })

  it('returns only the expected counts and outcomes from the browser exercise', () => {
    expect(runConfidential()).toEqual({
      eligible: 4, turnout: 3, ayes: 2, noes: 1, threshold: 2, trustees: 2, verified: true,
      singleShareRejected: true, earlyReleaseRejected: true, replayRejected: true,
      omissionRejected: true, invalidChoiceRejected: true, splitRejected: true, witnesses: 2,
    })
  })

  const cases: { bits: (0 | 1)[] }[] = [{ bits: [1, 0, 1] }, { bits: [0, 0, 0] }, { bits: [1, 1, 1, 1] }]
  it.each(cases)('recounts $bits from serialised public inputs', ({ bits }) => {
    const { election, ballots, receipts, a, b } = fixture(bits)
    const first = a.release(election, ballots, receipts, 20)
    const second = b.release(copy(election), copy(ballots).reverse(), copy(receipts), 21)
    const ayes = bits.filter(Boolean).length
    const count = readTally(copy(election), copy(ballots), copy(receipts).reverse(), copy([second, first]), 22)
    expect(count).toEqual({ turnout: bits.length, ayes, noes: bits.length - ayes })

    const data = ballots.reduce((sum, vote) => sum.add(fromHex(vote.data)), ZERO)
    const result = BASE.multiplyUnsafe(BigInt(ayes))
    expect(data.subtract(fromHex(first.factor)).equals(result)).toBe(false)
    expect(data.subtract(fromHex(second.factor)).equals(result)).toBe(false)
    expect(data.subtract(fromHex(first.factor)).subtract(fromHex(second.factor)).equals(result)).toBe(true)
  })

  it('rebuilds the documented choice and share challenges separately from the proof implementation', () => {
    const { election, ballots, receipts, a } = fixture()
    const { round, question, opensAt, closesAt, voters, collector, trustees } = election
    const circle = bytesToHex(sha256(utf8ToBytes([...voters].sort().join(':'))))
    const E = hash('election', round, question, opensAt, closesAt, circle, collector, trustees.map(t => t.point))
    expect(electionId(election)).toBe(E)
    const scalar = (hex: string) => BigInt('0x' + hex)
    const q = secp256k1.Point.Fn.ORDER
    const K = trustees.reduce((sum, t) => sum.add(fromHex(t.point)), ZERO)
    let A = ZERO
    let B = ZERO
    for (const { image, pad, data, proof } of ballots) {
      const R = fromHex(pad)
      const C = fromHex(data)
      A = A.add(R)
      B = B.add(C)
      const [c0, z0, c1, z1] = proof.map(scalar)
      const challenge = hash('choice', E, image, pad, data,
        BASE.multiplyUnsafe(z0).add(R.multiplyUnsafe(c0)).toHex(),
        K.multiplyUnsafe(z0).add(C.multiplyUnsafe(c0)).toHex(),
        BASE.multiplyUnsafe(z1).add(R.multiplyUnsafe(c1)).toHex(),
        K.multiplyUnsafe(z1).add(C.subtract(BASE).multiplyUnsafe(c1)).toHex(),
      )
      expect((c0 + c1) % q).toBe(scalar(challenge) % q)
    }
    const witnessed = receipts.map(r => hash('receipt', E, r.id, r.receivedAt)).sort()
    const close = hash('close', E, witnessed, A.toHex(), B.toHex())
    const { trustee, factor, proof } = a.release(election, ballots, receipts, 20)
    const [c, z] = proof.map(scalar)
    const challenge = hash('share', close, trustee, A.toHex(), factor,
      BASE.multiplyUnsafe(z).add(fromHex(trustee).multiplyUnsafe(c)).toHex(),
      A.multiplyUnsafe(z).add(fromHex(factor).multiplyUnsafe(c)).toHex(),
    )
    expect(c).toBe(scalar(challenge) % q)
  })

  it('uses both trustee contributions to mask each choice, checked with known synthetic scalars', () => {
    const { election } = setup()
    const scalars = [11, 12]
    election.trustees = scalars.map(x => {
      const point = BASE.multiply(BigInt(x)).toHex()
      const possession = bytesToHex(schnorr.sign(hexToBytes(hash('trustee', point)), hexToBytes(key(x))))
      return { point, possession }
    })
    for (const bit of [0, 1] as const) {
      const vote = cast(election, voters[0], bit)
      const data = fromHex(vote.data)
      const [a, b] = scalars.map(x => fromHex(vote.pad).multiply(BigInt(x)))
      for (const mask of [a, b]) {
        const partial = data.subtract(mask)
        expect(partial.is0() || partial.equals(BASE)).toBe(false)
      }
      expect(data.subtract(a).subtract(b).equals(bit === 1 ? BASE : ZERO)).toBe(true)
    }
  })

  it('checks the ring, collector, trustee possession, independent keys and brief', () => {
    const { election, a, b } = setup()
    expect(() => cast(election, key(6), 0)).toThrow(/eligible/)
    expect(() => cast(election, voters[0], 2 as 1)).toThrow(/binary/)
    expect(() => openBox(election, voters[0])).toThrow(/collector/)
    expect(() => electionId({ ...election, trustees: [a.key, a.key] })).toThrow(/distinct/)
    expect(() => electionId({ ...election, trustees: [{ ...a.key, possession: b.key.possession }, b.key] }))
      .toThrow(/possession/)
    expect(() => electionId({ ...election, collector: a.key.point.slice(2) })).toThrow(/distinct/)
    expect(() => electionId({ ...election, voters: Array(17).fill(pub(key(1))) })).toThrow(/roster/)
    expect(() => electionId({ ...election, closesAt: NaN })).toThrow(/window/)
    const ballot = cast(election, voters[0], 0)
    for (const change of [
      { round: 'next' }, { question: 'Other?' }, { closesAt: 21 },
      { voters: voters.slice(0, 3).map(pub) }, { trustees: [a.key, createTrustee().key] },
    ]) {
      const foreign = { ...election, ...change }
      expect(() => openBox(foreign, collector).submit(ballot, 10)).toThrow()
    }
  })

  it('rejects an encryption of two and a copied proof even with a fresh, valid LSAG', () => {
    const { election, box } = setup()
    const yes = cast(election, voters[0], 1)
    const two = { ...yes, data: fromHex(yes.data).add(BASE).toHex() }
    expect(() => box.submit(signAs(election, two, voters[0]), 10)).toThrow(/choice proof/)
    const other = cast(election, voters[1], 1)
    expect(() => box.submit(signAs(election, { ...yes, image: other.image }, voters[1]), 10)).toThrow(/choice proof/)
    expect(() => box.submit({ ...yes, c0: key(1) }, 10)).toThrow(/eligibility/)
    expect(() => box.submit({ ...yes, data: fromHex(yes.data).toHex(false) }, 10)).toThrow()
    expect(() => box.submit({ ...yes, image: yes.image.toUpperCase() }, 10)).toThrow()
    expect(() => box.submit({ ...yes, secret: 'leak' } as EncryptedBallot, 10)).toThrow()
    const extra = copy(yes)
    Object.assign(extra.responses, { secret: 'leak' })
    expect(() => box.submit(extra, 10)).toThrow()
    const oversized = copy(yes)
    oversized.proof[0] = 'f'.repeat(64)
    expect(() => box.submit(oversized, 10)).toThrow()
    expect(box.ballots()).toEqual([])
  })

  it('limits acknowledgements to the open window, preserves exact retries and refuses a second choice', () => {
    const { election, box } = setup()
    const first = cast(election, voters[0], 1)
    const retry = cast(election, voters[0], 1)
    expect(retry.image).toBe(first.image)
    expect(retry.pad).not.toBe(first.pad)
    for (const now of [9, 20, NaN, 11.5]) expect(() => box.submit(first, now)).toThrow()
    const receipt = box.submit(first, 10)
    expect(box.submit(copy(first), 19)).toEqual(receipt)
    expect(() => box.submit(retry, 11)).toThrow(/replay/)
    expect(receiptMatches(election, first, receipt)).toBe(true)
    expect(receiptMatches(election, retry, receipt)).toBe(false)
    expect(receiptMatches(election, first, { ...receipt, receivedAt: 11 })).toBe(false)
    receipt.receivedAt = 18
    first.responses.length = 0
    expect(box.ballots()[0].responses).toHaveLength(4)
    expect(box.submit(box.ballots()[0], 19).receivedAt).toBe(10)
  })

  it('checks separately witnessed receipts, turnout and uniqueness before either trustee releases a share', () => {
    const { election, ballots, receipts, a, b } = fixture()
    const release = (bs = ballots, rs = receipts, now = 20) => a.release(election, bs, rs, now)
    expect(() => release(ballots, receipts, 19)).toThrow(/close/)
    expect(() => release(ballots, receipts, NaN)).toThrow()
    expect(() => release(ballots.slice(1), receipts.slice(1))).toThrow(/turnout/)
    expect(() => release(ballots.slice(1))).toThrow(/inclusion/)
    expect(() => release([ballots[0], ballots[0], ballots[2]])).toThrow(/replay/)
    expect(() => release(ballots, [receipts[0], receipts[0], receipts[2]])).toThrow(/inclusion/)
    const extra = cast(election, voters[3], 1)
    const other = openBox(election, collector).submit(extra, 12)
    const changed = [extra, ...ballots.slice(1)]
    const witnesses = [other, ...receipts.slice(1)]
    expect(() => release(changed)).toThrow(/inclusion/)
    const malformed = copy(receipts)
    malformed[0].receivedAt = 10n as unknown as number
    expect(() => release(ballots, malformed)).toThrow(/receipt/)
    const share = release()
    expect(release([...ballots].reverse())).toEqual(share)
    expect(() => release(changed, witnesses)).toThrow(/already/)
    expect(() => createTrustee().release(election, ballots, receipts, 20)).toThrow(/trustee/)
    const shares = [share, b.release(election, ballots, receipts, 20)]
    expect(() => readTally(election, changed, witnesses, shares, 20)).toThrow(/share/)
    expect(() => readTally(election, ballots, witnesses, shares, 20)).toThrow(/inclusion/)
    expect(() => readTally(election, ballots, receipts, shares, 19)).toThrow(/close/)
  })

  it('binds both shares to the witnessed close even if the ciphertext sum stays unchanged', () => {
    const { election, ballots, receipts, a, b } = fixture()
    const reissued = [...receipts]
    reissued[0] = openBox(election, collector).submit(ballots[0], 18)
    expect(receiptMatches(election, ballots[0], reissued[0])).toBe(true)
    const shares = [a.release(election, ballots, receipts, 20), b.release(election, ballots, reissued, 20)]
    for (const set of [receipts, reissued]) {
      expect(() => readTally(election, ballots, set, shares, 20)).toThrow(/share proof/)
    }
  })

  it('requires two distinct, valid shares over the agreed aggregate', () => {
    const { election, ballots, receipts, a, b } = fixture()
    const first = a.release(election, ballots, receipts, 20)
    const second = b.release(election, ballots, receipts, 20)
    const read = (...shares: typeof first[]) => readTally(election, ballots, receipts, shares, 20)
    expect(() => read(first)).toThrow(/shares/)
    expect(() => read(first, first)).toThrow(/share/)
    expect(() => read(first, second, first)).toThrow(/shares/)
    expect(() => read(first, { ...second, factor: first.factor })).toThrow(/share/)
    expect(() => read(first, { ...second, proof: first.proof })).toThrow(/share/)
    expect(() => read(first, { ...second, trustee: createTrustee().key.point })).toThrow(/share/)
  })
})
