import { expect, it } from 'vitest'
import { replayJourney } from '../../examples/research/journey.js'
import sample from '../../examples/research/roster/journey.json'

it('rechecks the admissions across renewal, withdrawal, private appeal, reapplication and a later round', () => {
  expect(replayJourney(sample)).toEqual({
    members: 4, admitted: true, repeatDenied: true, renewed: true, recoveryDenied: true,
    withdrawalDenied: true, appealStillDenied: true, rejoinStillSpent: true, nextRoundAdmitted: true,
  })
})

it('withholds the entire journey on a bad signature, changed session, omitted revision or swapped proof', () => {
  for (const edit of [
    (x: typeof sample) => { x.rounds[2].roster.signatures.reverse() },
    (x: typeof sample) => { x.rounds[0].request.nonce = '1'.repeat(64) },
    (x: typeof sample) => { x.rounds.splice(3, 1) },
    (x: typeof sample) => { x.rounds[1].proof = x.rounds[0].proof },
    (x: typeof sample) => { x.rounds[4].policy.approvers.reverse() },
  ]) {
    const changed = structuredClone(sample)
    edit(changed)
    expect(() => replayJourney(changed)).toThrow()
  }
})

it('runs the blind application and signed decisions without exporting a key, ticket, receipt or seat', async () => {
  const { practiceClub } = await import('../../examples/research/club.js')
  expect(await practiceClub()).toEqual({ invitation: true, usedRefused: true, enrolled: true, renewed: true,
    withdrawn: true, cleared: true, readmitted: true })
})
