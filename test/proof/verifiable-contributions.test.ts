import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { lsagSign } from '@forgesworn/ring-sig'
import { canonicalMessage, canonicalMessageV2, createTrustCircle, electionId, electionIdV2 } from '../../src/proof/circle.js'
import {
  contributeAddressableAssertion,
  contributeAddressableAssertionAsync,
  contributeAssertion,
  contributeAssertionAsync,
  contributeEventAssertion,
  contributeEventAssertionAsync,
  contributeIdentifierAssertion,
  contributeIdentifierAssertionAsync,
} from '../../src/proof/contribute.js'
import type { LsagSignRequest, LsagSigner } from '../../src/proof/contribute.js'
import {
  aggregateAddressableContributions,
  aggregateContributions,
  aggregateEventContributions,
  aggregateIdentifierContributions,
} from '../../src/proof/aggregate.js'
import { verifyProof } from '../../src/proof/verify.js'
import type { VerifyLimits } from '../../src/proof/verify.js'
import type { AggregateName, Contribution, ProofVersion } from '../../src/proof/types.js'

const privKeys = ['11', '22', '33', '66'].map(byte => byte.repeat(32))
const pubKeys = privKeys.map(key => bytesToHex(schnorr.getPublicKey(hexToBytes(key))))
const circle = createTrustCircle(pubKeys)
const subject = 'dd'.repeat(32)
const eventId = 'e1'.repeat(32)
const address = `30023:${'aa'.repeat(32)}:paper-1`
const at = (member: number): number => circle.members.indexOf(pubKeys[member])
const asJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const USER_CONTEXT = { kind: 30382, subjectTag: 'p', subjectTagValue: subject } as const

/** Every limit verifyProof applies, lifted. */
const LIFTED: VerifyLimits = {
  maxRingSize: Infinity,
  maxSigPayloadBytes: Infinity,
  maxSignedMessageBytes: Infinity,
  maxMetricCount: Infinity,
  maxMetricNameLength: Infinity,
  maxTagCount: Infinity,
  maxSubjectLength: Infinity,
}

/** One member's contribution as it reaches the aggregator: as JSON. */
function fromMember(metrics: Record<string, number>, member: number, proofVersion: ProofVersion = 'v2'): Contribution {
  return asJson(contributeAssertion(circle, subject, metrics, privKeys[member], at(member), { proofVersion }))
}

/** Three members' contributions to the subject. */
function received(proofVersion: ProofVersion = 'v2'): Contribution[] {
  return [50, 60, 70].map((rank, member) => fromMember({ rank }, member, proofVersion))
}

/** A contribution signed with ring-sig itself, as another implementation might sign one. */
function signedElsewhere(
  metrics: Record<string, number>,
  member: number,
  proofVersion: ProofVersion = 'v2',
  domain?: string,
): Contribution {
  const scope = circle.scope ?? circle.circleId
  const message = proofVersion === 'v2'
    ? canonicalMessageV2(circle.circleId, subject, metrics, USER_CONTEXT)
    : canonicalMessage(circle.circleId, subject, metrics)
  const eid = proofVersion === 'v2' ? electionIdV2(scope, subject, USER_CONTEXT) : electionId(scope, subject)
  const signature = domain === undefined
    ? lsagSign(message, circle.members, at(member), privKeys[member], eid)
    : lsagSign(message, circle.members, at(member), privKeys[member], eid, domain)
  return asJson({ signature, keyImage: signature.keyImage, metrics })
}

function rewrittenKeyImage(contribution: Contribution): Contribution {
  contribution.keyImage = contribution.keyImage.toUpperCase()
  contribution.signature.keyImage = contribution.keyImage
  return contribution
}

function withDomain(contribution: Contribution, domain: unknown): Contribution {
  (contribution.signature as { domain?: unknown }).domain = domain
  return contribution
}

/** A contribution whose signature has been edited as it arrives */
function edited(contribution: Contribution, change: (signature: Record<string, unknown>) => void): Contribution {
  change(contribution.signature as unknown as Record<string, unknown>)
  return contribution
}

