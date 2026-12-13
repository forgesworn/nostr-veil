import { execFile } from 'node:child_process'
import { chmodSync, copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
import { signEvent } from 'nostr-veil'

const directories: string[] = []
afterEach(() => {
  for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true })
})

async function fixture() {
  const { runCommand } = await import('../../examples/research/inclusion/store.js')
  const root = mkdtempSync(join(process.cwd(), 'node_modules/.inclusion-test-'))
  directories.push(root)
  const path = (name: string) => join(root, name)
  const save = (name: string, value: unknown) => {
    writeFileSync(path(name), JSON.stringify(value))
    return path(name)
  }
  const [a, b, organiser, witness] = ['a', 'b', 'organiser', 'witness'].map(path)
  let time = 10
  const run = (...args: string[]) => runCommand(args, () => time)
  const first = await run('key', a) as string
  const second = await run('key', b) as string
  await run('prepare', organiser, first, second, '10', '10')
  const brief = join(organiser, 'brief.json')
  await run('pin', a, brief)
  await run('pin', b, brief)
  await run('watch', witness, brief)
  const ballots = [1, 2, 3, 4].map(i => join(organiser, 'ballot-' + i + '.json'))
  const submit = (box: string, index: number) => run('submit', box, ballots[index])
  const seal = async (box: string) => save(box === a ? 'seal-a' : 'seal-b', await run('seal', box))
  const observe = (type: string, file: string) => run('record', witness, type, file)
  const publish = (records: unknown) => run('publish', organiser, save('records', records))
  const decision = () => run('decision', witness)
  return { a, b, organiser, witness, ballots, brief, path, save, run, submit, seal, observe, publish, decision,
    at: (next: number) => { time = next } }
}

