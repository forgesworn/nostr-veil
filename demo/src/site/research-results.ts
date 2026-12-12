import type { ResearchRun } from './research-worker.js'

export type Exercise = ResearchRun['id']
export const labs = {
  reader: {
    title: 'NIP-85', stage: 'Supported today', question: 'Who stands behind this score?',
    intro: 'Three reviewers rate a field guide. A publisher signs the median. Compare what a Nostr client can read with what Veil can check.',
    boundary: 'A reader’s kind 10040 declaration selects a provider for 30383:rank. The assertion identifies the rated event in its d tag. Veil adds the public ring and signed ratings.',
  },
  inclusion: {
    title: 'Inclusion', stage: 'Experiment 01', question: 'Did every ballot make it in?',
    intro: 'A club votes on an earlier meeting time. A witness keeps three signed receipts. Compare them with three versions of the final tally.',
    boundary: 'Veil’s advisory profile interprets rank as the yes count. NIP-85 alone gives it no voting meaning. Receipts stay separate and can reveal a ballot to anyone who obtains them.',
  },
  blind: {
    title: 'Blind enrolment', stage: 'Experiment 02', question: 'Can a ticket stay off the roster?',
    intro: 'Three workshop guests each claim a pass. A ticket desk signs a concealed request. A separate registrar checks the pass and registers a fresh public key.',
    boundary: 'Only the rating and its Veil proof belong in the assertion. The ring keys are public and all three sign here. An operator could still link visits using timing or network records.',
  },
  hidden: {
    title: 'Private membership', stage: 'Experiment 03', question: 'Can I get in without showing my ID?',
    intro: 'A reading room asks for proof of club membership. Two members can show the same group and expiry while keeping their individual numbers hidden.',
    boundary: 'This private BBS credential check emits no NIP-85 event. You trust the issuer. A copied credential could work too. Proving inclusion in a fixed secret roster is still open.',
  },
} satisfies Record<Exercise, { title: string, stage: string, question: string, intro: string, boundary: string }>

export interface Scenario {
  action: string
  title: string
  summary: string
  facts: [string, string][]
  warning?: boolean
}

