# Independent review brief

**Status on 13 December 2026 · Awaiting independent review.** All examples use synthetic data. The site and command-line exercises are suitable for learning and local evaluation. None of the new experiments has clearance for sensitive membership, binding ballots or real eligibility decisions. The existing npm profiles retain their existing contracts.

## Decision to make

For each row below, record one decision separately. Is the method suitable for an opt-in, non-binding exercise with a named operator, does it need changes first, or should the operator keep the simpler method? State the exact conditions and the strongest remaining privacy or integrity failure. A second implementation by the same project helps find disagreements. It cannot stand in for an independent reviewer.

| Boundary | Start here | What would stop a trial |
| --- | --- | --- |
| Invitation, enrolment and recovery | [Blind messages](./blind.md), [private register](../../examples/research/roster/desk.ts), [walkthrough](../../examples/research/roster/walkthrough.ts) | The ticket desk learns the signing key through the protocol or logs, an unlisted key obtains a path, a changed commitment takes over a place, or a restored backup creates a second entry. |
| Two doors | [Door state](../../examples/research/roster/doors.ts), [pairing checks](../../examples/research/roster/verify.ts), [failure cases](../../test/experiments/doors.test.ts) | Two fresh challenges consume the same place twice, a stale approval reopens a suspended door, or a lost reply is mistaken for a new grant. Check the actual circuit, proving key, trusted setup, message encoding, group updates and whether all doors share one authoritative store. |
| Votes and ratings | [Witness protocol](../../examples/research/inclusion/witness.ts), [processes](../../examples/research/inclusion/observer-cli.ts), [appeals](../../test/experiments/witness-store.test.ts) | The collector can replace one accepted contribution without a discrepancy in the final evidence, the reader accepts one witness twice or the appeal deadline excludes a timely receipt. Check how a holder could be pressured to reveal a receipt. |
| Encrypted vote | [Protocol](./confidential.md), [trustee state](../../examples/research/confidential/store.ts), [Ruby reader](../../examples/research/confidential/reader.rb) | A trustee releases on a disputed set, an invalid choice passes, the two readers disagree or custody permits one operator to regain both keys. Review the proof transcripts and inference from overlapping or small totals. |
| Large groups | [Count](../../examples/research/scale/anonymous.ts), [workload](../../examples/research/roster/crowd.ts), [phone measurements](./scale.md) | A partial count passes, changing the question preserves a proof, a second proof counts twice, an operator can link unrelated rounds using the evidence, or the work exceeds the reader's stated limit. Test a partial turnout as well as full attendance. |

## Reproduce the candidate

Start with a clean checkout. Record its commit, the three lockfile hashes, exact Node, npm, Ruby and OpenSSL versions and the devices used. Use Node 24. The optional proving files stay local. The browser test uses Chromium and also exercises the downloaded edition with networking disabled.

```sh
git rev-parse HEAD
git status --short
shasum -a 256 package-lock.json demo/package-lock.json examples/research/roster/package-lock.json
npm ci
npm --prefix demo ci
npm --prefix examples/research/roster ci --ignore-scripts
npm run build
npm run typecheck
npm --prefix examples/research/roster run typecheck
npm test -- test/experiments test/docs/research.test.ts
npm --prefix examples/research/roster run rehearse
npm --prefix examples/research/roster run walk
npm --prefix examples/research/roster run sample
ruby examples/research/confidential/replay.rb
npm exec -- playwright install chromium --only-shell
npm run test:demo -- test/browser/research.spec.ts
```

For a full workload use the [2,048-proof procedure](./scale.md#reproduce-the-measurements). Keep any new evidence separate from the supplied fixtures. Do not copy private databases, signing material, identifiers or personal details into a report.

## Check the proposed installation

Use two operators under separate control and disposable credentials. Trace what each sees in requests, clocks, access logs, terminal output, process arguments, storage journals and backups. Include a lost reply, interrupted close, offline door, old snapshot, withdrawal during admission and a signer who never receives an acknowledgement. Test whether the actual installation stops on uncertain state. File permissions and process separation alone cannot establish independence. Verify retention and deletion with the operator who controls the backups.

Have the reviewer choose additional cases. Record the evidence for each claim, the affected revision, reproducible steps, severity and residual uncertainty. Send sensitive findings through the project's [security reporting process](../../SECURITY.md). The reviewer should identify their independence and any conflicts, the exact deployment and revisions inspected, exclusions, unresolved findings, any required fixes and the results of retesting them. Record approval or refusal separately for each proposed use and version. Until then keep the examples synthetic.
