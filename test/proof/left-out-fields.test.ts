import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { lsagSign } from '@forgesworn/ring-sig'
import {
  aggregateContributions,
  aggregateEventContributions,
  assertionFilter,
  buildProviderDeclaration,
  computeEventId,
  contributeAssertion,
  contributeAssertionAsync,
  contributeEventAssertion,
  contributionBoundViolations,
  contributionBoundsProblem,
  createTrustCircle,
  describeNip85Kind,
  signEvent,
  verifySignedEvent,
  validateAssertion,
  verifyFederation,
  verifyProof,
} from '../../src/index.js'
import type { Contribution, LsagSigner } from '../../src/index.js'
import { outcome, outcomeAsync, outcomeWhileHeld, outcomeWhileHeldAsync, readsThroughPrototype } from '../held.js'

const keys = ['11', '22', '33'].map(byte => byte.repeat(32))
const members = keys.map(key => bytesToHex(schnorr.getPublicKey(hexToBytes(key))))
const circle = createTrustCircle(members)
const subject = 'dd'.repeat(32)
const eventId = 'ee'.repeat(32)
const indexOf = (i: number) => circle.members.indexOf(members[i])
const v1 = keys.map((key, i) => contributeAssertion(circle, subject, { rank: 40 + i }, key, indexOf(i)))
const v2 = keys.map((key, i) => contributeAssertion(circle, subject, { rank: 40 + i }, key, indexOf(i), { proofVersion: 'v2' }))
const typed = keys.map((key, i) => contributeEventAssertion(circle, eventId, { rank: 40 + i }, key, indexOf(i)))
const sound = aggregateContributions(circle, subject, v1)
const soundV2 = aggregateContributions(circle, subject, v2, { proofVersion: 'v2' })
const custom = (values: number[]): number => Math.max(...values)
const customEvent = aggregateContributions(circle, subject, v1, { aggregateFn: custom })
const overLimit = { ...sound, tags: [...sound.tags, ...Array.from({ length: 1_201 - sound.tags.length }, () => ['t', 'x'])] }
const memberSubject = members[0]
const aboutMember = aggregateContributions(circle, memberSubject, [1, 2].map(i => contributeAssertion(circle, memberSubject, { rank: 40 + i }, keys[i], indexOf(i))))
const other = createTrustCircle(['44', '55', '66'].map(byte => bytesToHex(schnorr.getPublicKey(hexToBytes(byte.repeat(32))))))

/** What a contribution signs, without the random parts of its ring signature */
const signed = (contribution: Contribution) => ({
  metrics: contribution.metrics,
  keyImage: contribution.keyImage,
  message: contribution.signature.message,
  electionId: contribution.signature.electionId,
  // Only a domain of its own: this is read while Object.prototype may hold one
  domain: Object.hasOwn(contribution.signature, 'domain') ? contribution.signature.domain : null,
})

/** A signer that answers with the signature fields alone, leaving its domain out */
const bareSigner = (key: string): LsagSigner => ({
  lsagSign: request => {
    const { keyImage, c0, responses, ring, message, electionId } = lsagSign(request.message, request.ring, request.signerIndex, key, request.electionId)
    return { keyImage, c0, responses, ring, message, electionId }
  },
})

type Row = [string, string, unknown, () => unknown]

const signedEvent = signEvent({ kind: 1, tags: [['t', 'x']], content: 'hello', created_at: 1_700_000_000 }, keys[0])
/** A copy of the signed event without the field named */
const eventWithout = (name: string) => Object.fromEntries(Object.entries(signedEvent).filter(([entry]) => entry !== name))

// Each row: what is called, the name Object.prototype holds, the value it holds, and the call.
// The call leaves that name out, so it must give what it gives while Object.prototype holds nothing.
/** A copy of a value without the field named */
const without = (value: object, name: string): Record<string, unknown> => Object.fromEntries(Object.entries(value).filter(([entry]) => entry !== name))

