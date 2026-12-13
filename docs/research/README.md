# Nostr Veil research and capability roadmap

**Can a correct result leave somebody out?** Yes. In the inclusion experiment, two published tallies both show two votes for and one against. All six ballot checks across those two versions pass. Only one version contains the three contributions the witness was expecting.

This roadmap starts with what a Nostr reader can check today. Each proposed change has a decision it should improve and a test that could rule it out. The order reflects dependencies, with no promised release dates. The [75 supported profiles](../use-cases.md) keep their existing contracts.

## Try the lab

Use Node 24 for the research dependencies. From the repository root, run the following commands. The tests use source directly. The command-line examples import the local build.

```sh
npm ci
npm --prefix demo ci
npm run build
npm test -- test/experiments test/docs/research.test.ts
npm run demo
```

Open **Research** on the home page or append one of the query strings below to the local site URL. To take it away, run `npm --prefix demo run build` and open `demo/dist/use-cases/veil.html` in a browser. Choose **Research** again. The exercises use synthetic keys and data. One browser simulates the parties or rechecks saved synthetic evidence. The calculations run locally without a relay, account or external proof service. The command-line guides also let you separate collectors, desks and trustees into different processes.

| Exercise | Status | Try this | What the result establishes |
| --- | --- | --- | --- |
| [NIP-85 reader](../../examples/research/reader.ts) `?research=reader` | Supported primitives | Change the rank, then switch provider | The provider signature, the reader’s choice of provider and the ring calculation answer different questions. |
| [Inclusion](../../examples/research/inclusion.ts) `?research=inclusion` | Local experiment | Leave out a ballot, then substitute another yes | A separately retained receipt exposes a missing contribution even at the same total. |
| [Blind enrolment](../../examples/research/blind.ts) `?research=blind` | Local experiment | Reuse a pass, then read the rating | The ticket desk and registrar can check different messages. The three new keys produce a verifiable event rating. |
| [Private membership](../../examples/research/hidden.ts) `?research=hidden` | Local experiment | Change rooms, replay the proof and let the credential expire | A room can verify an issuer’s statement while the member number stays hidden. The issuer controls eligibility. |
| [Fixed roster](../../examples/research/roster.ts) `?research=roster` | Local experiment | Present an older proof or add another guest | Only an approved current root can admit a guest, even when the alternative proofs are valid. |
| [Confidential vote](../../examples/research/confidential.ts) `?research=confidential` | Local experiment | Remove a trustee or a ciphertext | Two trustees must supply verifiable shares for the same witnessed total. |
| [Large groups](../../examples/research/scale.ts) `?research=scale` | Local experiment | Verify 2,048 signatures and drop a packet | A reader can check the count in bounded packets when round keys are visible. |

The experiments live in the examples directory. Installing the public library does not provide these experimental entry points. The site exports signed synthetic events for the reader comparison. For the other experiments it exports measurements and outcomes only. Do not use those reports as evidence of a real vote, member or ticket.

## Follow one member through a meeting

