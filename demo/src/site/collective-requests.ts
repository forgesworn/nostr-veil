import { schnorr } from '@noble/curves/secp256k1.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils.js'
import {
  aggregateEventContributions, CO_SIGNED_ADVISORIES_STATEMENTS_PROFILE, contributeEventAssertion,
  createDeploymentPolicy, createTrustCircle, signEvent, verifyDeploymentPolicy, verifySignedEvent,
  type Contribution, type SignedEvent,
} from 'nostr-veil'
import { choices, type Action } from './requests.js'

const purpose = 'kithmoot-collective-v1'
const randomId = () => bytesToHex(randomBytes(32))
const units = { proofVersion: 'v2', aggregate: 'sum',
  contributionBounds: { rank: { min: 1, max: 1, integer: true, required: true } } } as const

export function requestSubject(windowId: string, action: Action) {
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify([purpose, windowId, action]))))
}

function key() {
  const secret = schnorr.utils.randomSecretKey()
  return { pubkey: bytesToHex(schnorr.getPublicKey(secret)), secret: bytesToHex(secret) }
}

export interface Progress {
  count: number
  duplicate: boolean
  comparisons?: { other: Action, wrongRequest: boolean, afterClose: boolean }
  packet?: { proposal: SignedEvent, result: SignedEvent }
}

// Local rehearsal. One worker plays the keeper, operator and members.
// Room and ticket binding are disposable stand-ins. There is no transport.
export function openWindow(start: number) {
  const keeper = key()
  const service = key()
  const keys = Array.from({ length: 8 }, key)
  const circle = createTrustCircle(keys.map(member => member.pubkey))
  const rules = choices.map(({ id, target, statement }) => [id, target, statement])
  const content = JSON.stringify([purpose, randomId(), randomId(), service.pubkey, randomId(),
    circle.members, circle.circleId, 'room', start + 300, rules])
  const proposal = signEvent({ kind: 20479, tags: [], created_at: start, content }, keeper.secret)
  if (!verifySignedEvent(proposal)) throw Error('Invalid proposal')
  const requests = new Map(choices.map(choice => [choice.id, {
    ...choice, offers: new Map<string, Contribution>(), result: undefined as SignedEvent | undefined,
  }]))
  const active = (now: number) => Number.isSafeInteger(now) && now >= start && now < start + 300

  function accepts(action: Action, result: SignedEvent, now: number) {
    const choice = requests.get(action)
    if (!choice || !active(now) || result.created_at < start || result.created_at > now
      || result.content !== '' || result.tags.some(tag => tag[0] === 'veil-scope')) return false
    const policy = createDeploymentPolicy(CO_SIGNED_ADVISORIES_STATEMENTS_PROFILE, {
      expectedSubject: requestSubject(proposal.id, action), acceptedCircleIds: [circle.circleId],
      acceptedPublishers: [service.pubkey], minDistinctSigners: choice.target, maxAgeSeconds: 300, maxFutureSeconds: 0,
    })
    const check = verifyDeploymentPolicy(result, policy, { now, limits: { maxRingSize: 8 } })
    return check.valid && check.profileVerification.events[0].proof.distinctSigners === choice.target
  }

  function submit(action: Action, repeat: boolean, now: number): Progress {
    const choice = requests.get(action)
    if (!choice || !active(now)) throw Error('Unknown or expired request')
    const { offers, target } = choice
    if (!choice.result) {
      const member = keys[repeat ? 0 : offers.size]
      const subject = requestSubject(proposal.id, action)
      const offer = contributeEventAssertion(circle, subject, { rank: 1 }, member.secret,
        circle.members.indexOf(member.pubkey), { proofVersion: 'v2' })
      if (offers.has(offer.keyImage)) return { count: offers.size, duplicate: true }
      offers.set(offer.keyImage, offer)
      if (offers.size < target) return { count: offers.size, duplicate: false }
      const template = aggregateEventContributions(circle, subject, [...offers.values()], units)
      const result = signEvent({ ...template, created_at: now }, service.secret)
      if (!accepts(action, result, now)) throw Error('Request failed verification')
      choice.result = result
    }
    const result = choice.result
    const other = action === 'recap' ? 'break' : 'recap'
    return {
      count: target, duplicate: false, packet: { proposal, result },
      comparisons: { other, wrongRequest: accepts(other, result, now), afterClose: accepts(action, result, start + 300) },
    }
  }

  return { submit, accepts }
}