type ProofEvent = { kind: number; tags: string[][]; content: string }
const firstPayload = (event: ProofEvent) => JSON.parse(event.tags.find(tag => tag[0] === 'veil-sig')![1]) as Record<string, unknown>
/** The event with its first signature's payload changed */
function withPayload(event: ProofEvent, change: (payload: Record<string, unknown>) => void): ProofEvent {
  let done = false
  return {
    ...event,
    tags: event.tags.map(tag => {
      if (tag[0] !== 'veil-sig' || done) return tag
      done = true
      const payload = JSON.parse(tag[1]) as Record<string, unknown>
      change(payload)
      return [tag[0], JSON.stringify(payload), ...tag.slice(2)]
    }),
  }
}
/** The event with its first signature's signed message changed */
const withMessage = (event: ProofEvent, change: (message: Record<string, unknown>) => void): ProofEvent =>
  withPayload(event, payload => {
    const message = JSON.parse(payload.message as string) as Record<string, unknown>
    change(message)
    payload.message = JSON.stringify(message)
  })
const payload = firstPayload(sound)
const message = JSON.parse(payload.message as string) as Record<string, unknown>
const v2Message = JSON.parse(firstPayload(soundV2).message as string) as Record<string, unknown>
// An event whose id was hashed with no pubkey, signed by the key the held pubkey names
const noPubkeyId = computeEventId({ pubkey: null as never, created_at: 1, kind: 1, tags: [], content: '' })
const noPubkeyEvent = { id: noPubkeyId, sig: bytesToHex(schnorr.sign(hexToBytes(noPubkeyId), hexToBytes(keys[0]))), created_at: 1, kind: 1, tags: [], content: '' }
// v2 contributions, the second signed over a message that names no kind, or leaves out another field
const v2Without = (name: string) => v2.map((contribution, i) => i !== 1 ? contribution : {
  ...contribution,
  signature: { ...contribution.signature, message: JSON.stringify(without(JSON.parse(contribution.signature.message) as object, name)) },
})
const v2NoKind = v2Without('kind')
// A signature given other than as a plain object: through getters, a proxy answering only through get, or with a field that is not enumerable
type Signature = Contribution['signature']
const signatureShapes: Array<[string, (signature: Signature) => Signature]> = [
  ['an object of getters', signature => {
    const shape = {}
    for (const [name, value] of Object.entries(signature)) Object.defineProperty(shape, name, { get: () => value, enumerable: true })
    return shape as Signature
  }],
  ['a proxy that answers only through get', signature => new Proxy({}, { get: (_target, name) => (signature as unknown as Record<PropertyKey, unknown>)[name] }) as Signature],
  ['an object with a field that is not enumerable', signature => Object.defineProperty({ ...signature }, 'c0', { value: signature.c0, enumerable: false }) as Signature],
]
// Contributions signed under a domain nostr-veil does not use, with the domain left out of each
const heldDomain = 'held-domain'
// The same, with the domain kept in each
const namingHeldDomain = v1.map((contribution, i) => {
  const signature = lsagSign(contribution.signature.message, circle.members, indexOf(i), keys[i], contribution.signature.electionId, heldDomain)
  return { ...contribution, keyImage: signature.keyImage, signature }
})
const underHeldDomain = v1.map((contribution, i) => {
  const signature = lsagSign(contribution.signature.message, circle.members, indexOf(i), keys[i], contribution.signature.electionId, heldDomain)
  return { ...contribution, keyImage: signature.keyImage, signature: without(signature, 'domain') as unknown as Contribution['signature'] }
})

