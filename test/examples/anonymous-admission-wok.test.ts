import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { describe, expect, it, vi } from 'vitest'
import { createAnonymousAdmissionGate, prepareAdmissionPresentation, signEvent } from '../../src/index.js'
import type { AdmissionChallenge, AnonymousAdmissionGateWithPresentation } from '../../src/profiles/index.js'

const memberKey = '31'.repeat(32)
const roomId = 'ab'.repeat(32)
const pubkey = (key: string) => bytesToHex(schnorr.getPublicKey(hexToBytes(key)))
const inviterPubkey = pubkey('51'.repeat(32))
const roster = [memberKey, '32'.repeat(32), '33'.repeat(32)].map(pubkey)
const unixSeconds = () => Math.floor(Date.now() / 1000)

function device(key: string) {
  return {
    pubkey: pubkey(key),
    signDigest: (digest: string) => bytesToHex(schnorr.sign(hexToBytes(digest), hexToBytes(key))),
    signEvent: (event: Parameters<typeof signEvent>[0]) => signEvent(event, key),
  }
}

const session = device('41'.repeat(32))
const outsider = device('42'.repeat(32))

function gateFor(startsAt: number) {
  return createAnonymousAdmissionGate({ audience: `wok-room:${roomId}`, members: roster, startsAt, endsAt: startsAt + 300 })
}

async function admit(origin: string, gate: AnonymousAdmissionGateWithPresentation, now: () => number, signer = session) {
  const post = (path: string, input: unknown) => fetch(origin + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  })
  const issued = await post('/challenge', { sessionPubkey: signer.pubkey })
  expect(issued.status).toBe(201)
  const challenge = await issued.json() as AdmissionChallenge
  const createdAt = now()
  const { payload, digest } = prepareAdmissionPresentation(challenge, {
    expectedApplicantPubkey: signer.pubkey, expectedAudience: gate.audience, createdAt,
  })
  const request = gate.createRequestFromPresentation(challenge, { ...payload, signature: signer.signDigest(digest) }, memberKey, createdAt)
  const result = await post('/admit', request)
  return { status: result.status, body: await result.json() }
}