Start with **Fixed roster** and choose **Walk through a membership**. In the [four-place reading room](./roster.md#one-guest-two-doors), the member claims a ticket, accepts an invitation, enters once, renews, restores a backup, appeals a withdrawal and tries to enter again. Both doors must honour the first admission until the next meeting. The browser uses fresh keys for the application and replays saved door proofs separately. The command-line rehearsal connects the roles through separate processes and private stores.

Then try **Swap a rating** in the reader and **Split the witnesses** in the confidential vote. The [witness guide](./inclusion.md#independent-witnesses-for-ratings-and-encrypted-votes) explains how to withhold a result even when the underlying calculation passes. A [Ruby reader](./confidential.md#recount-with-ruby-and-openssl) rechecks the encrypted result without JavaScript. Under **Large groups**, **Hide the roster** checks nine private contributions from 2,048 eligible places. A [full turnout run](./scale.md#a-count-without-a-visible-roster) measured the cost on two phones.

These are research exercises. See the [review checklist](./review.md) for the evidence still needed before real use.

## Start with NIP-85

The [Trusted Assertions draft](https://github.com/nostr-protocol/nips/blob/master/85.md) gives a reader an addressable, signed result about a subject. A provider can replace it. For a decision that needs to be reproduced, retain the exact signed event ID and agree which version counts at close.

| Kind | Subject in the `d` tag | Example | What else a Veil reader checks |
| --- | --- | --- | --- |
| 30382 | Public key | Reputation of an issuer | The accepted circle and any self-influence policy. A high rank grants no credential. |
| 30383 | Event ID | Rating of one signed note | The exact note, distinct contributors, expected calculation and bounds. |
| 30384 | Addressable event coordinate | Review of an article | Pin the reviewed revision separately. The address can stay fixed while the text changes. |
| 30385 | NIP-73 identifier | Review of an external work | Agree on the canonical identifier and matching type hint before signing. |
| 10040 | Provider preferences use `kind:metric` tags instead | Which service may supply `30383:rank` | Authenticate the preference owner. Check the service key for this metric and agree on the ring separately. |

Use distinct service keys for different algorithms and for personalised results as the draft specifies. The reader chooses a service. Contributors use their own keys. The issuer of a credential and the collector of a receipt have separate responsibilities.

### How to read the four versions of one score

In the [reader exercise](../../examples/research/reader.ts), six keys form the agreed ring. Three sign ratings of 65, 78 and 91. A separate publisher signs a kind 30383 event. The client checks the signed kind 10040 preference, the note and the publisher signature. It can parse the assertion using only the [NIP-85 layer](../../src/nip85/index.ts). Veil additionally requires a v2 proof from the agreed ring, at least three distinct signers, a median and one integer rank from 0 to 100 per signer.

| Signed alternative | Standard rank | Chosen provider | Ring calculation | Decision under this reader’s policy |
| --- | ---: | --- | --- | --- |
| Original | 78 | Yes | Valid | Accept |
| Provider signs a changed rank | 92 | Yes | Disagrees | Reject |
| Another provider signs the same proof | 78 | No | Valid | Reject |
| Chosen provider signs only the ordinary assertion | 78 | Yes | Absent | Insufficient evidence |

A plain assertion can be a useful signed rating. A reader that requires a Veil proof should never silently fall back to accepting it. Try the [reader tests](../../test/experiments/reader.test.ts) to compare the standalone parser and the proof check.

**Preserve the meaning of fields.** NIP-85 defines `rank` as a normalised integer from 0 to 100. The existing [advisory voting profile](../../src/profiles/voting.ts) uses a bounded sum of binary votes in this field under an explicit agreement. A generic reader sees a rank and cannot infer turnout, the question, a yes count or a mandate. Keep advisory tallies in their agreed context. A budget, ciphertext, attendance count, receipt or credential needs its own private representation. If a new result has no honest NIP-85 meaning, leave it out of the assertion.

## 1. Verifiable inclusion

**Decision.** Can a KithMoot chair rely on the announced count? Can a Heartwood maintainer see that an inconvenient test result went missing?

The [receipt experiment](./inclusion.md) records acceptance separately from publication. A voter can check their receipt against their signed contribution. A witness can compare it with an exact final proof. A retry after restoring a signed snapshot returns the same receipt while the window is open. Two simulated collectors agree after restoring their first two receipts. Each then accepts a different third ballot. Their signed intake records reveal two shared ballots and one unique to each side. An older signed snapshot can still lose later acceptances. The [two-collector exercise](./inclusion.md) also tests a disk-backed store, independent signed closing records, lost replies, conflicting event IDs and private appeals with a deadline. Try it with different operators before drawing conclusions about independence.

| Capability | Next delivery | Test that blocks promotion |
| --- | --- | --- |
| Inclusion of acknowledged contributions | Two separately operated collectors, durable acceptance, an appeal route and a cut-off for challenges | Lose an acknowledgement, restart, substitute a ballot and present two different closing events. Fail the decision on any unexplained difference. |
| Collector-free aggregation | Give each reader the same signed brief, an agreed close and a bounded way to reconcile independently received contributions | Withhold a different contribution from each reader. Neither may report a common final result until the discrepancy is resolved. |

A receipt can link its holder to a public choice. Keep it private, set a deletion date and decline this approach where someone could demand proof of a vote. Without independent acknowledgement evidence a verified count remains a lower bound.

## 2. Private membership

**Decision.** Can someone enter a group without the ticket desk learning their future signing key? Can the room check eligibility without importing a membership list?

The [blind enrolment experiment](./blind.md) uses a separate [blind RSA](https://www.rfc-editor.org/rfc/rfc9474.html) signing key for the synthetic workshop. Three tickets yield three keys. Their signed event rating is 72. Everyone reading the proof can see all three keys. The [separate desks](./blind.md) exercise lost replies, conflicting requests, withdrawal and signed roster handoff. The [private eligibility experiment](./hidden.md) uses a shared issuer and a [BBS proof](https://datatracker.ietf.org/doc/html/draft-irtf-cfrg-bbs-signatures-15) to disclose the club and common expiry while hiding the member number. It emits no Nostr event. These are independent experiments. Combining their outputs does not establish a hidden ring. The [fixed roster comparison](./roster.md) checks a proof against a root signed by two stewards and pinned separately. It refuses late additions, withdrawal and stale paths without sending the list to the door.

| Capability | Next delivery | Test that blocks promotion |
| --- | --- | --- |
| Blind enrolment | Separate issuer and registrar deployments. Agree how to renew, replace, withdraw and appeal without restoring the identity-to-key link in [membership records](../ring-membership.md). | Race redemption at two desks. Reissue after a lost reply. A ticket must never add a second live place. Check whether timing, reused identifiers or logs link the two visits. |
| Secret membership against an agreed roster | Compare issuer credentials with a proof against a fixed roster commitment. Define who approves changes and how a holder learns their current status. | Try an extra credential minted after close, a revoked member and an obsolete roster. Refuse all three without delivering the member list to the verifier. |

For a first trial use a fictional reading room and a disposable event. Treat one key, one credential, one ticket and one person as four different claims.

## 3. Confidential contributions

**Decision.** Can a group check an outcome even when the individual answers must stay secret? The [two-trustee experiment](./confidential.md) encrypts each binary answer and checks an aggregate with two decryption shares. Ordinary Veil assertions publish every signed value inside the proof. Encrypting the delivery channel still lets the recipient read it.

| Capability | Next delivery | Test that blocks promotion |
| --- | --- | --- |
| Private voting | Compare a dedicated encrypted ballot workflow with independent tally holders. Bind eligibility, an allowed choice and inclusion to the same encrypted ballot. | A single operator reads a choice before close, a repeated ballot changes the total, or an independent reader cannot verify the aggregate. |
| Confidential reporting escrow | Try matching synthetic reports under a pre-agreed threshold. Provide a separate direct route for an individual who wants help. | A recipient sees the first report, can test guesses against it or unlocks disclosure by repeating one report. Never trial with real allegations. |
| Private benchmarking | Use fictional Heartwood measurements. Bind each hidden input to an agreed unit, interval and reporting device. Verify the aggregate and minimum cohort size. | A valid range proof for another input is accepted or comparing overlapping releases reveals one measurement. |
| Ranked, weighted and quadratic decisions | Specify one ballot grammar, tie rule, weight source and common budget. Start with play credits and a public reference count. | Accept two first choices, a duplicated allowance across proposals or a weight which uniquely identifies a participant. |

See the [comparison with nostr-anon-vote](./confidential.md) for the limits of a single tally key. Evaluate `range-proof` separately for bounds on committed values. Each solves part of a different problem. Neither experiment here establishes receipt-free elections or protects participants from coercion.

## 4. Repeat participation

**Decision.** Can a member earn something over time or use a limited allowance without creating a permanent activity record? This needs a clear agreement on which actions may be linked, who may link them and when that link expires.

| Capability | Next delivery | Test that blocks promotion |
| --- | --- | --- |
| Portable reputation | Have two communities agree on a narrow issuer claim, validity window and correction route. Present with fresh community keys. | A stale claim remains usable after withdrawal or the two readers receive a stable holder identifier. |
| Private proof of experience | Use fictional concert attendance or Gamestr achievements. Prove a threshold across distinct occasions while hiding dates and venue history. | One attendance credential counted three times qualifies for a returning fan benefit. Attendance still says nothing about listening time. |
| Unlinkable allowances | A Wok room permits three questions per meeting. Compare a session counter with limited-use anonymous credentials and shared redemption state. | Two replicas both accept the last use, a fourth question succeeds or the operator can group all three by a stable session. |
| Verifiable fair draws | Freeze eligible entries, allow private inclusion checks, then use independently determined randomness and a winner-bound claim for fictional studio slots. | The organiser can remove a loser undetected, choose a new seed after seeing the result or redirect a winning claim. |
| Anonymous delegation | Bind a mandate to one motion, authority and expiry. Define withdrawal and whether a direct vote supersedes it. | Both delegate and delegator count, or a revoked mandate survives a restart. |

A Signet credential may inform eligibility. A different persona from `nsec-tree` may help separate contexts. Neither alone establishes private continuity. Dominion can control future access to an edition but cannot retract a copy already received.

## 5. Larger groups

**Decision.** Could a federation or a large audience verify a result on ordinary phones? Start with the exact number of eligible keys, contributions and bytes that a target application expects. A compact eligibility presentation says nothing about the cost of a full LSAG tally. The [device comparison](./scale.md) measures both and checks 2,048 disposable round keys with two implementations. Round keys reveal participation and are suitable only where this is acceptable.

| Capability | Next delivery | Test that blocks promotion |
| --- | --- | --- |
| Mass participation | Compare current LSAG, [sharded counts](../use-case-pages/sharded-counts.md) and a compact membership design. Record proof bytes, transport limits, cold and warm verification, memory and battery on target devices. | A missing shard, duplicate across agreed scopes, unsupported signer or exhausted verification budget produces an accepted total. |
| Independent verification | Publish synthetic fixtures with the exact subject, proof version, service, circle policy, deadline and expected outcome. Compare two implementations and test interrupted delivery. | Two implementations disagree, a partial view silently passes, or a plain NIP-85 client misreads a new field. |

For Flock, test whether each required community contributed before considering a combined figure. For Wildbloom, independently check retrieval of the same bytes. Distinct signer keys alone cannot establish distinct storage operators or replicas.

## When to move beyond the lab

1. Name the decision, a willing operator and a simpler alternative. Drop the work if a signed statement or ordinary private poll works equally well.
2. Specify the subject and publisher policy, the exact NIP-85 interpretation if any, the private messages, retention and what each participant can infer. Never publish raw research data to test discovery.
3. Reproduce the positive case and every rejection above with synthetic inputs. Test recovery at the real storage boundary, including simultaneous writers, expired state and loss of an acknowledgement.
4. Verify interoperability on a second implementation and measure the intended device and transport. Seek independent protocol and privacy review before handling sensitive data. Record its scope and unresolved findings separately from software tests.
5. Add a supported profile only when the public metric and verification rules have a clear shared meaning. Keep host-specific collection, credential exchange and governance in their own layers. Preserve existing NIP-85 readers and earlier proofs.