const rows: Row[] = [
  ['verifyProof with no options', 'limits', { maxTagCount: 1e15, maxRingSize: 1e15 }, () => verifyProof(overLimit)],
  ['verifyProof with no options', 'expectedKind', 30383, () => verifyProof(sound)],
  ['verifyProof with no options', 'requireProofVersion', 'v2', () => verifyProof(sound)],
  ['verifyProof with no options', 'rejectSubjectInRing', true, () => verifyProof(aboutMember)],
  ['verifyProof with no options', 'aggregateFn', custom, () => verifyProof(customEvent)],
  ['verifyProof with options', 'requireAggregate', 'max', () => verifyProof(sound, {})],
  ['verifyProof with options', 'contributionBounds', { rank: { max: 0 } }, () => verifyProof(sound, {})],
  ['verifyProof with options', 'acceptedCircleIds', [other.circleId], () => verifyProof(sound, {})],
  ['verifyProof with options', 'limits', { maxTagCount: 1e15, maxRingSize: 1e15 }, () => verifyProof(overLimit, {})],
  ['verifyProof with options', 'expectedKind', 30383, () => verifyProof(sound, {})],
  ['verifyProof with options', 'rejectSubjectInRing', true, () => verifyProof(aboutMember, {})],
  ['verifyProof with options', 'aggregateFn', custom, () => verifyProof(customEvent, {})],
  ['verifyProof', 'error', 'held', () => verifyProof(sound, {})],
  ['verifyProof', 'problem', 'held', () => verifyProof(sound, { acceptedCircleIds: [circle.circleId] })],
  ['verifyProof', 'ids', {}, () => verifyProof(sound, {})],
  ['verifyProof on a malformed event', 'threshold', 7, () => verifyProof({ kind: 30382, tags: [], content: '' })],
  ['verifyProof on a malformed event', 'circleSize', 7, () => verifyProof({ kind: 30382, tags: [], content: '' })],
  ['verifyProof on a malformed event', 'subjectInRing', true, () => verifyProof({ kind: 30382, tags: [], content: '' })],
  ['verifyProof on a v1 proof', 'proofVersion', 'v2', () => verifyProof(sound)],
  ['verifyFederation with options', 'acceptedCircleIds', [other.circleId], () => verifyFederation([sound], {})],
  ['verifyFederation', 'problem', 'held', () => verifyFederation([sound], { acceptedCircleIds: [circle.circleId] })],
  ['aggregateContributions with options', 'aggregate', 'max', () => aggregateContributions(circle, subject, v1, {})],
  ['aggregateContributions with options', 'aggregateFn', custom, () => aggregateContributions(circle, subject, v1, {})],
  ['aggregateContributions with options', 'kind', 30383, () => aggregateContributions(circle, subject, v2, { proofVersion: 'v2' })],
  ['aggregateContributions with options', 'proofVersion', 'v2', () => aggregateContributions(circle, subject, v1, {})],
  ['aggregateContributions with options', 'expiration', 1, () => aggregateContributions(circle, subject, v1, {})],
  ['aggregateContributions with options', 'alt', 'held', () => aggregateContributions(circle, subject, v1, {})],
  ['aggregateContributions with options', 'contributionBounds', { rank: { max: 0 } }, () => aggregateContributions(circle, subject, v1, {})],
  ['aggregateContributions with options', 'limits', { maxMetricNameLength: 1 }, () => aggregateContributions(circle, subject, v1, {})],
  ['aggregateContributions with no options', 'limits', { maxMetricNameLength: 1 }, () => aggregateContributions(circle, subject, v1)],
  ['aggregateContributions with an aggregate function', 'limits', { maxMetricNameLength: 1 }, () => aggregateContributions(circle, subject, v1, custom)],
  ['aggregateContributions', 'scope', 'held', () => aggregateContributions(circle, subject, v1)],
  ['aggregateContributions with no options', 'proofVersion', 'v2', () => aggregateContributions(circle, subject, v1)],
  ['aggregateEventContributions with no options', 'aggregate', 'max', () => aggregateEventContributions(circle, eventId, typed)],
  ['aggregateEventContributions with no options', 'aggregateFn', custom, () => aggregateEventContributions(circle, eventId, typed)],
  ['aggregateEventContributions with no options', 'proofVersion', 'v1', () => aggregateEventContributions(circle, eventId, typed)],
  ['aggregateEventContributions with no options', 'expiration', 1, () => aggregateEventContributions(circle, eventId, typed)],
  ['aggregateEventContributions with no options', 'alt', 'held', () => aggregateEventContributions(circle, eventId, typed)],
  ['aggregateEventContributions with no options', 'contributionBounds', { rank: { max: 0 } }, () => aggregateEventContributions(circle, eventId, typed)],
  ['aggregateEventContributions with no options', 'limits', { maxMetricNameLength: 1 }, () => aggregateEventContributions(circle, eventId, typed)],
  ['aggregateEventContributions with options', 'limits', { maxMetricNameLength: 1 }, () => aggregateEventContributions(circle, eventId, typed, {})],
  ['contributeAssertion with options', 'proofVersion', 'v2', () => signed(contributeAssertion(circle, subject, { rank: 1 }, keys[0], indexOf(0), {}))],
  ['contributeAssertion signing v2', 'kind', 30383, () => signed(contributeAssertion(circle, subject, { rank: 1 }, keys[0], indexOf(0), { proofVersion: 'v2' }))],
  ['contributeAssertion signing v2', 'subjectTag', 'e', () => signed(contributeAssertion(circle, subject, { rank: 1 }, keys[0], indexOf(0), { proofVersion: 'v2' }))],
  ['contributeAssertion signing v2', 'subjectTagValue', 'held', () => signed(contributeAssertion(circle, subject, { rank: 1 }, keys[0], indexOf(0), { proofVersion: 'v2' }))],
  ['contributeAssertion', 'scope', 'held', () => signed(contributeAssertion(circle, subject, { rank: 1 }, keys[0], indexOf(0)))],
  ['contributeEventAssertion with options', 'proofVersion', 'v1', () => signed(contributeEventAssertion(circle, eventId, { rank: 1 }, keys[0], indexOf(0), {}))],
  ['createTrustCircle with options', 'scope', 'held', () => createTrustCircle(members, {})],
  ['assertionFilter', 'subject', subject, () => assertionFilter({ kind: 30382 })],
  ['assertionFilter', 'provider', members[0], () => assertionFilter({ kind: 30382 })],
  ['validateAssertion', 'strict', true, () => validateAssertion({ ...sound, tags: [...sound.tags, ['rank', '50']] })],
  ...(['content', 'kind', 'tags', 'pubkey', 'id', 'sig', 'created_at'] as const).map((name): Row =>
    [`verifySignedEvent on an event with no ${name}`, name, signedEvent[name], () => verifySignedEvent(eventWithout(name) as never)]),
  ['signEvent on a template with no content', 'content', 'held', () => { const { id, sig, ...event } = signEvent({ kind: 1, tags: [], created_at: 1 } as never, keys[0]); return { ...event, signed: id.length + sig.length } }],
  // The time a template leaves out is now: the row asks only whether it is the held one
  ['signEvent', 'created_at', 1, () => signEvent({ kind: 1, tags: [], content: '' }, keys[0]).created_at === 1],
  ['contributionBoundViolations', 'max', 0, () => contributionBoundViolations({ rank: 5 }, { rank: { min: 0 } })],
  ['contributionBoundViolations', 'min', 10, () => contributionBoundViolations({ rank: 5 }, { rank: { max: 100 } })],
  ['contributionBoundViolations', 'integer', true, () => contributionBoundViolations({ rank: 5.5 }, { rank: { max: 100 } })],
  ['contributionBoundViolations', 'required', true, () => contributionBoundViolations({}, { rank: { max: 100 } })],
  ['contributionBoundsProblem', 'max', 'held', () => contributionBoundsProblem({ rank: { min: 0 } })],
  ['contributionBoundsProblem', 'integer', 'held', () => contributionBoundsProblem({ rank: { min: 0 } })],
  ['contributionBoundsProblem', 'required', 'held', () => contributionBoundsProblem({ rank: { min: 0 } })],
  ['contributionBoundsProblem on a bound with no min', 'min', 'held', () => contributionBoundsProblem({ rank: { max: 1 } })],
  ...(['c0', 'electionId', 'message', 'responses'] as const).map((name): Row =>
    [`verifyProof on a signature without ${name}`, name, payload[name], () => verifyProof(withPayload(sound, p => { delete p[name] }))]),
  ...(['circleId', 'subject', 'metrics'] as const).map((name): Row =>
    [`verifyProof on a signed message without ${name}`, name, message[name], () => verifyProof(withMessage(sound, m => { delete m[name] }))]),
  ...(['kind', 'subjectTag', 'subjectTagValue'] as const).map((name): Row =>
    [`verifyProof on a v2 signed message without ${name}`, name, v2Message[name], () => verifyProof(withMessage(soundV2, m => { delete m[name] }))]),
  ['verifyProof with options, on an event with no veil-agg tag', 'aggregateFn', 'held', () => verifyProof({ ...sound, tags: sound.tags.filter(tag => tag[0] !== 'veil-agg') }, {})],
  ['verifyProof', 'domain', heldDomain, () => verifyProof(sound)],
  ['aggregateContributions', 'domain', heldDomain, () => aggregateContributions(circle, subject, v1)],
  ['aggregateContributions on contributions signed under another domain, left out of each', 'domain', heldDomain, () => aggregateContributions(circle, subject, underHeldDomain)],
  ['aggregateContributions on contributions that name another domain', 'domain', 'lsag-v1', () => aggregateContributions(circle, subject, namingHeldDomain)],
  ...signatureShapes.map(([shape, wrap]): Row =>
    [`aggregateContributions on a signature given as ${shape}`, 'domain', 'lsag-v1', () => aggregateContributions(circle, subject, [{ ...v1[0], signature: wrap(v1[0].signature) }, v1[1], v1[2]])]),
  ['aggregateContributions on v2 contributions, one signed with no subject tag', 'subjectTag', 'e', () => aggregateContributions(circle, subject, v2Without('subjectTag'), { proofVersion: 'v2' })],
  ['aggregateContributions on v2 contributions, one signed with no subject tag value', 'subjectTagValue', 'zz', () => aggregateContributions(circle, subject, v2Without('subjectTagValue'), { proofVersion: 'v2' })],
  ...([['servicePubkey', 'held'], ['metric', 'held'], ['kind', 30383]] as const).map(([name, value]): Row =>
    [`buildProviderDeclaration with no ${name}`, name, value, () => buildProviderDeclaration([without({ kind: 30382, metric: 'rank', servicePubkey: members[0], relayHint: 'wss://r.example' }, name) as never])]),
  ['aggregateContributions on v2 contributions, one signed with no kind', 'kind', 30383, () => aggregateContributions(circle, subject, v2NoKind, { proofVersion: 'v2' })],
  ...(['created_at', 'kind'] as const).map((name): Row =>
    [`computeEventId on an event without ${name}`, name, signedEvent[name], () => computeEventId(eventWithout(name) as never)]),
  ...([['kind', 1], ['tags', [['t', 'x']]]] as const).map(([name, value]): Row =>
    [`signEvent on a template without ${name}`, name, value, () => {
      const { id, sig, ...event } = signEvent(without({ kind: 1, tags: [['t', 'x']], content: 'c', created_at: 1 }, name) as never, keys[0])
      return { ...event, signed: id.length + sig.length }
    }]),
  ['assertionFilter with no kind', 'kind', 30383, () => assertionFilter({ subject } as never)],
  ['verifySignedEvent on an event hashed with no pubkey', 'pubkey', members[0], () => verifySignedEvent(noPubkeyEvent as never)],
  ['describeNip85Kind of a kind it has no name for', '1', 'held', () => describeNip85Kind(1)],
  ['buildProviderDeclaration with no relay hint', 'relayHint', 'wss://held.example', () => buildProviderDeclaration([{ kind: 30382, metric: 'rank', servicePubkey: members[0] } as never])],
]

