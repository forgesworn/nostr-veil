import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  USE_CASE_PROFILES,
  aggregateAddressableContributions,
  aggregateContributions,
  aggregateEventContributions,
  aggregateIdentifierContributions,
  contributeAddressableAssertion,
  contributeAssertion,
  contributeEventAssertion,
  contributeIdentifierAssertion,
  createTrustCircle,
  getUseCaseProfile,
  signEvent,
  validateUseCaseProfileDefinition,
  verifyUseCaseProfile,
} from '../../src/index.js'
import type { EventTemplate, TrustCircle, UseCaseProfile } from '../../src/index.js'

// The profile verifier refuses a signed metric the profile does not list, so
// each use-case page names as useful only metrics its profile lists. Each of
// these six profiles lists the metrics its page names, after those it listed
// before, so its first-listed metric is unchanged and each one added is an
// optional secondary.

const NOW = 1_778_000_000
const pagesDir = join(process.cwd(), 'docs/use-case-pages')

type Member = { priv: string; pub: string }
type Metrics = Record<string, number>

function member(byte: string): Member {
  const priv = byte.repeat(32)
  return { priv, pub: signEvent({ kind: 1, tags: [], content: '', created_at: 1 }, priv).pubkey }
}

const members = ['11', '22', '33', '66', '77'].map(member)
const circle = createTrustCircle(members.map(item => item.pub))
const author = member('88').pub

/** Each profile's metrics, as its page names them, with those it listed before first */
const PAGES: Array<[string, string[], number]> = [
  ['user-reputation-abuse-reporting', ['rank', 'reports_cnt_recd', 'reports_cnt_sent'], 2],
  ['event-claim-verification', ['rank', 'reaction_cnt', 'comment_cnt', 'quote_cnt', 'repost_cnt', 'zap_cnt', 'zap_amount'], 2],
  ['article-research-review', ['rank', 'comment_cnt', 'reaction_cnt', 'quote_cnt', 'repost_cnt', 'zap_cnt', 'zap_amount'], 3],
  ['relay-service-reputation', ['rank', 'reaction_cnt', 'comment_cnt'], 2],
  ['list-labeler-moderation-list-reputation', ['rank', 'reaction_cnt', 'comment_cnt', 'quote_cnt', 'repost_cnt', 'zap_cnt'], 2],
  ['vendor-marketplace-signals', ['rank', 'reaction_cnt', 'comment_cnt'], 2],
]

/** An assertion about a subject the profile takes, each signer in turn signing the metrics given */
function assertionFor(profile: UseCaseProfile, metrics: Metrics[], ring: TrustCircle = circle): { event: EventTemplate; subject: string } {
  const at = (index: number) => ring.members.indexOf(members[index].pub)
  const options = { proofVersion: 'v2' as const }
  switch (profile.kind) {
    case 30382: {
      const subject = member('99').pub
      const contributions = metrics.map((given, index) => contributeAssertion(ring, subject, given, members[index].priv, at(index), options))
      return { event: { ...aggregateContributions(ring, subject, contributions, options), created_at: NOW }, subject }
    }
    case 30383: {
      const subject = 'aa'.repeat(32)
      const contributions = metrics.map((given, index) => contributeEventAssertion(ring, subject, given, members[index].priv, at(index), options))
      return { event: { ...aggregateEventContributions(ring, subject, contributions, options), created_at: NOW }, subject }
    }
    case 30384: {
      const subject = `${profile.id === 'article-research-review' ? 30023 : 30000}:${author}:reviewed`
      const contributions = metrics.map((given, index) => contributeAddressableAssertion(ring, subject, given, members[index].priv, at(index), options))
      return { event: { ...aggregateAddressableContributions(ring, subject, contributions, options), created_at: NOW }, subject }
    }
    default: {
      const subject = profile.id === 'vendor-marketplace-signals' ? 'vendor:market.example:alice' : 'relay:wss://relay.example.com'
      const k = profile.subjectTagValue as string
      const contributions = metrics.map((given, index) => contributeIdentifierAssertion(ring, subject, k, given, members[index].priv, at(index), options))
      return { event: { ...aggregateIdentifierContributions(ring, subject, k, contributions, options), created_at: NOW }, subject }
    }
  }
}

/** The metric names a page's "Useful metrics" line gives, with any words beside them */
function usefulMetrics(id: string): { names: string[]; text: string } | undefined {
  const lines = readFileSync(join(pagesDir, `${id}.md`), 'utf8').split('\n')
  const start = lines.findIndex(line => /^- Useful metrics?( today)?:/u.test(line))
  if (start === -1) return undefined
  let text = lines[start]
  for (let index = start + 1; index < lines.length && /^ {2}\S/u.test(lines[index]); index++) text += ` ${lines[index].trim()}`
  return { names: [...text.matchAll(/`([a-z_]+)`/gu)].map(match => match[1]), text }
}

describe.each(PAGES)('%s', (id, names, before) => {
  const profile = getUseCaseProfile(id) as UseCaseProfile

  it('lists the metrics its page names, after those it listed before', () => {
    expect(profile.metrics.map(metric => metric.name)).toEqual(names)
  })

  it('lists each added metric as an optional secondary, with no bound', () => {
    for (const name of names.slice(before)) {
      const metric = profile.metrics.find(item => item.name === name)
      expect(metric, name).toMatchObject({ name, direction: 'count' })
      expect(metric?.contribution, name).toBeUndefined()
    }
  })

  it('has a page that names the metrics the profile lists, and no others', () => {
    const useful = usefulMetrics(id)

    expect(useful?.names.slice().sort()).toEqual(profile.metrics.map(metric => metric.name).sort())
    expect(useful?.text).not.toMatch(/\band (?:other )?supported\b/u)
  })

  // Guards, which hold on the parent too
  it('passes the definition check with no warnings', () => {
    expect(validateUseCaseProfileDefinition(profile)).toStrictEqual({ valid: true, errors: [], warnings: [] })
  })

  it('accepts three signers who each give every metric it lists', () => {
    const metrics = [0, 1, 2].map(index => Object.fromEntries(names.map(name => [name, name === 'rank' ? 90 + index : index + 1])))
    const { event, subject } = assertionFor(profile, metrics)

    expect(verifyUseCaseProfile(event, profile, { acceptedCircleIds: [circle.circleId], expectedSubject: subject, now: NOW }).issues)
      .toEqual([])
  })
})

describe('the use-case pages', () => {
  it('name as useful only metrics their profile lists', () => {
    const unlisted = USE_CASE_PROFILES.flatMap((profile) => {
      const listed = new Set(profile.metrics.map(metric => metric.name))
      const useful = usefulMetrics(profile.id)
      return (useful?.names ?? []).filter(name => !listed.has(name)).map(name => `${profile.id}: ${name}`)
    })

    expect(unlisted).toEqual([])
  })
})
