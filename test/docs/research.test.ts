import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { labs } from '../../demo/src/site/research-results.js'
import { NIP85_KINDS } from '../../src/nip85/index.js'
import { USE_CASE_PROFILES } from '../../src/profiles/profiles.js'

describe('public research roadmap', () => {
  const path = resolve('docs/research')
  const read = (file: string) => readFileSync(resolve(path, file), 'utf8')
  it('links each lab to its implementation and distinguishes it from supported profiles', () => {
    const plan = read('README.md')
    for (const id of Object.keys(labs)) {
      expect(plan).toContain('`?research=' + id + '`')
      expect(plan).toContain('(../../examples/research/' + id + '.ts)')
      expect(existsSync('test/experiments/' + id + '.test.ts')).toBe(true)
      expect(USE_CASE_PROFILES.map(p => p.id)).not.toContain(id)
    }
    expect(read('../../README.md')).toContain('(./docs/research/README.md)')
    for (const kind of Object.values(NIP85_KINDS)) expect(plan).toContain(String(kind))
  })

  it('resolves local guide, test and source references, without exposing internal planning', () => {
    for (const file of ['README.md', 'inclusion.md', 'blind.md', 'hidden.md', 'roster.md', 'confidential.md', 'scale.md', 'review.md']) {
      const guide = read(file)
      expect(guide).not.toContain('/internal/')
      for (const [, target] of guide.matchAll(/\]\((\.[^)]+)\)/g)) {
        expect(existsSync(resolve(path, target.split('#')[0])), file + ' → ' + target).toBe(true)
      }
    }
  })
})
