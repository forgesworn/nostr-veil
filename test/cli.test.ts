import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { schnorr } from '@noble/curves/secp256k1.js'
import { bytesToHex, hexToBytes } from '@noble/hashes/utils.js'
import { aggregateContributions, contributeAssertion, createAdmissionPresentation, createAnonymousAdmissionGate, createTrustCircle } from '../src/index.js'
import type { AggregateName, AnonymousAdmissionRequest, ProofVerification } from '../src/index.js'

// The binary imports the built library, so these tests need `npm run build` first, as the example tests do

const members = ['11', '22', '33'].map(byte => {
  const priv = byte.repeat(32)
  return { priv, pub: bytesToHex(schnorr.getPublicKey(hexToBytes(priv))) }
})
const circle = createTrustCircle(members.map(member => member.pub))
const subject = 'dd'.repeat(32)

/** Three scores of 20, 20 and 95, published under the named aggregate. */
function published(aggregate: AggregateName): string {
  const contributions = [20, 20, 95].map((rank, index) => contributeAssertion(
    circle,
    subject,
    { rank },
    members[index].priv,
    circle.members.indexOf(members[index].pub),
    { proofVersion: 'v2' },
  ))
  return JSON.stringify(aggregateContributions(circle, subject, contributions, { aggregate }))
}

function cli(...args: string[]): { result: ProofVerification; status: number | null; stderr: string; stdout: string } {
  const run = spawnSync(process.execPath, ['bin/cli.js', ...args], { cwd: process.cwd(), encoding: 'utf8' })
  let result = {} as ProofVerification
  try {
    result = JSON.parse(run.stdout) as ProofVerification
  } catch {
    // Not every invocation prints JSON
  }
  return { result, status: run.status, stderr: run.stderr, stdout: run.stdout }
}

describe('nostr-veil verify --aggregate', () => {
  const asMax = published('max')

  it('accepts whichever aggregate the event names when none is required', () => {
    const { result, status } = cli('verify', asMax)

    expect(status).toBe(0)
    expect(result.valid).toBe(true)
  })

  it('rejects an event published under another aggregate than the one required', () => {
    const { result, status } = cli('verify', asMax, '--aggregate', 'median')

    expect(status).toBe(0)
    expect(result.valid).toBe(false)
    expect(result.errors).toEqual(['veil-agg is "max" but "median" is required'])
    expect(result.distinctSigners).toBe(3)
  })

  it('accepts the event under the aggregate it names', () => {
    expect(cli('verify', asMax, '--aggregate', 'max').result.valid).toBe(true)
    expect(cli('verify', published('median'), '--aggregate', 'median').result.valid).toBe(true)
  })

  it('combines with --kind in either order', () => {
    expect(cli('verify', asMax, '--kind', '30382', '--aggregate', 'max').result.valid).toBe(true)
    expect(cli('verify', asMax, '--aggregate', 'max', '--kind', '30382').result.valid).toBe(true)

    const wrongKind = cli('verify', asMax, '--aggregate', 'max', '--kind', '30383').result
    expect(wrongKind.valid).toBe(false)
  })

  it('refuses a name that is not a built-in aggregate', () => {
    for (const name of ['mode', 'custom', 'MEDIAN', '', 'toString']) {
      const { status, stderr, stdout } = cli('verify', asMax, '--aggregate', name)

      expect(status, name).toBe(1)
      expect(stderr, name).toContain('Error: --aggregate must be one of median, mean, sum, min or max')
      expect(stdout, name).toBe('')
    }
  })

  it('refuses the flag with no value', () => {
    const { status, stderr } = cli('verify', asMax, '--aggregate')

    expect(status).toBe(1)
    expect(stderr).toContain('Error: --aggregate must be one of median, mean, sum, min or max')
  })

  it('lists the flag in the usage text', () => {
    const { status, stdout } = cli('--help')

    expect(status).toBe(0)
    expect(stdout).toContain('[--aggregate fn]')
  })
})