/** A signer that holds one member's key, recording what it is asked to sign. */
function signerFor(privateKey: string, seen: LsagSignRequest[]): LsagSigner {
  return {
    lsagSign(request) {
      seen.push(request)
      return lsagSign(request.message, request.ring, request.signerIndex, privateKey, request.electionId)
    },
  }
}

function expectVerifies(event: { kind: number; tags: string[][]; content: string }): void {
  expect(verifyProof(event, { limits: LIFTED }).errors).toEqual([])
  expect(verifyProof(asJson(event), { limits: LIFTED }).valid).toBe(true)
}

/** What a builder returns, asserting that it returns. */
function built<T>(build: () => T): T {
  let value: T | undefined
  expect(() => { value = build() }).not.toThrow()
  return value as T
}

/** How a contribution from an external signer ends: signed, or the message it was refused with. */
function outcome(contribution: Promise<Contribution>): Promise<string> {
  return contribution.then(() => 'signed', (error: Error) => error.message)
}

describe('aggregating contributions as verifyProof reads them', () => {
  const refused: Array<[ProofVersion, () => Contribution, RegExp]> = [
    ['v2', () => rewrittenKeyImage(fromMember({ rank: 50 }, 0)), /^Contribution index 0 would fail verifyProof: key image is invalid$/],
    ['v1', () => rewrittenKeyImage(fromMember({ rank: 50 }, 0, 'v1')), /^Contribution index 0 would fail verifyProof: key image is invalid$/],
    ['v2', () => withDomain(fromMember({ rank: 50 }, 0), null), /^Contribution index 0 would fail verifyProof: domain is invalid$/],
    ['v1', () => withDomain(fromMember({ rank: 50 }, 0, 'v1'), null), /^Contribution index 0 would fail verifyProof: domain is invalid$/],
    ['v2', () => signedElsewhere({ '': 50 }, 0), /^Contribution index 0 would fail verifyProof: metric name must be non-empty$/],
    ['v1', () => signedElsewhere({ '': 50, rank: 50 }, 0, 'v1'), /^Contribution index 0 would fail verifyProof: metric name must be non-empty$/],
    ['v2', () => signedElsewhere({ '': 0 }, 0), /^Contribution index 0 would fail verifyProof: metric name must be non-empty$/],
    ['v2', () => edited(fromMember({ rank: 50 }, 0), signature => { signature.c0 = [signature.c0] }), /^Contribution index 0 would fail verifyProof: c0 is invalid$/],
    ['v2', () => edited(fromMember({ rank: 50 }, 0), signature => {
      const responses = signature.responses as string[]
      signature.responses = Object.assign({}, responses, { length: responses.length })
    }), /^Contribution index 0 would fail verifyProof: response count does not match veil-ring size$/],
    ['v2', () => edited(fromMember({ rank: 50 }, 0), signature => { signature.responses = (signature.responses as string[]).map(response => [response]) }), /^Contribution index 0 would fail verifyProof: response 0 is invalid$/],
  ]

  it.each(refused.map((row, index) => [index + 1, refused.length, ...row] as const))('refuses contribution %i of %i that verifyProof would turn away, naming it', (_index, _of, proofVersion, make, message) => {
    const contributions = [make(), ...received(proofVersion).slice(1)]
    expect(() => aggregateContributions(circle, subject, contributions)).toThrow(message)
  })

  const accepted: Array<[string, () => Contribution[]]> = [
    ['three sound contributions', () => received('v2')],
    ['three sound contributions, v1', () => received('v1')],
    ['a signature under ring-sig\'s own domain, written out', () => [withDomain(fromMember({ rank: 50 }, 0), 'lsag-v1'), ...received().slice(1)]],
    ['a metric name of 65 characters', () => [fromMember({ ['m'.repeat(65)]: 50 }, 0), ...received().slice(1)]],
    ['129 metrics', () => [fromMember(Object.fromEntries(Array.from({ length: 129 }, (_, n) => [`m${n}`, 50])), 0), ...received().slice(1)]],
    ['a metric name of two spaces', () => [fromMember({ '  ': 50 }, 0), ...received().slice(1)]],
    ['a metric name over the default payload and message sizes', () => [fromMember({ ['\\'.repeat(32500)]: 50 }, 0), ...received().slice(1)]],
  ]

  it.each(accepted)('builds from %s, and the event verifies with its limits lifted, as given and as JSON', (_label, make) => {
    expectVerifies(built(() => aggregateContributions(circle, subject, make())))
  })

  it.each(['sum', 'mean', 'min', 'max'] as AggregateName[])('builds from sound contributions under %s', aggregate => {
    expectVerifies(built(() => aggregateContributions(circle, subject, received(), { aggregate })))
  })

  it('builds from contributions signed by an external signer', async () => {
    const contributions = await Promise.all([0, 1, 2].map(member =>
      contributeAssertionAsync(circle, subject, { rank: 50 + member }, signerFor(privKeys[member], []), at(member), { proofVersion: 'v2' }),
    ))
    expectVerifies(built(() => aggregateContributions(circle, subject, contributions.map(asJson))))
  })

  it('builds from sound contributions through the typed helpers', () => {
    const events = [0, 1, 2].map(member => asJson(contributeEventAssertion(circle, eventId, { rank: 50 + member }, privKeys[member], at(member))))
    const addressed = [0, 1, 2].map(member => asJson(contributeAddressableAssertion(circle, address, { rank: 50 + member }, privKeys[member], at(member))))
    const identified = [0, 1, 2].map(member => asJson(contributeIdentifierAssertion(circle, 'https://example.com', 'web', { rank: 50 + member }, privKeys[member], at(member))))

    expectVerifies(built(() => aggregateEventContributions(circle, eventId, events)))
    expectVerifies(built(() => aggregateAddressableContributions(circle, address, addressed)))
    expectVerifies(built(() => aggregateIdentifierContributions(circle, 'https://example.com', 'web', identified)))
  })

  it('hands a custom aggregate each value as verifyProof reads it', () => {
    const custom = (values: number[]): number => Math.max(-1, Math.min(1, 1 / values[0]))
    const contributions = [fromMember({ rank: 0 }, 0), ...received().slice(1)]
    contributions[0].metrics.rank = -0
    const event = built(() => aggregateContributions(circle, subject, contributions, { aggregateFn: custom }))

    expect(verifyProof(event, { aggregateFn: custom, limits: LIFTED }).errors).toEqual([])
    expect(verifyProof(asJson(event), { aggregateFn: custom, limits: LIFTED }).valid).toBe(true)
  })

  it('refuses through the typed helpers too', () => {
    const events = [0, 1, 2].map(member => asJson(contributeEventAssertion(circle, eventId, { rank: 50 + member }, privKeys[member], at(member))))
    withDomain(events[1], null)

    expect(() => aggregateEventContributions(circle, eventId, events)).toThrow(/^Contribution index 1 would fail verifyProof: domain is invalid$/)
  })

  it('refuses a signed message verifyProof cannot read, about an identifier that is not text', () => {
    const identifier = 5 as unknown as string
    const identified = [0, 1, 2].map(member => asJson(contributeIdentifierAssertion(circle, identifier, 'web', { rank: 50 + member }, privKeys[member], at(member))))

    expect(() => aggregateIdentifierContributions(circle, identifier, 'web', identified)).toThrow(/^Contribution index 0 would fail verifyProof: signed message has invalid shape$/)
  })

  it('refuses a signed message verifyProof cannot read, about a subject given as a String object', () => {
    const given = new String(subject) as unknown as string
    const contributions = [0, 1, 2].map(member => asJson(contributeAssertion(circle, given, { rank: 50 + member }, privKeys[member], at(member), { proofVersion: 'v1' })))

    expect(() => aggregateContributions(circle, given, contributions)).toThrow(/^Contribution index 0 would fail verifyProof: signed message has invalid shape$/)
  })

  it('names the contribution at its own index', () => {
    const contributions = received()
    rewrittenKeyImage(contributions[2])

    expect(() => aggregateContributions(circle, subject, contributions)).toThrow(/^Contribution index 2 would fail verifyProof: key image is invalid$/)
  })

  it('names the first of two it refuses', () => {
    const contributions = received()
    withDomain(contributions[2], null)
    rewrittenKeyImage(contributions[1])

    expect(() => aggregateContributions(circle, subject, contributions)).toThrow(/^Contribution index 1 would fail verifyProof: key image is invalid$/)
  })

  it('aggregates the rest once the contribution it named is left out', () => {
    const contributions = received()
    withDomain(contributions[1], null)
    expect(() => aggregateContributions(circle, subject, contributions)).toThrow(/^Contribution index 1 /)

    const event = built(() => aggregateContributions(circle, subject, [contributions[0], contributions[2]]))
    expectVerifies(event)
    expect(verifyProof(event).valid).toBe(true)
    expect(event.tags).toContainEqual(['veil-threshold', '2', '4'])
  })

  it('refuses a signature ring-sig turns away that writes itself out as a sound tag', () => {
    // c0 prints, and is written to the tag, as its scalar: verifyProof would
    // read the tag, and ring-sig turns the object away
    const contribution = fromMember({ rank: 50 }, 0)
    const c0 = contribution.signature.c0
    ;(contribution.signature as unknown as { c0: unknown }).c0 = { toString: () => c0, toJSON: () => c0 }
    expect(() => aggregateContributions(circle, subject, [contribution, ...received().slice(1)]))
      .toThrow(/^Invalid LSAG signature at contribution index 0$/)
  })

  it('reads an inherited field of a signature as ring-sig reads it', () => {
    // Signed under ring-sig's own domain, and inheriting another, which is the one ring-sig reads
    const signed = fromMember({ rank: 50 }, 0)
    const inherited = Object.assign(Object.create({ domain: 'another-app' }) as object, signed.signature) as typeof signed.signature
    expect(Object.hasOwn(inherited, 'domain')).toBe(false)
    expect(() => aggregateContributions(circle, subject, [{ ...signed, signature: inherited }, ...received().slice(1)]))
      .toThrow(/^Invalid LSAG signature at contribution index 0$/)
  })

  it('keeps the error it gave before for a contribution it already refused', () => {
    const twice = rewrittenKeyImage(fromMember({ rank: 50 }, 0))
    expect(() => aggregateContributions(circle, subject, [twice, asJson(twice), ...received().slice(1)])).toThrow(/^Duplicate key image detected/)

    const altered = withDomain(fromMember({ rank: 50 }, 0), null)
    altered.signature.c0 = altered.signature.c0.slice(0, -1) + (altered.signature.c0.endsWith('0') ? '1' : '0')
    expect(() => aggregateContributions(circle, subject, [altered, ...received().slice(1)])).toThrow(/^Invalid LSAG signature at contribution index 0$/)

    const unsigned = signedElsewhere({ '': 50 }, 0)
    unsigned.metrics = { '': 51 }
    expect(() => aggregateContributions(circle, subject, [unsigned, ...received().slice(1)])).toThrow(/^Signature signed message does not match contribution metrics at contribution index 0$/)

    const overflow = [fromMember({ rank: 1e308 }, 0), fromMember({ rank: 1e308 }, 1), rewrittenKeyImage(fromMember({ rank: 1 }, 2))]
    expect(() => aggregateContributions(circle, subject, overflow, { aggregate: 'sum' })).toThrow(/^aggregateFn returned non-finite value for metric "rank"/)
  })
})

