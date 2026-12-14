import type { ResearchRun } from './research-worker.js'

export type Exercise = ResearchRun['id']
export const labs = {
  reader: {
    title: 'NIP-85', stage: 'Supported', question: 'Who stands behind this score?',
    intro: 'Three reviewers rate a field guide. A publisher signs the median. Compare what a Nostr client can read with what Veil can check.',
    boundary: 'A reader’s kind 10040 declaration selects a provider for 30383:rank. The assertion identifies the rated event in its d tag. Veil adds the public ring and signed ratings.',
  },
  inclusion: {
    title: 'Inclusion', stage: 'Research prototype', question: 'Did every ballot make it in?',
    intro: 'A club votes on an earlier meeting time. A witness keeps three signed receipts. Compare them with three versions of the final tally.',
    boundary: 'Veil’s advisory profile interprets rank as the yes count. NIP-85 alone gives it no voting meaning. Receipts stay separate and can reveal a ballot to anyone who obtains them.',
  },
  blind: {
    title: 'Blind enrolment', stage: 'Research prototype', question: 'Can a ticket stay off the roster?',
    intro: 'Three workshop guests each claim a pass. A ticket desk signs a concealed request. A separate registrar checks the pass and registers a fresh public key.',
    boundary: 'Only the rating and its Veil proof belong in the assertion. The ring keys are public and all three sign here. An operator could still link visits using timing or network records.',
  },
  hidden: {
    title: 'Private membership', stage: 'Research prototype', question: 'Can I get in without showing my ID?',
    intro: 'A reading room asks for proof of club membership. Two members can show the same group and expiry while keeping their individual numbers hidden.',
    boundary: 'This private BBS credential check emits no NIP-85 event. You trust the issuer. A copied credential could work too. Compare this with the fixed roster, where two stewards agree who was eligible at close.',
  },
  roster: {
    title: 'Fixed roster', stage: 'Research prototype', question: 'Can the issuer slip in a late guest?',
    intro: 'Two stewards approve one version of a 2,048-member list. Check four genuine proofs against that decision. The room receives no list or member number.',
    boundary: 'These saved test proofs use the Semaphore circuit. A one-use code links repeat attempts within the same round. The door needs an independent copy of the latest approved roster digest.',
  },
  confidential: {
    title: 'Confidential vote', stage: 'Research prototype', question: 'Open the reading room on Sunday?',
    intro: 'Three members cast encrypted ballots. Two trustees each supply a share to open the combined count. Try taking one share away.',
    boundary: 'One browser plays every role here. Both trustees acting together could read individual choices. A small group can also infer votes from a total. Use fictional ballots only.',
  },
  scale: {
    title: 'Large groups', stage: 'Research prototype', question: 'Can this device check 2,048 signatures?',
    intro: 'Each guest signs once with a disposable key. Your device checks the whole count against the agreed list and the exact closing record.',
    boundary: 'This count exposes which round keys took part. It gives up ring anonymity to keep each packet below 8 KiB. Choose Hide the roster to check nine private confirmations separately. A full private count of 2,048 took about four to six minutes on two charging Android phones. Those tests excluded delivery.',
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
      const check = run.report.inclusion
      if (check.proofValid && check.substitutionRefused && check.alternateRank === check.rank && original.verified && plain.selected && !plain.proofValid && changed.selected && !changed.proofValid
        && !other.selected && other.proofValid && changed.rank !== original.rank) return [
        view(original, 'Original rating', 'Rank ' + original.rank, 'The selected provider signed the rating. Veil checks three distinct signatures and recalculates the middle score.'),
        { action: 'Swap a rating', title: 'Same rank, different reviewers', warning: true,
          summary: 'A fourth member replaces a rating of 91 with another 91. The new proof and publisher signature verify. Two witnesses kept the original receipts, so the reader withholds the score.',
          facts: [['Median', String(check.rank)], ['New median', String(check.alternateRank)], ['Receipts', 'Mismatch']] },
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
      const d = run.report.decisions
      if (d.complete === 'accepted' && d.omitted === 'ballot-mismatch' && d.substituted === 'ballot-mismatch'
        && d.split === 'collector-disagreement' && d.fork === 'forked-close' && d.pending === 'appeals-open'
        && d.appealed === 'receipt-conflict' && collectors.agreedAfterRestore && collectors.shared === 2 && collectors.onlyFirst === 1 && collectors.onlySecond === 1
        && retryMatched && conflictRejected && complete.matched === receipts && !complete.unwitnessed
        && omitted.missing === 1 && substituted.unwitnessed === 1 && substituted.missing === 1
        && substituted.ayes === complete.ayes && substituted.noes === complete.noes) return [
        view(complete, 'All ballots', receipts + ' of ' + receipts + ' receipts match', 'The witness found every ballot it knew about. It cannot detect an omission if nobody kept a receipt.'),
        view(omitted, 'Leave one out', '1 receipt missing', 'The smaller tally still verifies. A signed receipt for a missing yes vote shows the collector accepted more ballots.'),
        view(substituted, 'Swap a ballot', '1 unwitnessed ballot', 'The score stays the same. One expected ballot is missing and another eligible key supplied a yes vote the witness never saw.'),
        { action: 'Compare collectors', title: 'Collectors disagree', warning: true,
          summary: 'After restoring their records, both collectors agreed on the first two ballots. Each then accepted a different third ballot. Their signed totals match, but the group needs to resolve the difference.',
          facts: [['Shared', String(collectors.shared)], ['Only at first', String(collectors.onlyFirst)], ['Only at second', String(collectors.onlySecond)]] },
        { action: 'Challenge the close', title: 'Appeal upheld', warning: true,
          summary: 'Both collectors restored an old record. A voter kept the missing receipt and submitted it in time. The chair must withhold the result.',
          facts: [['Collectors', 'Agree'], ['Receipt', 'Missing'], ['Decision', 'Withheld']] },
        { action: 'Publish twice', title: 'Two closing events', warning: true,
          summary: 'The ballots match, but the organiser signed two different final events. Readers cannot agree which event is final.',
          facts: [['Ballots', 'Match'], ['Event IDs', 'Differ'], ['Decision', 'Withheld']] },
        { action: 'Close early', title: 'Appeals still open', warning: true,
          summary: 'Every check has passed so far. The chair must leave time for voters to challenge a missing ballot.',
          facts: [['Collectors', 'Agree'], ['Appeals', 'Open'], ['Decision', 'Wait']] },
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
      break
    }
    case 'roster': {
      const r = run.report
      const facts: Scenario['facts'] = [
        ['Places', r.members.toLocaleString('en-GB')], ['Revision', String(r.revision)], ['Proof JSON', r.proofBytes + ' bytes'],
      ]
      if (Object.values(r.club).every(Boolean) && Object.values(r.journey).every(Boolean) &&
        r.accepted && r.validAlternatives && r.extraRejected && r.revokedRejected && r.obsoleteRejected && r.replayRejected) return [
        { action: 'Check the guest', title: 'On the agreed roster', facts,
          summary: 'The door checked both stewards’ signatures and the guest’s proof. It learnt that a place exists without seeing which place it was.' },
        { action: 'Add a late member', title: 'Extra entry refused', warning: true, facts,
          summary: 'The new guest has a valid proof for a larger list. Its fingerprint differs from the one the stewards agreed.' },
        { action: 'Remove a member', title: 'Withdrawn place', warning: true, facts,
          summary: 'The former member can still prove they had a place on yesterday’s list. That list no longer opens the door.' },
        { action: 'Use an old list', title: 'Obsolete roster', warning: true, facts,
          summary: 'This guest still belongs. Their old membership path needs to be refreshed before they can prove it again.' },
      ]
      break
    }
    case 'confidential': {
      const r = run.report
      const facts: Scenario['facts'] = [['Eligible', String(r.eligible)], ['Ballots', String(r.turnout)], ['Shares needed', r.threshold + ' of ' + r.trustees]]
      if (r.splitRejected && r.witnesses === 2 && r.verified && r.singleShareRejected && r.earlyReleaseRejected && r.replayRejected && r.omissionRejected && r.invalidChoiceRejected) return [
        { action: 'Read the total', title: r.ayes + ' yes · ' + r.noes + ' no', facts,
          summary: 'The reader checked eligibility, receipts and the proof of each allowed choice. The trustees opened the sum together.' },
        { action: 'Split the witnesses', title: 'Shares withheld', warning: true,
          summary: 'Both witnesses signed a set of three receipts. A different encrypted ballot appeared in one set. The trustees need matching records after the appeal deadline before they can open a total.',
          facts: [['Witnesses', String(r.witnesses)], ['Sets', 'Disagree'], ['Decision', 'Withhold']] },
        { action: 'Use one share', title: 'Both trustees required', warning: true, facts,
          summary: 'One share cannot open the count. Each trustee has to prove that their share belongs to the same encrypted total.' },
        { action: 'Vote twice', title: 'Duplicate refused', warning: true, facts,
          summary: 'The second ballot has a new ciphertext but repeats a signing key’s mark for this question. The first vote stands.' },
        { action: 'Submit a value of 2', title: 'Invalid choice', warning: true, facts,
          summary: 'An eligible signer tried to add two votes. Their proof fails because only zero and one are allowed.' },
        { action: 'Hide a ballot', title: 'Missing ciphertext', warning: true, facts,
          summary: 'An independently retained receipt has no matching encrypted ballot. The reader refuses to report a total.' },
        { action: 'Open early', title: 'Too early', warning: true, facts,
          summary: 'The trustee checks the closing time before supplying a share. This depends on the trustee following the rules.' },
      ]
      break
    }
    case 'scale': {
      const r = run.report
      const facts: Scenario['facts'] = [['Full check', r.checkMs.toLocaleString('en-GB') + ' ms'], ['Packets', String(r.chunks)], ['Largest', r.largestBytes.toLocaleString('en-GB') + ' B']]
      const sample = r.privateSample
      if (sample.accepted === 9 && sample.eligible === 2048 && sample.missingRejected && r.accepted === 2048 && r.largestBytes <= 8192 && r.missingRejected && r.duplicateRejected && r.alteredRejected && r.priorRoundRejected && r.budgetRejected) return [
        { action: 'Check everyone', title: '2,048 signatures verified', facts,
          summary: 'Every key on the agreed list signed this round. The packets used ' + r.totalBytes.toLocaleString('en-GB') + ' bytes in all. Try changing the evidence.' },
        { action: 'Hide the roster', title: sample.accepted + ' private confirmations',
          summary: 'Nine members of a separate 2,048-place group asked for a recap. Each proof carries a different one-use code. The reader sees no member keys and refuses the count if a packet is missing.',
          facts: [['Proofs checked', String(sample.accepted)], ['Check time', sample.checkMs + ' ms'], ['Payload', sample.bytes.toLocaleString('en-GB') + ' B']] },
        { action: 'Drop a packet', title: 'Count withheld', warning: true, facts,
          summary: 'One packet never arrived. Even if all the others are genuine, this reader refuses to announce a partial result.' },
        { action: 'Repeat a packet', title: 'Duplicate refused', warning: true, facts,
          summary: 'Replacing the second packet with a copy of the first keeps the size the same. The repeated keys give it away.' },
        { action: 'Swap signatures', title: 'Signature mismatch', warning: true, facts,
          summary: 'One key has been given a neighbour’s signature. Even with an updated closing record, the signature check fails.' },
        { action: 'Change round', title: 'Another round', warning: true, facts,
          summary: 'The list is unchanged. The signatures apply only to the round each guest agreed to join.' },
        { action: 'Limit the work', title: 'Budget exceeded', warning: true, facts,
          summary: 'This reader allows only 2,047 checks. It stops before verifying any signature and reports no count.' },
      ]
      break
    }
  }
  throw new Error('Unexpected experiment outcome')
}