describe('nostr-veil verify --max-signature-work', () => {
  const assertion = published('median')

  it('accepts a proof at the limit alongside the kind and aggregate checks', () => {
    const { status, result } = cli('verify', '--max-signature-work=9', assertion, '--kind', '30382', '--aggregate', 'median')

    expect(status).toBe(0)
    expect(result.valid).toBe(true)
    expect(result.distinctSigners).toBe(3)
  })

  it('refuses work above the limit before counting signatures, including a limit of zero', () => {
    for (const limit of ['8', '0']) {
      const { status, result } = cli('verify', assertion, '--max-signature-work', limit)

      expect(status).toBe(0)
      expect(result.valid).toBe(false)
      expect(result.distinctSigners).toBe(0)
      expect(result.errors).toEqual([`Proof signature work 9 exceeds the limit of ${limit}`])
    }
  })

  it('refuses a limit that is not a non-negative integer in the safe range', () => {
    for (const limit of ['', ' ', '-1', '9.5', '0x09', '9e0', 'Infinity', '9007199254740992']) {
      const { status, stderr, stdout } = cli('verify', assertion, '--max-signature-work', limit)

      expect(status, limit).toBe(1)
      expect(stderr, limit).toContain('Error: --max-signature-work must be a non-negative integer')
      expect(stdout, limit).toBe('')
    }
  })

  it('refuses missing and duplicate limits', () => {
    const missing = cli('verify', assertion, '--max-signature-work')
    const duplicate = cli('verify', assertion, '--max-signature-work=9', '--max-signature-work', '8')

    expect(missing.status).toBe(1)
    expect(missing.stderr).toContain('Error: --max-signature-work requires a value')
    expect(duplicate.status).toBe(1)
    expect(duplicate.stderr).toContain('Error: --max-signature-work given more than once')
  })

  it('lists the limit in the usage text', () => {
    expect(cli('--help').stdout).toContain('[--max-signature-work n]')
  })
})

// These options make the check stricter. An argument the command dropped in
// silence would let the proof verify without the check the caller asked for.
describe('nostr-veil verify arguments', () => {
  const asMax = published('max')
  const medianRequired = ['veil-agg is "max" but "median" is required']

  it('refuses an option it does not know', () => {
    for (const option of ['--agregate', '--Aggregate', '--aggregates', '-a', '--strict']) {
      const { status, stderr, stdout } = cli('verify', asMax, option, 'median')

      expect(status, option).toBe(1)
      expect(stderr, option).toContain(`Error: unknown option ${option}`)
      expect(stdout, option).toBe('')
    }
  })

  it('reads --aggregate=fn and --kind=n as it reads the spaced forms', () => {
    const { result, status } = cli('verify', asMax, '--aggregate=median')

    expect(status).toBe(0)
    expect(result.valid).toBe(false)
    expect(result.errors).toEqual(medianRequired)
    expect(cli('verify', asMax, '--aggregate=max', '--kind=30382').result.valid).toBe(true)
    expect(cli('verify', asMax, '--aggregate=max', '--kind=30383').result.valid).toBe(false)
  })

  it('takes the options before the event as well as after it', () => {
    const { result, status } = cli('verify', '--aggregate', 'median', asMax)

    expect(status).toBe(0)
    expect(result.errors).toEqual(medianRequired)
    expect(cli('verify', '--kind', '30382', asMax, '--aggregate', 'max').result.valid).toBe(true)
    expect(cli('verify', '--kind', '30383', asMax, '--aggregate', 'max').result.valid).toBe(false)
  })

  it('refuses an option given twice', () => {
    for (const options of [
      ['--aggregate', 'max', '--aggregate', 'median'],
      ['--aggregate=median', '--aggregate', 'median'],
      ['--kind', '30382', '--kind=30383'],
    ]) {
      const { status, stderr, stdout } = cli('verify', asMax, ...options)

      expect(status, options.join(' ')).toBe(1)
      expect(stderr, options.join(' ')).toMatch(/Error: --(aggregate|kind) given more than once/)
      expect(stdout, options.join(' ')).toBe('')
    }
  })

  it('refuses a second argument that is not an option', () => {
    const { status, stderr, stdout } = cli('verify', asMax, 'median')

    expect(status).toBe(1)
    expect(stderr).toContain('Error: verify takes one <event-json>')
    expect(stdout).toBe('')
  })

  it('refuses a --kind that is not written as a non-negative integer', () => {
    for (const kind of ['', ' ', '-1', '30382.5', 'abc', '0x7676', '3e4']) {
      const { status, stderr, stdout } = cli('verify', asMax, '--kind', kind)

      expect(status, kind).toBe(1)
      expect(stderr, kind).toContain('Error: --kind must be a non-negative integer')
      expect(stdout, kind).toBe('')
    }
    expect(cli('verify', asMax, '--kind').stderr).toContain('Error: --kind requires a value')
  })
})

