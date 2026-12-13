// Synthetic, in-memory experiment. Only field names, counts and checks leave this worker.
// The ticket issuer, applicant and registrar share a process for this trial.
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import {
  freshSecret, issuerKeyPair, prepare, present, randomId, suite, unblind, verifyPresentation,
  type Cohort, type Credential, type IssueRequest, type Redemption,
} from './blind/protocol.js'
import {
  NIP85_KINDS, aggregateEventContributions, contributeEventAssertion, createTrustCircle,
  parseAssertion, signEvent, validateAssertionStrict, verifyProof, verifySignedEvent,
  type Contribution, type TrustCircle,
} from 'nostr-veil'

export interface BlindReport {
  issuerFields: string[]
  registrarFields: string[]
  issued: number
  retryMatched: boolean
  enrolled: number
  circleSize: number
  distinctSigners: number
  proofValid: boolean
  nip85: {
    kind: number
    subjectType: 'event'
    metric: 'rank'
    value: number
    strict: boolean
    signed: boolean
    standardReader: boolean
    tags: string[]
  }
  rejected: {
    unknownTicket: boolean
    secondRequest: boolean
    wrongScope: boolean
    expired: boolean
    wrongKey: boolean
    tamperedToken: boolean
    replay: boolean
  }
}

type Rate = (circle: TrustCircle, eventId: string, rank: number) => Contribution

// One signing key per cohort. The issuer cannot inspect the scope a client blinds.
export function issuer(privateKey: CryptoKey, tickets: Set<string>, cohort: Cohort) {
  const receipts = new Map<string, { blinded: string, result: Promise<string> }>()
  return {
    get count() { return receipts.size },
    async issue({ ticket, blinded }: IssueRequest, now: number) {
      if (!Number.isSafeInteger(now) || now >= cohort.expiresAt) return { error: 'expired' }
      if (!tickets.has(ticket)) return { error: 'unknown ticket' }
      const prior = receipts.get(ticket)
      if (prior && prior.blinded !== blinded) return { error: 'ticket used' }
      // Reserve before yielding. Concurrent identical requests share the in-flight signature.
      const result = prior?.result ?? suite.blindSign(privateKey, hexToBytes(blinded)).then(bytesToHex)
      if (!prior) receipts.set(ticket, { blinded, result })
      return { signed: await result }
    },
  }
}

async function applicant(publicKey: CryptoKey, ticket: string, cohort: Cohort) {
  const pending = await prepare(publicKey, cohort)
  return {
    request: { ticket, blinded: pending.blinded },
    unblind: (signed: string) => unblind(publicKey, cohort, pending, signed),
    present: (credential: Credential, challenge: string) =>
      present(pending.secret, credential, challenge),
    rate(circle: TrustCircle, eventId: string, rank: number) {
      return contributeEventAssertion(circle, eventId, { rank }, pending.secret, circle.members.indexOf(pending.pubkey))
    },
  }
}

export function registrar(publicKey: CryptoKey, cohort: Cohort) {
  const challenge = randomId()
  const members = new Set<string>()
  return {
    challenge,
    roster: () => [...members],
    async redeem(request: Redemption, now: number) {
      const result = await verifyPresentation(publicKey, cohort, challenge, request, now)
      if (result !== 'valid') return result
      const { pubkey } = request
      // A credential can enrol only this key. Its roster entry also marks it spent.
      // Check and insert without awaiting, atomic only in this single worker.
      if (members.has(pubkey)) return 'used'
      members.add(pubkey)
      return 'enrolled'
    },
  }
}

