import { describe, expect, it, vi } from 'vitest'
import { READ_BACK_PROBES, hostsMayNotReadBack, mayWriteUnreadableHosts, probeReadsBack } from '../../src/profiles/readback.js'

const all = () => true
const none = () => false
/** A read-back check that fails the probe URL given and no other */
const failing = (probe: string) => (input: string) => input !== probe

// The URL parser's major version on the platform running these tests, as it reports it
const runningMajor = /^(\d+)\.\d+\.\d+/.exec(process.versions.ada ?? '')?.[1]
/** Whether the parser here reads the host of the URL back as it writes it, worked out apart from the module */
function readsBackHere(input: string): boolean {
  let written: URL
  try {
    written = new URL(input)
  } catch {
    return true
  }
  try {
    return new URL(written.href).hostname === written.hostname
  } catch {
    return false
  }
}
// What the probe URLs show on the platform running these tests
const probesReadBackHere = READ_BACK_PROBES.every(readsBackHere)

/** Runs the decision of a module loaded afresh while the platform's globals are as `arrange` leaves them */
async function decidedAfresh(arrange: () => () => void): Promise<boolean> {
  vi.resetModules()
  const fresh = await import('../../src/profiles/readback.js')
  const restore = arrange()
  try {
    return fresh.hostsMayNotReadBack()
  } finally {
    restore()
  }
}
const replacing = (target: object, name: string, descriptor: PropertyDescriptor) => () => {
  const saved = Object.getOwnPropertyDescriptor(target, name)
  Object.defineProperty(target, name, { configurable: true, ...descriptor })
  return () => {
    if (saved === undefined) Reflect.deleteProperty(target, name)
    else Object.defineProperty(target, name, saved)
  }
}

describe('whether the platform\'s URL parser may write a host it cannot read back', () => {
  it.each([undefined, null, {}, { node: 20 }, { node: '1.0.0' }, { other: '1.0.0' }, { ada: undefined }])(
    'is decided by the probe URLs where the platform gives no URL parser version: %j',
    (versions) => {
      expect(mayWriteUnreadableHosts(versions, all)).toBe(false)
      expect(mayWriteUnreadableHosts(versions, none)).toBe(true)
      for (const probe of READ_BACK_PROBES) expect(mayWriteUnreadableHosts(versions, failing(probe))).toBe(true)
    },
  )

  it.each(['3.0.0', '3.9.9', '3.10.2-rc', null, '', 'x', '4', '4.0', 4])('is so where the URL parser\'s version is given as %j, whatever the probe URLs give', (parser) => {
    expect(mayWriteUnreadableHosts({ node: '1.0.0', ada: parser }, all)).toBe(true)
    expect(mayWriteUnreadableHosts({ ada: parser }, all)).toBe(true)
  })

  it.each(['1.2.3', '5.1.0', '7.0.0'])('is decided by the probe URLs where the URL parser\'s version is given as %s', (parser) => {
    expect(mayWriteUnreadableHosts({ node: '1.0.0', ada: parser }, all)).toBe(false)
    expect(mayWriteUnreadableHosts({ node: '1.0.0', ada: parser }, none)).toBe(true)
    for (const probe of READ_BACK_PROBES) expect(mayWriteUnreadableHosts({ node: '1.0.0', ada: parser }, failing(probe))).toBe(true)
  })

  it('is so where the version list cannot be read', () => {
    const versions = { node: '1.0.0', get ada(): string { throw new Error('not here') } }

    expect(mayWriteUnreadableHosts(versions, all)).toBe(true)
  })

  it('is so where the probe cannot be asked', () => {
    expect(mayWriteUnreadableHosts({ node: '1.0.0', ada: '5.1.0' }, () => { throw new Error('no parser') })).toBe(true)
  })

  it('asks the probe URLs, and more than one of them', () => {
    const asked: string[] = []
    mayWriteUnreadableHosts({ node: '1.0.0', ada: '5.1.0' }, (input) => {
      asked.push(input)
      return true
    })

    expect(asked).toEqual([...READ_BACK_PROBES])
    expect(new Set(asked).size).toBeGreaterThan(1)
  })

  it('asks exactly these probe URLs', () => {
    expect(READ_BACK_PROBES).toEqual([
      'https://üxn--.example/',
      'https://간xn--/',
      'https://Қxn---XN--Ƌ/',
      'https://zPⅆￎ.วxn--/',
      'https://kva.※xn--ⒻʒX.com/',
      'https://%C3%BCxn--.example/',
      'https://üｘｎ－－.example/',
    ])
  })

  it('asks probe URLs written in ASCII alone and in full-width letters, beside the plain ones', () => {
    expect(READ_BACK_PROBES.some(input => /^[\x21-\x7e]+$/.test(input))).toBe(true)
    expect(READ_BACK_PROBES.some(input => /[\uff01-\uff5e]/.test(input) && !/xn--/i.test(input))).toBe(true)
  })

  it('reads a probe URL the parser refuses as one that reads back, as it writes no host for it', () => {
    expect(probeReadsBack('https://[unclosed/')).toBe(true)
  })
})

// The probe URLs and the decision on the platform running these tests
describe('the decision on this platform', () => {
  it('reads each probe URL back exactly as the parser here reads it back', () => {
    expect(READ_BACK_PROBES.map(probeReadsBack)).toEqual(READ_BACK_PROBES.map(readsBackHere))
  })

  it('gets one answer from every probe URL here, as on every platform measured', () => {
    expect(new Set(READ_BACK_PROBES.map(readsBackHere)).size).toBe(1)
    // Every parser measured that reports a major version other than 3 reads each probe URL back
    expect(runningMajor === '3' || probesReadBackHere).toBe(true)
  })

  it('is so here exactly where the probe URLs or the parser\'s reported version say so', () => {
    expect(hostsMayNotReadBack()).toBe(!probesReadBackHere || runningMajor === '3')
  })

  it('asks the probe URLs where the version list names no Node version and no URL parser version', async () => {
    expect(await decidedAfresh(replacing(process, 'versions', { value: {} }))).toBe(!probesReadBackHere)
  })

  it('asks the probe URLs where there is no process at all', async () => {
    expect(await decidedAfresh(replacing(globalThis, 'process', { value: undefined, writable: true }))).toBe(!probesReadBackHere)
  })

  it('asks the probe URLs past a URL class that refuses the plainer forms, where the version list gives another parser', async () => {
    const RealURL = URL
    class Refusing extends RealURL {
      constructor(input: string | URL, base?: string | URL) {
        if (/[^\x00-\x7f]/.test(String(input)) && /xn--/i.test(String(input))) throw new TypeError('refused')
        super(input, base)
      }
    }
    const arrange = () => {
      const restoreUrl = replacing(globalThis, 'URL', { value: Refusing, writable: true })()
      const restoreVersions = replacing(process, 'versions', { value: { node: process.versions.node, ada: '5.1.0' } })()
      return () => {
        restoreVersions()
        restoreUrl()
      }
    }

    expect(await decidedAfresh(arrange)).toBe(!probesReadBackHere)
  })

  it('is so where reading the version list throws', async () => {
    expect(await decidedAfresh(replacing(process, 'versions', { get() { throw new Error('not here') } }))).toBe(true)
  })

  it('keeps the first decision, whatever the version list says after it', async () => {
    vi.resetModules()
    const fresh = await import('../../src/profiles/readback.js')
    const first = fresh.hostsMayNotReadBack()
    const restore = replacing(process, 'versions', { value: { ada: '3.0.0' } })()
    try {
      expect(fresh.hostsMayNotReadBack()).toBe(first)
    } finally {
      restore()
    }
  })
})