function deviceRequest() {
  const now = Math.floor(Date.now() / 1000)
  const config = {
    audience: `wok-room:${'17'.repeat(32)}`,
    members: members.map(member => member.pub),
    startsAt: now - 180,
    endsAt: now + 600,
  }
  const deviceKey = '44'.repeat(32)
  const devicePubkey = bytesToHex(schnorr.getPublicKey(hexToBytes(deviceKey)))
  const gate = createAnonymousAdmissionGate(config)
  const at = (issuedAt: number) => {
    const challenge = gate.createChallenge(devicePubkey, issuedAt)
    const presentation = createAdmissionPresentation(challenge, deviceKey, { createdAt: issuedAt })
    return { challenge, presentation }
  }
  return { now, config, gate, devicePubkey, wire: at(now), expired: at(now - 121) }
}

function completeAdmission(config: object, request: object | string, input = `${members[0].priv}\n`) {
  const directory = mkdtempSync(join(tmpdir(), 'veil-admission-cli-'))
  const configPath = join(directory, 'gate.json')
  const requestPath = join(directory, 'signed request.json')
  try {
    writeFileSync(configPath, JSON.stringify(config))
    writeFileSync(requestPath, typeof request === 'string' ? request : JSON.stringify(request))
    return spawnSync(process.execPath, ['bin/cli.js', 'complete-admission', configPath, requestPath], {
      cwd: process.cwd(), encoding: 'utf8', input, timeout: 10_000,
      env: { ...process.env, NOSTR_SECRET_KEY: members[0].priv },
    })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

describe('nostr-veil complete-admission', () => {
  it('prints only a membership request the gate can commit for the device', async () => {
    const { config, wire, gate, devicePubkey, now } = deviceRequest()
    const { status, stdout, stderr } = completeAdmission(config, wire)

    expect(status, stderr).toBe(0)
    expect(stderr).toBe('')
    expect(stdout).not.toContain(members[0].priv)
    const request = JSON.parse(stdout) as AnonymousAdmissionRequest
    expect(Object.keys(request).sort()).toEqual(['challenge', 'presentation', 'proof'])
    expect(request.challenge).toEqual(wire.challenge)
    expect(request.presentation).toEqual(wire.presentation)
    const admission = await gate.admit(request, (_challenge, grant) => {
      expect(grant.sessionPubkey).toBe(devicePubkey)
      return 'admitted'
    }, now)
    expect(admission.admitted).toBe(true)
  })

  it('holds the request to the trusted room, signature and challenge deadline', () => {
    const { config, wire, expired } = deviceRequest()
    const changedAudience = { ...config, audience: 'wok-room:separate-room' }
    const changedSignature = { ...wire, presentation: { ...wire.presentation, signature: '00'.repeat(64) } }
    for (const [trustedConfig, request] of [[changedAudience, wire], [config, changedSignature], [config, expired]]) {
      const { status, stdout, stderr } = completeAdmission(trustedConfig, request)
      expect(status).toBe(1)
      expect(stdout).toBe('')
      expect(stderr).toContain('Could not complete the membership proof')
    }
    const outsideRoster = completeAdmission(config, wire, '43'.repeat(32))
    expect(outsideRoster.status).toBe(1)
    expect(outsideRoster.stdout).toBe('')
    expect(outsideRoster.stderr).toContain('Could not complete the membership proof')
  })

  it('needs a valid enrolment key on stdin and keeps rejected input out of errors', () => {
    const { config, wire } = deviceRequest()
    const privateInput = 'mock-private-input'
    for (const key of ['', privateInput, `${members[0].priv}${' '.repeat(129)}`]) {
      const { status, stdout, stderr } = completeAdmission(config, wire, key)
      expect(status).toBe(1)
      expect(stdout).toBe('')
      expect(stderr).toContain('enrolment key on stdin')
      expect(stderr).not.toContain(privateInput)
      expect(stderr).not.toContain(members[0].priv)
    }
  })

  it('rejects a malformed or oversized device request with a safe diagnostic', () => {
    const { config, wire } = deviceRequest()
    for (const request of ['{mock-private-input', JSON.stringify(wire) + ' '.repeat(16 * 1024)]) {
      const { status, stdout, stderr } = completeAdmission(config, request)
      expect(status).toBe(1)
      expect(stdout).toBe('')
      expect(stderr).toContain('Read the signed device request as a JSON object')
      expect(stderr).not.toContain('mock-private-input')
    }
  })
})
