import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'

const script = resolve('scripts/release-push.mjs')
let root: string
let remote: string
let checkout: string
function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim()
}

beforeEach(() => {
  root = mkdtempSync(resolve('node_modules/.veil-git-'))
  remote = join(root, 'origin.git')
  checkout = join(root, 'checkout')
  git(root, 'init', '--bare', '--initial-branch=main', remote)
  git(root, 'clone', remote, checkout)
  git(checkout, 'config', 'user.name', 'Test')
  git(checkout, 'config', 'user.email', 'test@example.invalid')
  git(checkout, 'config', 'commit.gpgsign', 'false')
  git(checkout, 'config', 'tag.gpgsign', 'false')
  writeFileSync(join(checkout, 'package.json'), JSON.stringify({ version: '1.0.0' }))
  writeFileSync(join(checkout, 'package-lock.json'), JSON.stringify({ version: '0.1.0', packages: { '': { version: '0.1.0' } } }))
  writeFileSync(join(checkout, 'CHANGELOG.md'), '## 1.0.0\n')
  git(checkout, 'add', '.')
  git(checkout, 'commit', '-m', 'feat: a new version')
  git(checkout, 'push', 'origin', 'main')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function release() {
  return execFileSync(process.execPath, [script], {
    cwd: checkout, stdio: 'pipe', encoding: 'utf8',
    env: { ...process.env, NEXT_VERSION: '1.1.0', CHANGELOG: '### Features\n\n- hello $(false)' },
  })
}

test('an intervening merge leaves no release tag and keeps the newer main', () => {
  git(checkout, 'commit', '--allow-empty', '-m', 'feat: later change')
  git(checkout, 'push', 'origin', 'main')
  const newer = git(remote, 'rev-parse', 'main')
  git(checkout, 'checkout', '--detach', 'HEAD^')
  expect(release).toThrow(/atomic|non-fast-forward|fetch first/)
  expect(git(remote, 'tag')).toBe('')
  expect(git(remote, 'rev-parse', 'main')).toBe(newer)
})

test('an existing tag cannot be replaced or advance the branch', () => {
  const original = git(remote, 'rev-parse', 'main')
  git(remote, 'tag', 'v1.1.0')
  expect(release).toThrow(/already exists|rejected/)
  expect(git(remote, 'rev-parse', 'main')).toBe(original)
  expect(git(remote, 'rev-parse', 'v1.1.0')).toBe(original)
})

test('only the new annotated tag and its exact release commit are pushed', () => {
  git(checkout, 'tag', '-a', 'unrelated', '-m', 'do not publish')
  release()
  expect(git(remote, 'tag')).toBe('v1.1.0')
  expect(git(remote, 'cat-file', '-t', 'v1.1.0')).toBe('tag')
  expect(git(remote, 'rev-parse', 'v1.1.0^{}')).toBe(git(remote, 'rev-parse', 'main'))
  expect(JSON.parse(git(remote, 'show', 'main:package.json')).version).toBe('1.1.0')
  const lock = JSON.parse(git(remote, 'show', 'main:package-lock.json'))
  expect([lock.version, lock.packages[''].version]).toEqual(['1.1.0', '1.1.0'])
  expect(readFileSync(join(checkout, 'CHANGELOG.md'), 'utf8')).toMatch(/^## 1\.1\.0 .*\n\n### Features\n\n- hello \$\(false\)\n\n## 1\.0\.0/)
})