describe('contributing a metric with an empty name', () => {
  it.each(['v1', 'v2'] as ProofVersion[])('contributeAssertion refuses it, %s', proofVersion => {
    expect(() => contributeAssertion(circle, subject, { '': 50 }, privKeys[0], at(0), { proofVersion })).toThrow(/^metric name must be non-empty$/)
    expect(() => contributeAssertion(circle, subject, { rank: 50, '': 50 }, privKeys[0], at(0), { proofVersion })).toThrow(/^metric name must be non-empty$/)
  })

  it('the typed helpers refuse it', () => {
    expect(() => contributeEventAssertion(circle, eventId, { '': 50 }, privKeys[0], at(0))).toThrow(/^metric name must be non-empty$/)
    expect(() => contributeAddressableAssertion(circle, address, { '': 50 }, privKeys[0], at(0))).toThrow(/^metric name must be non-empty$/)
    expect(() => contributeIdentifierAssertion(circle, 'https://example.com', 'web', { '': 50 }, privKeys[0], at(0))).toThrow(/^metric name must be non-empty$/)
  })

  it('contributeAssertionAsync refuses it before asking the signer', async () => {
    const seen: LsagSignRequest[] = []
    expect(await outcome(contributeAssertionAsync(circle, subject, { '': 50 }, signerFor(privKeys[0], seen), at(0)))).toBe('metric name must be non-empty')
    expect(await outcome(contributeEventAssertionAsync(circle, eventId, { '': 50 }, signerFor(privKeys[0], seen), at(0)))).toBe('metric name must be non-empty')
    expect(await outcome(contributeIdentifierAssertionAsync(circle, 'https://example.com', 'web', { '': 50 }, signerFor(privKeys[0], seen), at(0)))).toBe('metric name must be non-empty')
    expect(await outcome(contributeAddressableAssertionAsync(circle, address, { '': 50 }, signerFor(privKeys[0], seen), at(0)))).toBe('metric name must be non-empty')
    expect(seen).toEqual([])
  })

  // The name is checked with the metrics, before anything is signed
  it('names it before a fault only ring-sig or the signer finds', async () => {
    expect(() => contributeAssertion(circle, subject, { '': 50 }, privKeys[1], at(0))).toThrow(/^metric name must be non-empty$/)
    const unsignable = { ...circle, members: circle.members.map((member, index) => (index === (at(0) + 1) % circle.members.length ? 'zz'.repeat(32) : member)) }
    expect(await outcome(contributeAssertionAsync(unsignable, subject, { '': 50 }, signerFor(privKeys[0], []), at(0)))).toBe('metric name must be non-empty')
  })

  it('still names a reserved name beside it first', () => {
    expect(() => contributeAssertion(circle, subject, { '': 50, d: 1 }, privKeys[0], at(0))).toThrow(/^Metric name "d" is reserved/)
  })

  it('still signs a name that is not empty', () => {
    const contribution = built(() => contributeAssertion(circle, subject, { '  ': 50 }, privKeys[0], at(0), { proofVersion: 'v2' }))
    expect(contribution.metrics).toEqual({ '  ': 50 })
  })
})

