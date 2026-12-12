import { expect, it } from 'vitest'
import { createExercise } from '../../demo/src/site/enrolment.js'

it.each(['newsroom', 'conference', 'community'] as const)('%s admission separates control, eligibility, approval and verifier choice', policy => {
  const demo = createExercise(policy)
  expect(demo.before.members).toHaveLength(5)
  expect(demo.before.members).not.toContain(demo.applicant)
  expect(demo.admit()).toBeUndefined()
  expect(demo.prove()).toBe(true)
  expect(demo.prove()).toBe(false)
  expect(demo.authorise(0, false)).toBe(false)
  expect(demo.admit()).toBeUndefined()
  expect(demo.authorise(0, true)).toBe(true)
  expect(demo.authorise(0, true)).toBe(false)
  if (policy === 'community') {
    expect(demo.admit()).toBeUndefined()
    expect(demo.authorise(1, true)).toBe(true)
  }
  const after = demo.admit()!
  expect(after.members).toContain(demo.applicant)
  expect(after.members).toHaveLength(6)
  expect(after.supersedes).toEqual([demo.before.circleId])
  expect(demo.admit()).toBeUndefined()
  expect(demo.check(demo.before.circleId)).toBe(false)
  expect(demo.check(after.circleId)).toBe(true)
  expect(demo.check(createExercise(policy).before.circleId)).toBe(false)
  expect(JSON.stringify(after)).not.toMatch(/ticket|staff|applicant|nonce|secret|priv/i)
})