// Exercise the real CLI entry point, including process death on either side of
// SQLite's commit. Patch only this child process, never the collector code.
async function cli(args: string[], crash?: 'before' | 'after') {
  const script = `
    import { DatabaseSync } from 'node:sqlite'
    Date.now = () => 12000
    const exec = DatabaseSync.prototype.exec
    DatabaseSync.prototype.exec = function(sql) {
      if (sql === 'COMMIT' && '${crash}' === 'before') process.kill(process.pid, 'SIGKILL')
      const result = exec.call(this, sql)
      if (sql === 'COMMIT' && '${crash}' === 'after') process.kill(process.pid, 'SIGKILL')
      return result
    }
    await import('./examples/research/inclusion/cli.ts')
  `
  const { stdout } = await promisify(execFile)(process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', script, '--', 'cli', ...args])
  return JSON.parse(stdout)
}

describe.skipIf(!isBuiltin('node:sqlite'))('private inclusion stores', () => {
  it('keeps collector, witness and signing material in private files', async () => {
    const { a, witness, submit, decision } = await fixture()
    for (const name of ['secret.key', 'state.sqlite']) {
      const file = join(a, name)
      chmodSync(file, 0o644)
      await expect(submit(a, 0)).rejects.toThrow('Private')
      chmodSync(file, 0o600)
    }
    chmodSync(witness, 0o755)
    await expect(decision()).rejects.toThrow('Private')
  })

  it('recovers the original committed reply after a crash and serialises competing CLI writers', async () => {
    const { a, b, ballots, at, submit, run, organiser } = await fixture()
    const first = ['submit', a, ballots[0]]
    await expect(cli(first, 'before')).rejects.toMatchObject({ signal: 'SIGKILL', stdout: '' })
    await expect(run('recover', a, ballots[0])).rejects.toThrow('No matching receipt')
    await expect(cli(first, 'after')).rejects.toMatchObject({ signal: 'SIGKILL', stdout: '' })
    at(13)
    const stored = await run('recover', a, ballots[0])
    expect(stored).toMatchObject({ receivedAt: 12 })
    expect(await submit(a, 0)).toEqual(stored)
    const race = await Promise.allSettled([
      cli(['submit', b, ballots[0]]), cli(['submit', b, join(organiser, 'conflict.json')]),
    ])
    expect(race.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(race.find(r => r.status === 'rejected')?.reason.stderr).toContain('Conflicting ballot')
    at(20)
    expect(await run('recover', a, ballots[0])).toEqual(stored)
    await expect(submit(a, 0)).rejects.toThrow('vote-not-open')
    for (const box of [a, b]) {
      await run('seal', box)
      expect(await run('records', box)).toHaveLength(1)
    }
  })

  it('pins both closing sets, accepts only after the deadline and refuses a late appeal', async () => {
    const { a, b, at, run, submit, save, seal, observe, publish, decision, brief, ballots } = await fixture()
    const receipt = save('receipt', await submit(a, 0))
    const { collectors } = JSON.parse(readFileSync(brief, 'utf8'))
    expect(await run('check', brief, collectors[0], ballots[0], receipt)).toBe(true)
    await expect(run('check', brief, collectors[1], ballots[0], receipt)).rejects.toThrow('Invalid acknowledgement')
    await expect(run('check', brief, collectors[0], ballots[1], receipt)).rejects.toThrow('Invalid acknowledgement')
    await submit(a, 1)
    await submit(b, 1)
    await submit(b, 0)
    await expect(run('pin', a, brief)).rejects.toThrow()
    await expect(run('records', a)).rejects.toThrow()
    await expect(seal(a)).rejects.toThrow()
    await expect(observe('appeal', receipt)).rejects.toThrow('Outside appeal window')
    at(20)
    const first = await seal(a)
    expect(await run('seal', a)).toEqual(JSON.parse(readFileSync(first, 'utf8')))
    await observe('seal', first)
    const tally = await publish(await run('records', a))
    await observe('tally', save('tally', tally))
    expect(await decision()).toEqual({ decision: 'incomplete' })
    await observe('seal', await seal(b))
    at(29)
    await observe('appeal', receipt)
    await observe('appeal', receipt)
    expect(await decision()).toEqual({ decision: 'appeals-open' })
    at(30)
    await expect(observe('appeal', receipt)).rejects.toThrow('Outside appeal window')
    expect(await decision()).toEqual({ decision: 'accepted', eventId: (tally as { id: string }).id })
    at(29)
    await expect(observe('appeal', receipt)).rejects.toThrow('Clock moved backwards')
  })

  it('rolls back work that crosses a deadline while the transaction is in progress', async () => {
    const { runCommand } = await import('../../examples/research/inclusion/store.js')
    const { a, witness, ballots, at, save, run, submit, decision } = await fixture()
    const lastSecond = (deadline: number) => {
      let time = deadline - 1
      return () => time++
    }
    await expect(runCommand(['submit', a, ballots[0]], lastSecond(20))).rejects.toThrow('vote-not-open')
    await expect(run('recover', a, ballots[0])).rejects.toThrow('No matching receipt')
    const receipt = save('receipt', await submit(a, 1))
    await expect(runCommand(['record', witness, 'appeal', receipt], lastSecond(30)))
      .rejects.toThrow('Outside appeal window')
    // The failed transaction must leave the previous clock and evidence intact.
    at(21)
    expect(await decision()).toEqual({ decision: 'incomplete' })
  })

  it('keeps room for a distinct appeal despite repeated delivery with different transport metadata', async () => {
    const { a, at, submit, save, observe } = await fixture()
    const receipt = await submit(a, 1) as object
    const other = await submit(a, 2)
    at(21)
    for (let i = 0; i < 32; i++) await observe('appeal', save('repeat', { ...receipt, attempt: i }))
    expect(await observe('appeal', save('another', other))).toEqual({ decision: 'incomplete' })
  })

  it('finds a common rollback only when a voter retains the original receipt', async () => {
    const { a, b, at, path, run, submit, save, seal, observe, publish, decision } = await fixture()
    for (const box of [a, b]) {
      await submit(box, 0)
      await submit(box, 1)
      const store = join(box, 'state.sqlite')
      copyFileSync(store, path('earlier'))
      const receipt = await submit(box, 2)
      if (box === a) save('appeal', receipt)
      copyFileSync(path('earlier'), store)
    }
    at(21)
    for (const box of [a, b]) await observe('seal', await seal(box))
    await observe('tally', save('older', await publish(await run('records', a))))
    expect(await decision()).toEqual({ decision: 'appeals-open' })
    const invalid = { ...JSON.parse(readFileSync(path('appeal'), 'utf8')), receivedAt: 19 }
    await expect(observe('appeal', save('invalid', invalid))).rejects.toThrow('Invalid receipt')
    await observe('appeal', path('appeal'))
    at(30)
    expect(await decision()).toEqual({ decision: 'receipt-conflict' })
  })

  it('refuses differing signed collector sets, including two sets under one key', async () => {
    const { a, b, at, path, run, submit, save, seal, observe, publish, decision } = await fixture()
    for (const box of [a, b]) {
      await submit(box, 0)
      await submit(box, 1)
    }
    copyFileSync(join(a, 'state.sqlite'), path('earlier'))
    await submit(a, 2)
    await submit(b, 3)
    at(20)
    const first = await seal(a)
    const edited = JSON.parse(readFileSync(first, 'utf8'))
    edited.intake.receipts.pop()
    await expect(observe('seal', save('edited', edited))).rejects.toThrow()
    await observe('seal', first)
    await observe('seal', await seal(b))
    await observe('tally', save('tally', await publish(await run('records', a))))
    expect(await decision()).toEqual({ decision: 'collector-disagreement' })
    copyFileSync(path('earlier'), join(a, 'state.sqlite'))
    await observe('seal', await seal(a))
    at(30)
    expect(await decision()).toEqual({ decision: 'forked-close' })
  })

  it('rejects an omitted or substituted ballot and persists a second event ID even for an unchanged tally', async () => {
    const { a, b, at, run, submit, save, seal, observe, publish, decision, organiser, brief, path } = await fixture()
    for (const box of [a, b]) for (const index of [0, 1, 2]) await submit(box, index)
    at(21)
    for (const box of [a, b]) await observe('seal', await seal(box))
    const records = await run('records', a) as unknown[]
    for (const mode of ['omitted', 'substituted']) {
      const witness = path(mode)
      await run('watch', witness, brief)
      for (const file of ['seal-a', 'seal-b']) await run('record', witness, 'seal', path(file))
      const ballots = records.slice(0, 2)
      if (mode === 'substituted') ballots.push({ ...records[2] as object,
        contribution: JSON.parse(readFileSync(join(organiser, 'ballot-4.json'), 'utf8')) })
      await run('record', witness, 'tally', save(mode + '.json', await publish(ballots)))
      expect(await run('decision', witness)).toEqual({ decision: 'ballot-mismatch' })
    }
    const tally = await publish(records) as Parameters<typeof signEvent>[0] & { id: string }
    expect(await publish(records)).toMatchObject({ id: tally.id })
    await observe('tally', save('tally', tally))
    await expect(observe('tally', save('bad', { ...tally, created_at: 21 }))).rejects.toThrow()
    expect(await decision()).toEqual({ decision: 'appeals-open' })
    const secret = readFileSync(join(organiser, 'secret.key'), 'utf8')
    await observe('tally', save('fork', signEvent({ ...tally, created_at: 21 }, secret)))
    at(30)
    expect(await decision()).toEqual({ decision: 'forked-close' })
  })
})
