import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

it('runs the README quickstart against the packaged entry points and refuses an untrusted publisher', () => {
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
  const quickstart = readme.split('## Quick start\n')[1]?.split('\n## API reference')[0]
  const example = quickstart?.match(/```js\n([\s\S]*?)\n```/)?.[1]
  expect(example).toBeTruthy()

  const output = execFileSync(process.execPath, ['--input-type=module', '-'], {
    cwd: new URL('../../', import.meta.url),
    encoding: 'utf8',
    input: `${example}
      if (!decision.valid) throw new Error(decision.errors.join(', '))
      const other = signEvent(assertion, generateKeypair().privkey)
      const rejected = verifyDeploymentPolicy(other, policy)
      if (rejected.valid || !rejected.issues.some(issue => issue.code === 'event.publisher_unaccepted')) {
        throw new Error('The quickstart accepted a publisher outside its policy')
      }
    `,
  })
  expect(output).toContain('accept')
})