describe.skipIf(!isBuiltin('node:sqlite') || process.platform === 'win32')('private admission to a Wok room', () => {
  it('renews a bounded snapshot of session keys with staged writes and stops renewing on close', async () => {
    const { startAnonymousAdmissionCommunity } = await import('../../examples/anonymous-admission-community.js')
    const dir = mkdtempSync(join(process.cwd(), '.wok-admission-'))
    const controlSocket = join(dir, 'relay.sock')
    const snapshots: unknown[] = []
    let acknowledge = true
    let loseReceipt = false
    const control = createServer({ allowHalfOpen: true }, socket => {
      let body = ''
      socket.setEncoding('utf8')
      socket.on('data', chunk => { body += chunk })
      socket.on('end', () => {
        snapshots.push(JSON.parse(body))
        if (loseReceipt) return socket.end()
        socket.end(JSON.stringify(acknowledge ? { v: 1, ok: true, result: { leaseSeconds: 15 } } : { v: 1, ok: false }))
      })
    })
    let now = 1_800_000_000
    const gate = gateFor(now)
    let community: Awaited<ReturnType<typeof startAnonymousAdmissionCommunity>> | undefined
    try {
      await once(control.listen(controlSocket), 'listening')
      community = await startAnonymousAdmissionCommunity({
        gate, databasePath: ':memory:', now: () => now, writeDelaySeconds: 10, writesPerMinute: 1,
        wokRoom: { controlSocket, roomId, inviterPubkey },
      })
      const sync = community.relay?.sync
      expect(sync).toBeTypeOf('function')
      const room = { room: roomId, inviter: inviterPubkey, ends: gate.endsAt }
      const snapshot = (grants: unknown[], rooms = [room]) => ({ v: 1, op: 'sync', rooms, grants })
      expect(snapshots.at(-1)).toEqual(snapshot([]))

      const admitted = await admit(community.origin, gate, () => now)
      expect(admitted).toEqual({ status: 201, body: { sessionPubkey: session.pubkey, expiresAt: gate.endsAt } })
      const grant = { room: roomId, device: session.pubkey, read: true }
      await vi.waitFor(() => expect(snapshots.at(-1)).toEqual(snapshot([{ ...grant, expires: now + 15, write: false }])), { timeout: 5000 })
      expect(JSON.stringify(snapshots)).not.toContain(pubkey(memberKey))

      now += 10
      await sync!()
      expect(snapshots.at(-1)).toEqual(snapshot([{ ...grant, expires: now + 15, write: true }]))

      loseReceipt = true
      await expect(sync!()).rejects.toThrow(/Wok room synchronisation failed/)
      loseReceipt = false
      const sendsBeforeExpiry = snapshots.length
      await expect(sync!()).rejects.toThrow(/earlier grants may still be active/)
      expect(snapshots).toHaveLength(sendsBeforeExpiry)
      now += 15
      await sync!()
      expect(snapshots.at(-1)).toEqual(snapshot([{ ...grant, expires: now + 15, write: true }]))

      now = gate.endsAt - 1
      await sync!()
      expect(snapshots.at(-1)).toEqual(snapshot([{ ...grant, expires: gate.endsAt, write: true }]))
      expect(community.revokeSession(session.pubkey)).toBe(true)
      acknowledge = false
      await expect(sync!()).rejects.toThrow(/Wok room synchronisation failed/)
      acknowledge = true
      await sync!()
      expect(snapshots.at(-1)).toEqual(snapshot([]))
      now = gate.endsAt
      await sync!()
      expect(snapshots.at(-1)).toEqual(snapshot([], []))
    } finally {
      acknowledge = true
      loseReceipt = false
      now = gate.endsAt
      try {
        await community?.close()
      } finally {
        await new Promise<void>(resolve => control.close(() => resolve()))
        rmSync(dir, { recursive: true, force: true })
      }
    }
    expect(snapshots.at(-1)).toEqual({ v: 1, op: 'sync', rooms: [], grants: [] })
  }, 12_000)

  it.skipIf(!process.env.WOK_ROOMD_BIN)('authenticates and writes over Wok WebSockets, then enforces durable withdrawal', async () => {
    const { startAnonymousAdmissionCommunity } = await import('../../examples/anonymous-admission-community.js')
    const probe = createServer()
    await once(probe.listen(0, '127.0.0.1'), 'listening')
    const address = probe.address()
    if (!address || typeof address === 'string') throw new Error('Test listener did not open')
    await new Promise<void>(resolve => probe.close(() => resolve()))

    const dir = mkdtempSync(join(process.cwd(), '.wok-admission-'))
    const controlSocket = join(dir, 'relay.sock')
    const listen = `127.0.0.1:${address.port}`
    const url = `ws://${listen}/events`
    let offset = 0
    const now = () => unixSeconds() + offset
    const gate = gateFor(now())
    const options = {
      gate, databasePath: join(dir, 'admission.sqlite'), now, writeDelaySeconds: 10, writesPerMinute: 1,
      wokRoom: { controlSocket, roomId, inviterPubkey },
    }
    const sockets: WebSocket[] = []
    let community: Awaited<ReturnType<typeof startAnonymousAdmissionCommunity>> | undefined
    let stopRelay: (() => Promise<void>) | undefined

    async function startRelay() {
      const child = spawn(process.env.WOK_ROOMD_BIN!, [
        '--data', join(dir, 'rooms'), '--control', controlSocket, '--url', url, '--listen', listen,
        '--max-bytes', String(64 * 1024 * 1024), '--min-free-bytes', '1', '--max-rooms', '1', '--local-test',
      ], { stdio: ['ignore', 'ignore', 'pipe'] })
      const exited = new Promise<void>(resolve => child.once('close', () => resolve()))
      stopRelay = async () => {
        child.kill()
        await exited
      }
      let stderr = ''
      child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
      await once(child, 'spawn')
      await vi.waitFor(() => expect(existsSync(controlSocket), stderr).toBe(true))
    }

    async function connect(signer: ReturnType<typeof device>) {
      const socket = new WebSocket(url)
      sockets.push(socket)
      const frames: unknown[][] = []
      socket.addEventListener('message', event => { frames.push(JSON.parse(event.data)) })
      const next = async () => {
        await vi.waitFor(() => expect(frames.length).toBeGreaterThan(0), { timeout: 2000, interval: 10 })
        return frames.shift()
      }
      const send = (frame: unknown[]) => socket.send(JSON.stringify(frame))
      const challenge = await next()
      expect(challenge).toEqual(['AUTH', expect.any(String)])
      const auth = signer.signEvent({
        kind: 22242, created_at: unixSeconds(), content: '',
        tags: [['relay', url], ['challenge', challenge![1] as string], ['room', roomId], ['mode', 'room']],
      })
      send(['AUTH', auth])
      const result = await next()
      expect(result?.slice(0, 2)).toEqual(['OK', auth.id])
      return { socket, allowed: result?.[2], send, next }
    }

    try {
      await startRelay()
      community = await startAnonymousAdmissionCommunity(options)
      expect((await connect(outsider)).allowed).toBe(false)
      expect((await admit(community.origin, gate, now)).status).toBe(201)
      await community.relay!.sync()
      const member = await connect(session)
      expect(member.allowed).toBe(true)

      const note = session.signEvent({
        kind: 1, created_at: unixSeconds(), content: 'A private room note', tags: [['expiration', String(gate.endsAt)]],
      })
      member.send(['EVENT', note])
      expect((await member.next())?.slice(0, 3)).toEqual(['OK', note.id, false])
      offset = 10
      await community.relay!.sync()
      member.send(['EVENT', note])
      expect((await member.next())?.slice(0, 3)).toEqual(['OK', note.id, true])

      await community.close()
      await vi.waitFor(() => expect(member.socket.readyState).toBe(WebSocket.CLOSED))
      await stopRelay!()
      await startRelay()
      expect((await connect(session)).allowed).toBe(false)
      community = await startAnonymousAdmissionCommunity(options)
      const restored = await connect(session)
      expect(restored.allowed).toBe(true)
      restored.send(['REQ', 'history', { ids: [note.id] }])
      expect(await restored.next()).toEqual(['EVENT', 'history', note])
      expect(await restored.next()).toEqual(['EOSE', 'history'])

      expect(community.revokeSession(session.pubkey)).toBe(true)
      await community.relay!.sync()
      await vi.waitFor(() => expect(restored.socket.readyState).toBe(WebSocket.CLOSED))
      await community.close()
      community = await startAnonymousAdmissionCommunity(options)
      expect((await connect(session)).allowed).toBe(false)
      expect((await admit(community.origin, gate, now, outsider)).body).toEqual({ reason: 'revoked' })
    } finally {
      for (const socket of sockets) socket.close()
      try {
        await community?.close()
      } finally {
        await stopRelay?.()
        rmSync(dir, { recursive: true, force: true })
      }
    }
  }, 15_000)
})
