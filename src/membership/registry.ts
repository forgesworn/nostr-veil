import { bytesToHex, randomBytes } from '@noble/hashes/utils.js'
import { computeCircleId } from '../proof/circle.js'
import { createCircleManifest, type CircleManifest } from '../profiles/manifest.js'
import { checkHex, checkNumber, checkPubkey, commitment, readData, readRequest, validSignature } from './signatures.js'
import type {
  MembershipAction, MembershipIntent, MembershipPolicy, MembershipRecord, MembershipRegistry,
  MembershipRequest, MembershipSeat, MembershipSignature,
} from './types.js'

const clock = () => Math.floor(Date.now() / 1000)
const randomId = () => bytesToHex(randomBytes(32))

function checkTime(state: MembershipRegistry, now: number): void {
  checkNumber(now)
  if (state.version !== 1 || now < state.changedAt) throw new Error('Unknown registry version or time before last decision')
}

function checkSeat(policy: MembershipPolicy, { pubkey, seatId }: MembershipSeat): void {
  checkPubkey(pubkey)
  checkHex(seatId)
  if (pubkey === policy.registrar || pubkey === policy.reviewer) throw new Error('Keep authority keys separate')
}

/** Bootstrap once from keys and entitlements checked by the founders outside Veil. */
export function createMembershipRegistry(
  options: MembershipPolicy & { founders: readonly MembershipSeat[] }, now = clock(),
): MembershipRegistry {
  const { name, purpose, profileIds, registrar, reviewer, sponsorsRequired, termSeconds, requestSeconds, founders } = readData(options)
  checkPubkey(registrar)
  checkPubkey(reviewer)
  if (registrar === reviewer) throw new Error('The reviewer must have a separate key')
  for (const value of [now, sponsorsRequired, termSeconds, requestSeconds]) checkNumber(value)
  if (!requestSeconds || requestSeconds >= termSeconds) throw new Error('Use a positive request window shorter than a term')
  if (!Array.isArray(founders) || founders.length < 2 || sponsorsRequired >= founders.length) {
    throw new Error('At least two founders and enough other members to sponsor a renewal are required')
  }
  const expiresAt = now + termSeconds
  const first = createCircleManifest({
    name, purpose, profileIds, members: founders.map(f => f.pubkey), issuedAt: now, expiresAt,
  })
  const policy = Object.freeze({
    name, purpose, profileIds: first.profileIds, registrar, reviewer, sponsorsRequired, termSeconds, requestSeconds,
  })
  const seats = new Set<string>()
  const records = founders.map(({ pubkey, seatId }) => {
    checkSeat(policy, { pubkey, seatId })
    if (seats.has(seatId)) throw new Error('Duplicate founding seat')
    seats.add(seatId)
    return Object.freeze({ pubkey, seatId, status: 'member' as const, expiresAt })
  })
  return Object.freeze({
    version: 1, id: randomId(), revision: 0, changedAt: now, rosterIssuedAt: now, policy,
    records: Object.freeze(records), lastCircleId: first.circleId, supersedes: null,
  })
}

function active(records: readonly MembershipRecord[], now: number): string[] {
  return records.filter(r => r.status === 'member' && r.expiresAt !== null && r.expiresAt >= now)
    .map(r => r.pubkey).sort()
}

// Expiry can change the roster between writes. Preserve the last usable ID
// across a pause, even when several terms end between reads.
function roster(state: MembershipRegistry, now: number) {
  checkTime(state, now)
  let issuedAt = state.rosterIssuedAt
  let expiresAt = Infinity
  for (const r of state.records) {
    if (r.status !== 'member' || r.expiresAt === null) continue
    if (r.expiresAt < now) issuedAt = Math.max(issuedAt, r.expiresAt + 1)
    else expiresAt = Math.min(expiresAt, r.expiresAt)
  }
  const members = active(state.records, now)
  const hash = computeCircleId(members)
  let { lastCircleId, supersedes } = state
  if (issuedAt > state.rosterIssuedAt && members.length >= 2) {
    supersedes = computeCircleId(active(state.records, issuedAt - 1))
    lastCircleId = hash
  } else if (members.length < 2) {
    // The second latest term ended at the last instant two keys were active.
    const ends = state.records.flatMap(r => r.expiresAt === null ? [] : [r.expiresAt]).sort((a, b) => b - a)
    if (ends.length >= 2 && ends[1] >= state.rosterIssuedAt) lastCircleId = computeCircleId(active(state.records, ends[1]))
  }
  return { members, hash, issuedAt, expiresAt, lastCircleId, supersedes }
}

/** Only this projection is intended for publication. A pause returns undefined. */
export function membershipManifest(state: MembershipRegistry, now = clock()): CircleManifest | undefined {
  const { members, issuedAt, expiresAt, supersedes, hash } = roster(state, now)
  if (members.length < 2 || expiresAt <= issuedAt) return undefined
  const { name, purpose, profileIds } = state.policy
  return createCircleManifest({
    name, purpose, profileIds, members, issuedAt, expiresAt,
    ...(supersedes && supersedes !== hash ? { supersedes: [supersedes] } : {}),
  })
}