// All outcomes come from a single run. A surprising result must never be
// described by the explanation for the expected result.
export function scenarios(run: ResearchRun): Scenario[] {
  switch (run.id) {
    case 'reader': {
      const { original, plain, changed, other, declaration } = run.report
      const view = (entry: typeof original, action: string, title: string, summary: string): Scenario => ({
        action, title, summary, warning: !entry.verified,
        facts: [
          ['NIP-85 · ' + entry.event.kind, 'Rank ' + entry.rank],
          ['Provider · ' + declaration.kind, entry.selected ? 'Selected' : 'Unlisted'],
          ['Veil · median', entry.proofValid ? 'Verified' : entry === plain ? 'Absent' : 'Rejected'],
        ],
      })
      if (original.verified && plain.selected && !plain.proofValid && changed.selected && !changed.proofValid
        && !other.selected && other.proofValid && changed.rank !== original.rank) return [
        view(original, 'Original rating', 'Rank ' + original.rank, 'The selected provider signed the rating. Veil checks three distinct signatures and recalculates the middle score.'),
        view(changed, 'Change the rank', 'Median mismatch', 'The provider signed a new rank of ' + changed.rank + '. Its signature checks out. The original contributions still give ' + original.rank + '.'),
        view(other, 'Switch provider', 'Different provider', 'The same ring proof verifies. This publisher is missing from the reader’s provider list, so the reader declines the rating.'),
        view(plain, 'Remove the proof', 'No ring proof', 'A standard reader can still display the publisher’s signed rank. There are no individual signatures to check.'),
      ]
      break
    }
    case 'inclusion': {
      const { receipts, retryMatched, conflictRejected, complete, omitted, substituted, collectors } = run.report
      const view = (entry: typeof complete, action: string, title: string, summary: string): Scenario => ({
        action, title, summary, warning: entry.missing + entry.unwitnessed > 0,
        facts: [
          ['Tally · verified', entry.ayes + ' yes · ' + entry.noes + ' no'],
          ['Receipts matched', entry.matched + ' of ' + receipts],
          ['Without receipt', String(entry.unwitnessed)],
        ],
      })
      if (collectors.agreedAfterRestore && collectors.shared === 2 && collectors.onlyFirst === 1 && collectors.onlySecond === 1
        && retryMatched && conflictRejected && complete.matched === receipts && !complete.unwitnessed
        && omitted.missing === 1 && substituted.unwitnessed === 1 && substituted.missing === 1
        && substituted.ayes === complete.ayes && substituted.noes === complete.noes) return [
        view(complete, 'All ballots', receipts + ' of ' + receipts + ' receipts match', 'The witness found every ballot it knew about. It cannot detect an omission if nobody kept a receipt.'),
        view(omitted, 'Leave one out', '1 receipt missing', 'The smaller tally still verifies. A signed receipt for a missing yes vote shows the collector accepted more ballots.'),
        view(substituted, 'Swap a ballot', '1 unwitnessed ballot', 'The score stays the same. One expected ballot is missing and another eligible key supplied a yes vote the witness never saw.'),
        { action: 'Compare collectors', title: 'Collectors disagree', warning: true,
          summary: 'After restoring their records, both collectors agreed on the first two ballots. Each then accepted a different third ballot. Their signed totals match, but the group needs to resolve the difference.',
          facts: [['Shared', String(collectors.shared)], ['Only at first', String(collectors.onlyFirst)], ['Only at second', String(collectors.onlySecond)]] },
      ]
      break
    }
    case 'blind': {
      const { issued, enrolled, circleSize, proofValid, retryMatched, rejected, nip85, distinctSigners } = run.report
      const facts: Scenario['facts'] = [
        ['Passes issued', String(issued)], ['Roster size', String(circleSize)], ['Repeat use', 'Refused'],
      ]
      if (proofValid && retryMatched && issued === enrolled && circleSize === enrolled
        && nip85.signed && nip85.strict && nip85.standardReader && Object.values(rejected).every(Boolean)) return [
        { action: 'Enrol the guests', title: enrolled + ' keys enrolled', facts,
          summary: 'The desk saw a ticket and a blinded request. The registrar saw the new key and proof of control. Neither message contained both the ticket and key.' },
        { action: 'Reuse a pass', title: 'Repeat refused', warning: true, facts,
          summary: 'Two copies arrived together. Only one added a key. Retrying the same request at the ticket desk also returned the original response.' },
        { action: 'Read the rating', title: 'Rank ' + nip85.value,
          facts: [['NIP-85 kind', String(nip85.kind)], ['Distinct signers', String(distinctSigners)], ['Veil · median', 'Verified']],
          summary: 'The new ring rated an event. A standard reader saw the rank. The Veil reader also checked it against the signed ratings.' },
      ]
      break
    }
    case 'hidden': {
      const r = run.report
      const facts: Scenario['facts'] = [
        ['Proof size', r.proofBytes + ' bytes'], ['Fields shown', String(r.disclosedMessages)], ['Fields hidden', String(r.hiddenMessages)],
      ]
      if (r.accepted && r.peerAccepted && r.replayRejected && r.wrongAudienceRejected && r.expiredRejected
        && r.wrongIssuerRejected && r.tamperRejected && r.wrongChallengeRejected && r.freshProofAccepted && r.proofsDiffer) return [
        { action: 'Check membership', title: 'Membership verified', facts, summary: 'The room checked the issuer’s signature through a proof. Both members could enter without sending a roster or a member number.' },
        { action: 'Replay the proof', title: 'Replay refused', warning: true, facts, summary: 'This challenge has already been used. Presenting the same proof again cannot reopen the door.' },
        { action: 'Change room', title: 'Wrong audience', warning: true, facts, summary: 'The proof was made for another room. Even with the right issuer, the audience has to match.' },
        { action: 'Let it expire', title: 'Credential expired', warning: true, facts, summary: 'The challenge is still fresh, but the membership term has ended. Both have to be current.' },
        { action: 'New challenge', title: 'Fresh proof accepted', facts, summary: 'During the valid term, a new challenge needs its own proof. The same member can answer again. Membership alone cannot enforce one vote per person.' },
      ]
    }
  }
  throw new Error('Unexpected experiment outcome')
}
