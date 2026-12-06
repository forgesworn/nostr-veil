import { mkdtempSync, rmSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { join } from 'node:path'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { describe, expect, it } from 'vitest'
import { createAnonymousAdmissionGate, signEvent } from '../../src/index.js'
import type { AdmissionChallenge } from '../../src/profiles/index.js'

const firstSecond = 1_800_000_000
const publicOrigin = 'https://community.example'
const privateKey = (byte: string) => byte.repeat(32)
const pubkey = (key: string) => bytesToHex(schnorr.getPublicKey(hexToBytes(key)))
const member = privateKey('31')
const roster = [member, privateKey('32'), privateKey('33')].map(pubkey)
const firstSession = privateKey('41')
const secondSession = privateKey('42')

async function post(origin: string, path: string, body: string, authorization?: string) {
  const response = await fetch(origin + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(authorization ? { Authorization: authorization } : {}) },
    body,
  })
  return { status: response.status, value: await response.json() }
}

describe.skipIf(!isBuiltin('node:sqlite'))('anonymous community writes over HTTP', () => {
  it('admits one session, enforces staged writes and keeps revocation after a restart', async () => {
    const { startAnonymousAdmissionCommunity, buildCommunityPostAuthorization } = await import('../../examples/anonymous-admission-community.js')
    const dir = mkdtempSync(join(process.cwd(), '.anonymous-admission-test-'))
    let now = firstSecond
    const gate = createAnonymousAdmissionGate({
      audience: `community:${publicOrigin}`, members: roster, startsAt: now, endsAt: now + 300,
    })
    const options = {
      gate, databasePath: join(dir, 'community.sqlite'), publicOrigin,
      now: () => now, writeDelaySeconds: 10, writesPerMinute: 1,
    }
    const running: Array<Awaited<ReturnType<typeof startAnonymousAdmissionCommunity>>> = []
    async function start() {
      const server = await startAnonymousAdmissionCommunity(options)
      running.push(server)
      return server
    }
    let community: Awaited<ReturnType<typeof start>>

    async function requestFor(key: string) {
      const response = await post(community.origin, '/challenge', JSON.stringify({ sessionPubkey: pubkey(key) }))
      expect(response.status).toBe(201)
      return gate.createRequest(response.value as AdmissionChallenge, key, member, now)
    }
    function authorization(key: string, body: string, url = community.postUrl) {
      const event = signEvent(buildCommunityPostAuthorization(url, body, now), key)
      return 'Nostr ' + Buffer.from(JSON.stringify(event)).toString('base64')
    }

    try {
      community = await start()
      const changedRoster = createAnonymousAdmissionGate({
        audience: gate.audience, startsAt: gate.startsAt, endsAt: gate.endsAt,
        members: [...roster.slice(0, 2), pubkey(privateKey('34'))],
      })
      await expect(startAnonymousAdmissionCommunity({ ...options, gate: changedRoster })).rejects.toThrow(/different approved roster/)
      const first = await requestFor(firstSession)
      const second = await requestFor(secondSession)
      const contenders = [first, second]
      const otherWorker = await start()
      const results = await Promise.all([
        post(community.origin, '/admit', JSON.stringify(first)),
        post(otherWorker.origin, '/admit', JSON.stringify(second)),
      ])
      await otherWorker.close()
      expect(results.map(result => result.status).sort()).toEqual([201, 409])
      const admittedIndex = results.findIndex(result => result.status === 201)
      const acceptedSession = admittedIndex === 0 ? firstSession : secondSession
      const rejectedSession = admittedIndex === 0 ? secondSession : firstSession
      const acceptedRequest = contenders[admittedIndex]

      expect(await post(community.origin, '/admit', JSON.stringify(acceptedRequest)))
        .toEqual({ status: 409, value: { reason: 'challenge-unavailable' } })
      const body = JSON.stringify({ text: 'First private community post' })
      expect((await post(community.origin, '/posts', body, authorization(rejectedSession, body))).status).toBe(403)
      expect(await post(community.origin, '/posts', body, authorization(acceptedSession, body)))
        .toEqual({ status: 403, value: { reason: 'write-delay' } })
      now += 10

      const auth = authorization(acceptedSession, body)
      const altered = JSON.stringify({ text: 'Altered payload' })
      expect((await post(community.origin, '/posts', altered, auth)).status).toBe(401)
      expect((await post(community.origin, '/posts', body, authorization(acceptedSession, body, 'https://other.example/posts'))).status).toBe(401)
      const writes = await Promise.all([post(community.origin, '/posts', body, auth), post(community.origin, '/posts', body, auth)])
      expect(writes.map(result => result.status).sort()).toEqual([201, 409])
      expect(await post(community.origin, '/posts', altered, authorization(acceptedSession, altered)))
        .toEqual({ status: 429, value: { reason: 'rate-limited' } })

      await community.close()
      community = await start()
      expect(await post(community.origin, '/posts', body, auth)).toEqual({ status: 409, value: { reason: 'replayed' } })
      now += 60
      const followUp = JSON.stringify({ text: 'Still admitted after the restart' })
      expect((await post(community.origin, '/posts', followUp, authorization(acceptedSession, followUp))).status).toBe(201)
      expect(community.listPosts().map(item => item.text)).toEqual(['First private community post', 'Still admitted after the restart'])
      expect(community.revokeSession(pubkey(acceptedSession))).toBe(true)

      await community.close()
      community = await start()
      now += 1
      expect(await post(community.origin, '/posts', followUp, authorization(acceptedSession, followUp)))
        .toEqual({ status: 403, value: { reason: 'revoked' } })
      const replacement = await requestFor(privateKey('43'))
      expect(await post(community.origin, '/admit', JSON.stringify(replacement)))
        .toEqual({ status: 403, value: { reason: 'revoked' } })
      expect(community.listPosts()).toHaveLength(2)
    } finally {
      await Promise.all(running.map(server => server.close()))
      rmSync(dir, { recursive: true, force: true })
    }
  }, 15_000)

  it('refuses unissued challenges and closes redemption and writes at period end', async () => {
    const { startAnonymousAdmissionCommunity, buildCommunityPostAuthorization } = await import('../../examples/anonymous-admission-community.js')
    let now = firstSecond
    const gate = createAnonymousAdmissionGate({
      audience: `community:${publicOrigin}`, members: roster, startsAt: now, endsAt: now + 30,
    })
    const community = await startAnonymousAdmissionCommunity({
      gate, databasePath: ':memory:', publicOrigin, now: () => now, writeDelaySeconds: 0, writesPerMinute: 2,
    })
    try {
      const fabricated = gate.createChallenge(pubkey(firstSession), now)
      const unissued = gate.createRequest(fabricated, firstSession, member, now)
      expect(await post(community.origin, '/admit', JSON.stringify(unissued)))
        .toEqual({ status: 409, value: { reason: 'challenge-unavailable' } })
      const response = await post(community.origin, '/challenge', JSON.stringify({ sessionPubkey: pubkey(firstSession) }))
      const issued = gate.createRequest(response.value as AdmissionChallenge, firstSession, member, now)
      expect((await post(community.origin, '/admit', JSON.stringify(issued))).status).toBe(201)

      const next = await post(community.origin, '/challenge', JSON.stringify({ sessionPubkey: pubkey(secondSession) }))
      const pending = gate.createRequest(next.value as AdmissionChallenge, secondSession, privateKey('32'), now)
      now += 30
      expect((await post(community.origin, '/admit', JSON.stringify(pending))).status).toBe(409)
      const body = JSON.stringify({ text: 'Too late to write' })
      const auth = signEvent(buildCommunityPostAuthorization(community.postUrl, body, now), firstSession)
      expect((await post(community.origin, '/posts', body, 'Nostr ' + Buffer.from(JSON.stringify(auth)).toString('base64'))).status).toBe(403)
      expect(community.listPosts()).toEqual([])
    } finally {
      await community.close()
    }
  }, 15_000)
})
