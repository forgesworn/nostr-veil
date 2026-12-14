import { expect, it } from 'vitest'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { createTrustCircle, verifySignedEvent, verifyProof } from 'nostr-veil'
import { openWindow, requestSubject } from '../../demo/src/site/collective-requests.js'

it('matches the published KithMoot 0.1.1 collective request subjects', () => {
  const window = '1'.repeat(64)
  expect(requestSubject(window, 'recap')).toBe('0e9e9e00ec6a58e283dfceebcba9491a6f397a27b3947a3ed858e675f6b88cff')
  expect(requestSubject(window, 'break')).toBe('5182d38765f85518bdf7342f25a7378613c9f053db11f6682b74c4953631655d')
  expect(requestSubject(window, 'ballot')).toBe('492c82e5fcd4a49943a903507c50c70032d7538a864d3ce7b6ae9eee1e85e5ed')
  expect(requestSubject(window, 'follow-up')).toBe('4fa98195c9e6992755dfd926705e4108f0bbf9cfe0412f07af7754e1ad813572')
})

it('keeps requests separate, counts a retry once and releases only a completed proof', () => {
  const round = openWindow(100)
  expect(round.submit('recap', false, 101)).toEqual({ count: 1, duplicate: false })
  expect(round.submit('recap', true, 102)).toEqual({ count: 1, duplicate: true })
  expect(round.submit('break', false, 103)).toEqual({ count: 1, duplicate: false })
  expect(round.submit('recap', false, 104)).toEqual({ count: 2, duplicate: false })
  const { packet } = round.submit('recap', false, 399)
  expect(packet).toBeDefined()
  expect(round.submit('recap', false, 399).packet).toEqual(packet)
  expect(round.submit('break', false, 399).count).toBe(2)
  expect(() => round.submit('break', false, 400)).toThrow()
  expect(() => round.submit('recap', false, 400)).toThrow()
  expect(() => round.submit('follow-up', false, 99)).toThrow()
})

it.each([['recap', 3], ['break', 3], ['ballot', 5], ['follow-up', 3]] as const)(
  'independently checks the signed proposal and the %s proof', (action, target) => {
    const round = openWindow(100)
    for (let i = 1; i < target; i++) expect(round.submit(action, false, 101).packet).toBeUndefined()
    const { packet, comparisons } = round.submit(action, false, 102)
    expect(comparisons).toEqual({ other: action === 'recap' ? 'break' : 'recap', wrongRequest: false, afterClose: false })
    const { proposal, result } = packet!
    expect(Object.keys(packet!).sort()).toEqual(['proposal', 'result'])
    expect(verifySignedEvent(proposal)).toBe(true)
    expect(proposal.kind).toBe(20479)
    const [purpose,,, publisher,, roster, circleId, audience, expires, rules] = JSON.parse(proposal.content)
    expect(purpose).toBe('kithmoot-collective-v1')
    expect(roster).toHaveLength(8)
    expect(createTrustCircle(roster).circleId).toBe(circleId)
    expect(audience).toBe('room')
    expect(expires).toBe(400)
    expect(rules.map(([id, n]: [string, number]) => [id, n])).toEqual([['recap',3],['break',3],['ballot',5],['follow-up',3]])
    expect(verifySignedEvent(result)).toBe(true)
    expect(result.pubkey).toBe(publisher)
    const subject = bytesToHex(sha256(utf8ToBytes(JSON.stringify([purpose, proposal.id, action]))))
    expect(result.tags).toContainEqual(['d', subject])
    expect(result.tags).toContainEqual(['rank', String(target)])
    expect(verifyProof(result, { expectedKind: 30383, acceptedCircleIds: [circleId], requireAggregate: 'sum' }))
      .toMatchObject({ valid: true, distinctSigners: target })
    expect(round.accepts(action, result, 102)).toBe(true)
    expect(round.accepts(action === 'recap' ? 'break' : 'recap', result, 102)).toBe(false)
    expect(round.accepts(action, result, 400)).toBe(false)
    expect(round.accepts(action, { ...result, content: 'changed' }, 102)).toBe(false)
    expect(openWindow(100).accepts(action, result, 102)).toBe(false)
  })