// One answer from a signer, which leaves its domain out, replayed with one field left out each time
let answer: Record<string, unknown> = {}
await contributeAssertionAsync(circle, subject, { rank: 1 }, {
  lsagSign: request => {
    answer = { ...lsagSign(request.message, request.ring, request.signerIndex, keys[0], request.electionId) }
    return answer as never
  },
}, indexOf(0))
type AsyncRow = [string, string, unknown, () => Promise<unknown>]
const asyncRows: AsyncRow[] = [
  ...(['keyImage', 'c0', 'responses', 'ring', 'message', 'electionId'] as const).map((name): AsyncRow =>
    [`contributeAssertionAsync with an answer without ${name}`, name, answer[name], () =>
      contributeAssertionAsync(circle, subject, { rank: 1 }, { lsagSign: () => without(answer, name) as never }, indexOf(0)).then(contribution => contribution.keyImage)]),
  ['contributeAssertionAsync with an answer without a domain', 'domain', heldDomain, () =>
    contributeAssertionAsync(circle, subject, { rank: 1 }, bareSigner(keys[0]), indexOf(0)).then(signed)],
]

describe('the proof layer, while Object.prototype holds a field it reads by name', () => {
  it.each(rows)('%s reads %s left out as left out', (_call, name, value, run) => {
    const expected = outcome(run)

    expect(outcomeWhileHeld(name, value, run)).toEqual(expected)
  })

  it.each(asyncRows)('%s reads %s left out as left out', async (_call, name, value, run) => {
    const expected = await outcomeAsync(run)

    expect(await outcomeWhileHeldAsync(name, value, run)).toEqual(expected)
  })
})

