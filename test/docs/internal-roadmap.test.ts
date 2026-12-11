import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { USE_CASE_PROFILES } from '../../src/profiles/profiles.js'

const root = process.cwd()
const roadmapPath = join(root, 'docs/internal/future-use-case-delivery-roadmap.md')
const cataloguePath = join(root, 'docs/internal/use-case-catalogue.md')
const readText = (path: string) => readFileSync(path, 'utf8')

describe('internal future use-case roadmap', () => {
  it('ties the roadmap totals to distinct decisions with a next step and a stop condition', () => {
    const roadmap = readText(roadmapPath)
    const stages = ['Test', 'Compare', 'Partner', 'Research', 'Hold', 'Avoid']
    for (const slug of ['use-case-delivery-register', 'use-case-opportunities']) {
      const document = readText(join(root, 'docs/internal', `${slug}.md`))
      const decisions = document.split('\n')
        .filter(line => line.startsWith('| ') && !line.startsWith('| ---') && !line.includes('| Next |'))
        .map(line => line.slice(1, -1).split('|').map(cell => cell.trim()))
      for (const row of decisions) {
        expect(row).toHaveLength(5)
        expect(row.every(Boolean), row[0]).toBe(true)
        expect(stages, row[0]).toContain(row[1])
      }
      expect(new Set(decisions.map(row => row[0])).size).toBe(decisions.length)
      const counts = stages.map(stage => decisions.filter(row => row[1] === stage).length)
      expect(roadmap).toContain(`](./${slug}.md) | ${counts.join(' | ')} | ${decisions.length} |`)
    }
  })

  it('tracks every supported profile once with a decision, a delivery task and a test', () => {
    const register = readText(join(root, 'docs/internal/use-case-delivery-register.md'))
    const rows = register.split('\n').filter(line => line.startsWith('| ['))
    const ids = rows.map(line => {
      const cells = line.slice(1, -1).split('|').map(cell => cell.trim())
      const match = cells[0].match(/\(\.\.\/use-case-pages\/([a-z0-9-]+)\.md\)$/)
      expect(match, line).not.toBeNull()
      expect(existsSync(join(root, 'docs/use-case-pages', `${match![1]}.md`)), line).toBe(true)
      return match![1]
    })
    expect(ids.sort()).toEqual(USE_CASE_PROFILES.filter(p => p.status === 'supported').map(p => p.id).sort())
  })

  it('keeps the delivery register and opportunities internal and reachable', () => {
    for (const slug of ['use-case-delivery-register', 'use-case-opportunities']) {
      expect(readText(roadmapPath)).toContain(`](./${slug}.md)`)
      expect(existsSync(join(root, 'docs/internal', `${slug}.md`))).toBe(true)
      for (const path of ['README.md', 'docs/use-cases.md', 'demo/public/use-cases/index.html', 'llms.txt', 'llms-full.txt']) {
        expect(readText(join(root, path)), path).not.toContain(slug)
      }
    }
  })

  it('keeps future-profile delivery planning explicit but away from public use-case navigation', () => {
    expect(existsSync(roadmapPath)).toBe(true)

    const roadmap = readText(roadmapPath)
    expect(roadmap).toContain('Internal planning note')
    expect(roadmap).toContain('## Promotion gates')
    expect(roadmap).toContain('## Milestone ledger')
    expect(roadmap).toContain('Supported expansion hardening')
    expect(roadmap).toContain('Anonymous credential or attestation co-signing')
    expect(roadmap).toContain('Relay or community admission')

    const publicEntryPoints = [
      join(root, 'README.md'),
      join(root, 'docs/use-cases.md'),
      join(root, 'demo/public/use-cases/index.html'),
    ]

    for (const entryPoint of publicEntryPoints) {
      expect(readText(entryPoint), entryPoint).not.toContain('future-use-case-delivery-roadmap')
    }
  })

  it('keeps the internal use-case catalogue away from public use-case navigation', () => {
    expect(existsSync(cataloguePath)).toBe(true)

    const catalogue = readText(cataloguePath)
    expect(catalogue).toContain('Internal planning note')
    expect(catalogue).toContain('## Hard limits')
    expect(catalogue).toContain('## Patterns')

    const publicEntryPoints = [
      join(root, 'README.md'),
      join(root, 'docs/use-cases.md'),
      join(root, 'demo/public/use-cases/index.html'),
      join(root, 'llms.txt'),
      join(root, 'llms-full.txt'),
    ]

    for (const entryPoint of publicEntryPoints) {
      expect(readText(entryPoint), entryPoint).not.toContain('use-case-catalogue')
    }
  })
})