describe('the LSAG domain a contribution is signed under', () => {
  const OTHER = /^Contribution index 0 is signed under an LSAG domain nostr-veil does not use$/

  it.each([
    ['a domain that is text', 'v2', () => signedElsewhere({ rank: 50 }, 0, 'v2', 'example-app')],
    ['a domain that is text, v1', 'v1', () => signedElsewhere({ rank: 50 }, 0, 'v1', 'example-app')],
    ['an empty domain', 'v2', () => signedElsewhere({ rank: 50 }, 0, 'v2', '')],
    ["ring-sig's own domain in other letters", 'v2', () => signedElsewhere({ rank: 50 }, 0, 'v2', 'LSAG-V1')],
  ] as Array<[string, ProofVersion, () => Contribution]>)('refuses a contribution signed under %s', (_what, proofVersion, make) => {
    expect(() => aggregateContributions(circle, subject, [make(), ...received(proofVersion).slice(1)])).toThrow(OTHER)
  })

  it("builds from contributions signed under ring-sig's own domain, left out or written out", () => {
    expectVerifies(built(() => aggregateContributions(circle, subject, received())))
    expectVerifies(built(() => aggregateContributions(circle, subject, [withDomain(fromMember({ rank: 50 }, 0), 'lsag-v1'), ...received().slice(1)])))
  })

  it('refuses through the typed helpers too', () => {
    const context = { kind: 30383, subjectTag: 'e', subjectTagValue: eventId } as const
    const message = canonicalMessageV2(circle.circleId, eventId, { rank: 50 }, context)
    const signature = lsagSign(message, circle.members, at(0), privKeys[0], electionIdV2(circle.circleId, eventId, context), 'example-app')
    const first = asJson({ signature, keyImage: signature.keyImage, metrics: { rank: 50 } })
    const others = [1, 2].map(member => asJson(contributeEventAssertion(circle, eventId, { rank: 50 + member }, privKeys[member], at(member))))

    expect(() => aggregateEventContributions(circle, eventId, [first, ...others])).toThrow(OTHER)
  })

  it('names the contribution at its own index', () => {
    const contributions = [fromMember({ rank: 50 }, 0), signedElsewhere({ rank: 60 }, 1, 'v2', 'example-app'), fromMember({ rank: 70 }, 2)]

    expect(() => aggregateContributions(circle, subject, contributions)).toThrow(/^Contribution index 1 is signed under an LSAG domain nostr-veil does not use$/)
  })

  it.each([
    ['a domain with a space before it', () => signedElsewhere({ rank: 50 }, 0, 'v2', ' lsag-v1')],
    ["ring-sig's own domain in full-width letters", () => signedElsewhere({ rank: 50 }, 0, 'v2', 'ｌｓａｇ－ｖ１')],
    ["a domain that begins with ring-sig's own", () => signedElsewhere({ rank: 50 }, 0, 'v2', 'lsag-v1x')],
  ] as Array<[string, () => Contribution]>)('refuses a contribution signed under %s too', (_what, make) => {
    expect(() => aggregateContributions(circle, subject, [make(), ...received().slice(1)])).toThrow(OTHER)
  })

  it('names what verifyProof would turn away before the domain, within one contribution', () => {
    const both = rewrittenKeyImage(signedElsewhere({ rank: 50 }, 0, 'v2', 'example-app'))
    expect(() => aggregateContributions(circle, subject, [both, ...received().slice(1)])).toThrow(/^Contribution index 0 would fail verifyProof: key image is invalid$/)
  })

  it('reads the domain from the tag it would publish', () => {
    const contribution = fromMember({ rank: 50 }, 0)
    const answers: Array<string | undefined> = [undefined, 'example-app', 'example-app']
    let reads = 0
    Object.defineProperty(contribution.signature, 'domain', { get: () => (reads < answers.length ? answers[reads++] : 'lsag-v1'), enumerable: true })

    expect(() => aggregateContributions(circle, subject, [contribution, ...received().slice(1)])).toThrow(OTHER)
  })

  it('leaves verifyProof accepting a signature under another domain, as before', () => {
    const event = built(() => aggregateContributions(circle, subject, received()))
    const other = signedElsewhere({ rank: 50 }, 0, 'v2', 'example-app')
    const { c0, domain, electionId: eid, message, responses } = other.signature
    const index = event.tags.findIndex(tag => tag[0] === 'veil-sig' && tag[2] === other.keyImage)
    expect(index).toBeGreaterThan(-1)
    event.tags[index] = ['veil-sig', JSON.stringify({ c0, domain, electionId: eid, message, responses }), other.keyImage]

    expectVerifies(event)
    expect(verifyProof(event).valid).toBe(true)
  })

  it('names the first contribution, in order, with either problem', () => {
    const domainFirst = [signedElsewhere({ rank: 50 }, 0, 'v2', 'example-app'), withDomain(fromMember({ rank: 60 }, 1), null), fromMember({ rank: 70 }, 2)]
    expect(() => aggregateContributions(circle, subject, domainFirst)).toThrow(OTHER)

    const unreadableFirst = [withDomain(fromMember({ rank: 50 }, 0), null), signedElsewhere({ rank: 60 }, 1, 'v2', 'example-app'), fromMember({ rank: 70 }, 2)]
    expect(() => aggregateContributions(circle, subject, unreadableFirst)).toThrow(/^Contribution index 0 would fail verifyProof: domain is invalid$/)
  })
})