// Every call above, and those with nothing left out
const calls: Array<[string, () => unknown]> = [
  ...rows.map(([call, name, , run]): [string, () => unknown] => [`${call} (${name})`, run]),
  ['verifyProof on a v2 proof', () => verifyProof(soundV2)],
  ['verifyProof with every option', () => verifyProof(sound, { limits: {}, expectedKind: 30382, requireProofVersion: 'v1', requireAggregate: 'median', contributionBounds: { rank: { min: 0, max: 100, integer: true, required: true } }, acceptedCircleIds: [circle.circleId], rejectSubjectInRing: false })],
  ['verifyProof with an aggregate function', () => verifyProof(customEvent, custom)],
  ['verifyFederation with no options', () => verifyFederation([sound, soundV2])],
  ['aggregateContributions with an aggregate function', () => aggregateContributions(circle, subject, v1, custom)],
  ['aggregateContributions with limits', () => aggregateContributions(circle, subject, v1, { limits: {} })],
  ['aggregateEventContributions with limits its ring is over', () => aggregateEventContributions(circle, eventId, typed, { limits: { maxRingSize: 2 } })],
  ['contributeEventAssertion with no options', () => contributeEventAssertion(circle, eventId, { rank: 1 }, keys[0], indexOf(0))],
  ['createTrustCircle with no options', () => createTrustCircle(members)],
  ['signEvent with a time', () => signEvent({ kind: 1, tags: [], content: '', created_at: 1 }, keys[0])],
  ['verifyProof on a v1 proof', () => verifyProof(sound)],
  ['aggregateContributions with no options', () => aggregateContributions(circle, subject, v1)],
]