// This step takes the roster and the members' ratings. It has no ticket or credential input.
function rateEvent(roster: string[], raters: Rate[], now: number) {
  const circle = createTrustCircle(roster)
  const note = signEvent({ kind: 1, tags: [], created_at: now, content: 'Local workshop notes' }, freshSecret())
  const ranks = [44, 72, 90]
  const ratings = raters.map((rate, i) => rate(circle, note.id, ranks[i]))
  const contributionBounds = { rank: { min: 0, max: 100, integer: true, required: true } }
  const template = aggregateEventContributions(circle, note.id, ratings, { aggregate: 'median', contributionBounds })
  const event = signEvent({ ...template, created_at: now }, freshSecret())
  const strict = validateAssertionStrict(event).valid
  if (!strict) throw new Error('Invalid NIP-85 event assertion')
  const parsed = parseAssertion(event)
  const proof = verifyProof(event, {
    expectedKind: NIP85_KINDS.EVENT, acceptedCircleIds: [circle.circleId],
    requireProofVersion: 'v2', requireAggregate: 'median', contributionBounds,
  })
  return {
    circleSize: circle.size, distinctSigners: proof.distinctSigners,
    proofValid: proof.valid && proof.distinctSigners === ranks.length,
    nip85: {
      kind: parsed.kind, subjectType: 'event' as const, metric: 'rank' as const,
      value: Number(parsed.metrics.rank), strict, signed: verifySignedEvent(event),
      standardReader: parsed.kind === NIP85_KINDS.EVENT && parsed.subject === note.id
        && Object.keys(parsed.metrics).length === 1 && parsed.metrics.rank === '72',
      tags: [...new Set(event.tags.map(([name]) => name))],
    },
  }
}

export async function runBlind(): Promise<BlindReport> {
  const now = 1_800_000_000
  const cohort = { scope: 'workshop-1', expiresAt: now + 600 }
  const { publicKey, privateKey } = await issuerKeyPair()
  const tickets = Array.from({ length: 3 }, randomId)
  const desk = issuer(privateKey, new Set(tickets), cohort)
  const gate = registrar(publicKey, cohort)
  const applicants = await Promise.all(tickets.map(ticket => applicant(publicKey, ticket, cohort)))
  const first = applicants[0].request
  const unknown = await desk.issue({ ...first, ticket: randomId() }, now)
  const [responses, retry, changed] = await Promise.all([
    Promise.all(applicants.map(person => desk.issue(person.request, now))),
    desk.issue({ ...first }, now),
    desk.issue({ ...first, blinded: applicants[1].request.blinded }, now),
  ])
  const later = await desk.issue({ ...first }, now)
  const credentials = await Promise.all(responses.map((response, i) => {
    if (!response.signed) throw new Error('Issuance failed')
    return applicants[i].unblind(response.signed)
  }))
  const requests = applicants.map((person, i) => person.present(credentials[i], gate.challenge))
  const request = requests[0]
  // Even a valid possession proof for a replacement key cannot move the credential to it.
  const substituted = applicants[1].present({ ...credentials[0], pubkey: requests[1].pubkey }, gate.challenge)
  const rejected = {
    unknownTicket: unknown.error === 'unknown ticket',
    secondRequest: changed.error === 'ticket used',
    wrongScope: await gate.redeem({ ...request, scope: 'workshop-2' }, now) === 'wrong scope',
    expired: (await desk.issue(first, cohort.expiresAt)).error === 'expired'
      && await gate.redeem(request, cohort.expiresAt) === 'expired',
    wrongKey: await gate.redeem(applicants[1].present(credentials[0], gate.challenge), now) === 'wrong key',
    tamperedToken: await gate.redeem(substituted, now) === 'bad credential',
    replay: false,
  }

  // Finish issuance before redeeming, in a different order. Race two copies of the first token.
  for (const item of requests.slice(1).reverse()) {
    if (await gate.redeem(item, now) !== 'enrolled') throw new Error('Enrolment failed')
  }
  const race = await Promise.all([gate.redeem(request, now), gate.redeem({ ...request }, now)])
  rejected.replay = race.includes('enrolled') && race.includes('used') && await gate.redeem(request, now) === 'used'
  const roster = gate.roster()
  return {
    issuerFields: Object.keys(first), registrarFields: Object.keys(request),
    issued: desk.count, retryMatched: responses[0].signed === retry.signed && retry.signed === later.signed,
    enrolled: roster.length, rejected, ...rateEvent(roster, applicants.map(person => person.rate), now),
  }
}
