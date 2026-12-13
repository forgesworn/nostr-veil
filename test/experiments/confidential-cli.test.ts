import { execFile } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'

const directories: string[] = []
afterEach(() => {
  for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true })
})

const entry = './examples/research/confidential/cli.ts'

// Run each command in a new OS process. The test harness alone supplies a
// synthetic wall clock or stops a child immediately either side of the commit.
async function cli(args: string[], now?: number, crash?: 'before' | 'after') {
  const harness = `
    import { DatabaseSync } from 'node:sqlite'
    Date.now = () => ${now} * 1000
    const exec = DatabaseSync.prototype.exec
    DatabaseSync.prototype.exec = function(sql) {
      if (sql === 'COMMIT' && '${crash}' === 'before') process.kill(process.pid, 'SIGKILL')
      const value = exec.call(this, sql)
      if (sql === 'COMMIT' && '${crash}' === 'after') process.kill(process.pid, 'SIGKILL')
      return value
    }
    await import('${entry}')
  `
  const command = now === undefined ? [entry] : ['--input-type=module', '-e', harness, '--', 'cli']
  const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', ...command, ...args], {
    env: { ...process.env, TSX_DISABLE_CACHE: '1' }, timeout: 20_000,
  })
  return JSON.parse(stdout)
}

async function fixture(fork = false) {
  // Keep disposable keys outside the source tree, even during a parallel build.
  const root = mkdtempSync(join(process.cwd(), 'node_modules/.confidential-test-'))
  directories.push(root)
  const path = (name: string) => join(root, name)
  const save = (name: string, data: unknown) => {
    writeFileSync(path(name), JSON.stringify(data), { mode: 0o600 })
    return path(name)
  }
  const [a, b, dir] = ['a', 'b', 'fixture'].map(path)
  const [first, second] = await Promise.all([a, b].map(d => cli(['key', d], 99)))
  for (const key of [first, second]) expect(Object.keys(key).sort()).toEqual(['point', 'possession'])
  const args = ['prepare', dir, save('a.json', first), save('b.json', second), '10']
  const summary = await cli(fork ? [...args, '--fork'] : args, 100)
  expect(summary.closesAt).toBe(110)
  const brief = join(dir, 'brief.json')
  const ballots = join(dir, 'ballots.json')
  const receipts = join(dir, 'receipts.json')
  const otherReceipts = join(dir, 'other-receipts.json')
  const otherBallots = join(dir, 'other-ballots.json')
  expect(existsSync(otherReceipts)).toBe(fork)
  const pin = async (d: string) => expect(await cli(['pin', d, brief], 101)).toEqual(summary)
  return { a, b, brief, ballots, receipts, otherBallots, otherReceipts, save, pin }
}

const load = (file: string) => JSON.parse(readFileSync(file, 'utf8'))

describe.skipIf(!isBuiltin('node:sqlite'))('separate confidential tally processes', () => {
  it('pins before close, requires an independent receipt set, survives lost replies and verifies offline', async () => {
    const { a, b, brief, ballots, receipts, save, pin } = await fixture()
    const database = join(a, 'trustee.sqlite')
    expect(statSync(a).mode & 0o077).toBe(0)
    expect(statSync(database).mode & 0o077).toBe(0)
    await expect(cli(['key', a], 100)).rejects.toMatchObject({ stdout: '' })
    await expect(cli(['pin', a, brief], 110)).rejects.toThrow(/closed/)
    await cli(['key', a + '-foreign'], 100)
    await expect(cli(['pin', a + '-foreign', brief], 101)).rejects.toThrow(/appointed/)
    await Promise.all([pin(a), pin(b)])
    await expect(cli(['pin', a, save('changed', { ...load(brief), question: 'Changed?' })], 102)).rejects.toThrow(/pinned/)
    await expect(cli(['witness', a, receipts], 109)).rejects.toThrow(/closed/)
    await expect(cli(['release', a, ballots], 110)).rejects.toThrow(/witness/)
    const edited = load(receipts)
    edited[0].receivedAt++
    await expect(cli(['witness', a, save('bad', edited)], 110)).rejects.toThrow(/receipt/)
    const first = await cli(['witness', a, receipts], 110)
    expect(await cli(['witness', b, save('reversed', load(receipts).reverse())], 110)).toEqual(first)
    expect(first).toEqual({ count: 3, commitment: expect.stringMatching(/^[0-9a-f]{64}$/) })
    await expect(cli(['release', a, ballots], 109)).rejects.toThrow(/clock/i)
    const release = ['release', a, ballots]
    await expect(cli(release, 110, 'before')).rejects.toMatchObject({ signal: 'SIGKILL', stdout: '' })
    const { DatabaseSync } = await import('node:sqlite')
    function persisted() {
      const db = new DatabaseSync(database)
      try {
        return db.prepare('SELECT share FROM trustee').get()?.share
      } finally {
        db.close()
      }
    }
    expect(persisted()).toBeNull()
    await expect(cli(release, 110, 'after')).rejects.toMatchObject({ signal: 'SIGKILL', stdout: '' })
    const committed = persisted()
    expect(typeof committed).toBe('string')
    const shareA = await cli(release, 111)
    expect(JSON.stringify(shareA)).toBe(committed)
    const shareB = await cli(['release', b, ballots], 111)
    const files = [save('share-a', shareA), save('share-b', shareB)]
    const verify = ['verify', brief, receipts, ballots]
    expect(await cli([...verify, ...files])).toEqual({ turnout: 3, ayes: 2, noes: 1 })
    await expect(cli([...verify, files[0], files[0]])).rejects.toThrow(/share/)
    await expect(cli([...verify, files[0], save('bad-share', { ...shareB, factor: shareA.factor })])).rejects.toThrow(/share/)
    chmodSync(database, 0o644)
    await expect(cli(release, 112)).rejects.toThrow(/private/)
  }, 60_000)

  it('serialises competing witness sets and concurrent releases, including after restart', async () => {
    const { a, b, brief, ballots, receipts, otherBallots, otherReceipts, save, pin } = await fixture(true)
    await Promise.all([pin(a), pin(b)])
    const sets = [receipts, otherReceipts]
    const lists = [ballots, otherBallots]
    const race = await Promise.allSettled(sets.map(file => cli(['witness', a, file], 110)))
    expect(race.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(race.find(r => r.status === 'rejected')?.reason.stderr).toMatch(/witness/)
    const chosen = race.findIndex(r => r.status === 'fulfilled')
    const other = 1 - chosen
    await expect(cli(['release', a, lists[other]], 111)).rejects.toThrow(/inclusion/)
    await expect(cli(['witness', a, sets[other]], 111)).rejects.toThrow(/witness/)
    await cli(['witness', b, sets[chosen]], 111)
    const release = ['release', a, lists[chosen]]
    const [first, retry] = await Promise.all([cli(release, 111), cli(release, 111)])
    expect(retry).toEqual(first)
    expect(await cli(['release', a, save('rev', load(lists[chosen]).reverse())], 112)).toEqual(first)
    await expect(cli(['release', a, lists[other]], 112)).rejects.toThrow(/inclusion/)
    const second = await cli(['release', b, lists[chosen]], 112)
    expect(await cli(['verify', brief, sets[chosen], lists[chosen], save('s1', first), save('s2', second)]))
      .toEqual({ turnout: 3, ayes: 2, noes: 1 })
  }, 60_000)
})