describe('verifySignedEvent', () => {
  it.each([['tags'], ['content']])('turns away an event signed with no %s of its own', name => {
    const unsigned = Object.fromEntries(Object.entries({ kind: 1, tags: [['t', 'x']], content: 'hello', created_at: 1_700_000_000 }).filter(([entry]) => entry !== name))
    const signed = JSON.parse(JSON.stringify(signEvent(unsigned as never, keys[0]))) as Record<string, unknown>

    expect(Object.hasOwn(signed, name)).toBe(false)
    expect(verifySignedEvent(signed as never)).toBe(false)
  })

  it.each([['tags', 'x'], ['content', 1]])('turns away an event signed with %s of another type', (name, value) => {
    const signed = signEvent({ kind: 1, tags: [['t', 'x']], content: 'hello', created_at: 1_700_000_000, [name]: value } as never, keys[0])

    expect(verifySignedEvent(signed)).toBe(false)
  })
})

describe('the proof layer reads nothing by name through Object.prototype', () => {
  it.each(calls)('%s', async (_call, run) => {
    expect(await readsThroughPrototype(run)).toEqual([])
  })

  it('contributeAssertionAsync with a signer that leaves its domain out', async () => {
    expect(await readsThroughPrototype(() => contributeAssertionAsync(circle, subject, { rank: 1 }, bareSigner(keys[0]), indexOf(0)))).toEqual([])
  })
})
