import { it, expect } from 'vitest'
import { examples, findExamples } from '../../demo/src/site/catalogue.js'

it.each([
  ['hold a vote', 'anonymous-group-decisions'],
  ['How do I join a group?', 'privacy-preserving-onboarding'],
  ['journalism', 'source-corroboration'],
  ['polls', 'member-surveys'],
  ['NIP 05', 'nip05-domain-service-provider-trust'],
  ['software supply chain', 'release-package-maintainer-reputation'],
  ['conference feedback', 'event-talk-review'],
  ['staff feedback', 'team-pulses'],
  ['fraud', 'scam-payee-flags'],
  ['open source', 'release-merge-signoff-quorums'],
])('matches %s without needing the technical name', (query, slug) => {
  expect(findExamples(query, 'All').map(item => item.slug)).toContain(slug)
})

it('respects topics and exact titles, including existing example URLs', () => {
  expect(findExamples('  ', 'All')).toEqual(examples)
  expect(findExamples('journalism', 'Technology')).toEqual([])
  expect(findExamples('no such example xyz', 'All')).toEqual([])
  for (const example of examples) {
    expect(findExamples(example.title, example.topic)).toContain(example)
    expect(findExamples(example.slug, 'All')).toContain(example)
  }
})

it('finds related supported profiles for applications and keeps the 75-profile count', () => {
  expect(examples).toHaveLength(75)
  for (const query of ['KithMoot', 'collective requests', 'recap', 'break']) {
    expect(findExamples(query, 'Publishing').map(item => item.slug)).toContain('co-signed-advisories-statements')
  }
  expect(findExamples('workshop', 'Governance').map(item => item.slug)).toContain('coalition-head-counts')
})
