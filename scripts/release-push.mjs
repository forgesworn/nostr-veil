// Anvil determines the version and still owns the release workflow. Keep
// the two Git refs atomic even if main advances between checkout and push.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const { NEXT_VERSION: version, CHANGELOG: notes } = process.env
if (!version || !/^\d+\.\d+\.\d+$/.test(version) || !notes?.trim()) {
  throw new Error('Expected a release version and changelog from Anvil')
}
const git = (...args) => execFileSync('git', args, { stdio: 'inherit' })
const tag = 'v' + version
const files = ['package.json', 'package-lock.json', 'CHANGELOG.md']
for (const path of files.slice(0, 2)) {
  const data = JSON.parse(readFileSync(path, 'utf8'))
  data.version = version
  if (path === 'package-lock.json') data.packages[''].version = version
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
}
const date = new Date().toISOString().slice(0, 10)
const previous = readFileSync('CHANGELOG.md', 'utf8')
writeFileSync('CHANGELOG.md', `## ${version} (${date})\n\n${notes.trim()}\n\n${previous}`)
git('add', '--', ...files)
git('commit', '-m', 'chore(release): ' + version, '--', ...files)
git('tag', '-a', tag, '-m', 'Release ' + tag)
git('push', '--atomic', 'origin', 'HEAD:refs/heads/main', 'refs/tags/' + tag)
