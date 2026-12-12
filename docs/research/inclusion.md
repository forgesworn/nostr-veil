# Did the organiser include my advisory ballot?

**Local experiment.** A witness holding a signed acceptance receipt can check whether the exact ballot appears in a particular signed result. The experiment uses synthetic keys and a simulated clock. It adds no event kind, public tag, network service or library export.

## Reproduce the comparison

From the repository root, with dependencies installed, run the tests against source. The second command uses the local package build, so run `npm run build` first if that build is absent or out of date.

```sh
npm test -- test/experiments/inclusion.test.ts
node --import tsx --input-type=module -e "import { runInclusion } from './examples/research/inclusion.ts'; console.log(await runInclusion())"
```

The [experiment](../../examples/research/inclusion.ts) runs in one process or browser worker. Four voters are eligible, two are needed for quorum and the witness uses three receipts from the first collector to check the candidate results. Each result has a valid organiser signature and passes Veil's advisory tally checks.

| Candidate | Ayes (`rank`) | Noes | Matched receipts | Missing ballots | Ballots without a matching receipt |
| --- | ---: | ---: | ---: | ---: | ---: |
| All three witnessed ballots | 2 | 1 | 3 | 0 | 0 |
| One aye omitted | 1 | 1 | 2 | 1 | 0 |
| Another member's aye substituted | 2 | 1 | 2 | 1 | 1 |

The substitution preserves both turnout and outcome. A witness looking only at totals would miss it. A missing ballot means the witness holds the collector's signed acknowledgement and cannot match it in that result. An unwitnessed ballot might simply have a receipt the witness never saw.

## Do two collectors agree?

Two simulated collectors use different keys and separate stores for the same motion. They accept the same aye and no in opposite orders and at different times. Each restores its own signed snapshot. After one voter retries, both collectors still acknowledge exactly the same pair (`agreedAfterRestore` is true).

Now one collector accepts a third voter's aye and the other accepts a fourth voter's aye. `compareCollectors` reports **two shared ballots, one only at the first collector and one only at the second**. The organiser uses these separate sets to build the first and third results above. The comparison neither merges the sets nor chooses a winner.

The witness pins each collector's public key separately. Each collector signs the sorted set of key images and commitments for that motion, alongside individual signed receipts. The witness verifies every receipt, removes duplicate deliveries and checks each set signature. Removing one distinct receipt in transit invalidates the set. Order, acceptance time and receipt signatures can differ between collectors. A shared image with a different ballot commitment counts as one difference on each side.

These signatures authenticate what each collector chose to report. Either can omit a receipt before signing its set, present different sets to different witnesses or replay an older signed set. Agreement establishes neither completeness nor freshness. Comparing sets also exposes matching key images across collectors. The single-worker rehearsal provides no evidence of independent operation on separate devices.

## Who checks what

1. The **organiser** signs the motion and the candidate results. Participants pin the organiser key, exact motion and electorate. They agree the collector's public key separately. The motion does not appoint the collector.
2. A **voter** signs one binary contribution with Veil's v2 LSAG proof. The **collector** checks the ballot through `acceptBallot` and stores one ballot and receipt per key image for the motion. The collector signs the acceptance time, motion ID, key image and ballot commitment with its separate Schnorr key. The voter can call `receiptMatches` with the original contribution to verify the acknowledgement.
3. The **witness** retains receipts independently of the collector's snapshot. It needs no secret key. `reconcile` verifies the signed advisory tally and applies strict NIP-85 validation before comparing receipts. The public assertion is kind **30383**. Both `d` and `e` identify the signed motion. The advisory profile requires each ballot's `rank` to be 0 or 1 and the aggregate to be their sum. The electorate is capped at 100 so the count fits the NIP-85 rank range.
4. The witness checks the collector signature, motion and time window on every receipt. Repeated copies count once. Conflicting acknowledgements for one image stop the comparison. For each verified `veil-sig`, the witness reconstructs the commitment from the key image, challenge, election ID, signed message, responses and domain. The signed message binds the circle and choice. A different contribution from the same image fails to match. JSON property order does not affect the commitment.

The experiment hashes UTF-8 JSON tuples with SHA-256, separating ballots, receipts, intake sets and snapshots by purpose under `nostr-veil:research:inclusion:v1`. This encoding is experimental. The NIP-85 tags alone carry no promise of inclusion.

## Retry, recovery and privacy

Within the open window, resending the original signed contribution returns the original receipt, including its signature and time. Keep the original bytes for a retry. Signing a new ballot can produce a different proof even for the same choice. A conflicting proof for an occupied image is refused. Submissions stop at the exclusive closing time.

The collector can serialise a signed JSON snapshot. Restoration with the same collector key checks the snapshot signature, motion, receipts and ballot proofs. The [tests](../../test/experiments/inclusion.test.ts) also restore an **older authentic snapshot**. An earlier snapshot can silently discard a later acceptance. Only a separately retained receipt reveals that gap here. This is an in-memory simulation with no disk writes, atomic cross-process store, trusted clock or rollback protection.

Receipts are transferable evidence. The key image links a receipt and its time to a public ballot and its choice. A voter sharing a receipt can expose their vote. A snapshot contains the ballots and receipts in clear text. Keep receipts, intake sets and snapshots private. The worker returns counts and check outcomes only. This experiment is unsuitable for coercion-sensitive or secret ballots.

## Decision gates

- **Stay experimental** until separate implementations agree on receipt encoding, key appointment, duplicate handling and how to resolve conflicting signed results. A collector can lie about acceptance or time. Two parties can be shown different results.
- **Before a live rehearsal**, test independent witnesses, delivery failure, lost replies, concurrent writes, crashes and rollback with a durable store that commits the deadline check, uniqueness and receipt together. Establish who retains evidence, for how long and how a voter challenges an omission without unwanted disclosure.
- **Limit the claim to witnessed receipts.** No comparison can account for a submission the collector never acknowledged or a receipt no witness saw. Independent review of the privacy and coercion risks is needed before considering use beyond synthetic advisory votes.