function checkAction(
  state: MembershipRegistry, action: MembershipAction, seat: MembershipSeat, at: number,
): void {
  checkSeat(state.policy, seat)
  const record = state.records.find(r => r.pubkey === seat.pubkey || r.seatId === seat.seatId)
  if (record && (record.pubkey !== seat.pubkey || record.seatId !== seat.seatId)) {
    throw new Error('Seat or key already assigned')
  }
  const member = record?.status === 'member' && record.expiresAt !== null && record.expiresAt >= at
  switch (action) {
    case 'join':
      if (!record || record.status === 'cleared' || (record.status === 'member' && !member)) return
      break
    case 'renew':
      if (member && at + state.policy.termSeconds > record.expiresAt!) return
      break
    case 'revoke':
      if (member) return
      break
    case 'appeal':
      if (record?.status === 'refused' || record?.status === 'revoked') return
      break
  }
  throw new Error('Action unavailable for this seat')
}

function termEndsAt(state: MembershipRegistry, action: MembershipAction, at: number): number | null {
  return action === 'join' || action === 'renew' ? at + state.policy.termSeconds : null
}

/** Give the applicant the request and the registrar's invite signature, never the seatId. */
export function createMembershipRequest(
  state: MembershipRegistry, action: MembershipAction, seat: MembershipSeat, now = clock(),
): MembershipRequest {
  const { hash } = roster(state, now)
  const applicant = readData(seat)
  checkAction(state, action, applicant, now)
  const nonce = randomId()
  const request: MembershipRequest = {
    version: 1, registryId: state.id, revision: state.revision, rosterHash: hash, action, pubkey: applicant.pubkey,
    seatCommitment: commitment(nonce, applicant.seatId), nonce, issuedAt: now, expiresAt: now + state.policy.requestSeconds,
    termEndsAt: termEndsAt(state, action, now), sponsorsRequired: state.policy.sponsorsRequired,
  }
  readRequest(request)
  return Object.freeze(request)
}

function decision(
  policy: MembershipPolicy, request: MembershipRequest, members: string[], input: readonly MembershipSignature[],
): MembershipRecord['status'] {
  if (!Array.isArray(input) || input.length > 3 + policy.sponsorsRequired) throw new Error('Invalid signature list')
  const signatures = readData(input)
  const roles = new Map<MembershipIntent, string>()
  const sponsors = new Set<string>()
  for (const signed of signatures) {
    if (!validSignature(request, signed)) throw new Error('Invalid membership signature')
    if (signed.intent === 'sponsor') {
      if (!members.includes(signed.pubkey) || signed.pubkey === request.pubkey || sponsors.has(signed.pubkey)) {
        throw new Error('Sponsors must be distinct current members other than the applicant')
      }
      sponsors.add(signed.pubkey)
    } else {
      if (roles.has(signed.intent)) throw new Error('Repeated membership intent')
      roles.set(signed.intent, signed.pubkey)
    }
  }
  const { registrar, reviewer, sponsorsRequired } = policy
  const { action, pubkey } = request
  if (action === 'revoke') {
    if (signatures.length === 1 && roles.get('revoke') === registrar) return 'revoked'
  } else if (action === 'appeal') {
    if (signatures.length === 2 && roles.get('appeal') === pubkey) {
      if (roles.get('uphold') === reviewer) return 'upheld'
      if (roles.get('overturn') === reviewer) return 'cleared'
    }
  } else if (roles.size === 3 && roles.get('invite') === registrar && roles.get('accept') === pubkey) {
    if (roles.get('eligible') === registrar && sponsors.size === sponsorsRequired) return 'member'
    if (action === 'join' && roles.get('refuse') === registrar && !sponsors.size) return 'refused'
  }
  throw new Error('Incorrect membership approvals')
}

/**
 * Pure transition. Persist the returned private state atomically against the
 * input registry ID and revision before publishing a manifest or reporting success.
 */
export function applyMembershipDecision(
  state: MembershipRegistry, seatId: string, input: MembershipRequest,
  signatures: readonly MembershipSignature[], now = clock(),
): MembershipRegistry {
  const current = roster(state, now)
  const r = readRequest(input)
  if (r.registryId !== state.id || r.revision !== state.revision || r.rosterHash !== current.hash
    || r.issuedAt < Math.max(state.changedAt, current.issuedAt) || r.issuedAt > now || now > r.expiresAt
    || r.expiresAt !== r.issuedAt + state.policy.requestSeconds
    || r.termEndsAt !== termEndsAt(state, r.action, r.issuedAt)
    || r.sponsorsRequired !== state.policy.sponsorsRequired || r.seatCommitment !== commitment(r.nonce, seatId)) {
    throw new Error('Request does not match this seat, policy, time or current roster')
  }
  const seat = { pubkey: r.pubkey, seatId }
  checkAction(state, r.action, seat, r.issuedAt)
  const status = decision(state.policy, r, current.members, signatures)
  const record = Object.freeze({ ...seat, status, expiresAt: status === 'member' ? r.termEndsAt : null })
  const records = Object.freeze([...state.records.filter(old => old.seatId !== seatId), record])
  checkNumber(state.revision + 1)
  const next = { ...state, revision: state.revision + 1, changedAt: now, records }
  // A refusal may replace the expired record from which we just derived
  // the last roster change. Preserve that history without dating the refusal publicly.
  if (status !== 'member' && status !== 'revoked') {
    return Object.freeze({
      ...next, rosterIssuedAt: current.issuedAt, lastCircleId: current.lastCircleId, supersedes: current.supersedes,
    })
  }
  const members = active(records, now)
  const lastCircleId = members.length >= 2 ? computeCircleId(members) : current.lastCircleId
  const supersedes = lastCircleId === current.lastCircleId ? current.supersedes : current.lastCircleId
  return Object.freeze({ ...next, rosterIssuedAt: now, lastCircleId, supersedes })
}
