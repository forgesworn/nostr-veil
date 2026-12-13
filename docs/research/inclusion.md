# Did the organiser include my advisory ballot?

**Local experiment with synthetic keys only.** A witness checks the exact ballots in a signed result against two collectors’ signed records and any receipts submitted during an appeal period. A valid total can still fail this check. The browser and the offline command-line exercise use the [same decision code](../../examples/research/inclusion.ts). They add no public tag, event kind, library export or network service.

## Reproduce the comparison

Use Node 24 with the development dependencies installed. The [SQLite commands](../../examples/research/inclusion/cli.ts) require Node’s built-in `node:sqlite` module, which may print an experimental warning. Run from the repository root.

```sh
npm ci
npm run build
npm test -- test/experiments/inclusion.test.ts test/experiments/inclusion-store.test.ts
node --import tsx --input-type=module -e "import { runInclusion } from './examples/research/inclusion.ts'; console.log(await runInclusion())"
```

In the browser, open **Research → Inclusion**. A single worker simulates four eligible voters, a quorum of two, a witness and two collectors. The witness checks three receipts from the first collector against three alternatives. Each tally has a valid organiser signature and passes Veil's advisory checks.

| Candidate | Ayes (`rank`) | Noes | Matched receipts | Missing ballots | Unwitnessed ballots |
| --- | ---: | ---: | ---: | ---: | ---: |
| All three witnessed ballots | 2 | 1 | 3 | 0 | 0 |
| One aye omitted | 1 | 1 | 2 | 1 | 0 |
| Another member's aye substituted | 2 | 1 | 2 | 1 | 1 |

The substitution preserves turnout and outcome. A missing ballot means the witness cannot match an acknowledged contribution in the result. An unwitnessed ballot could have a receipt the witness never saw.

In a separate comparison the collectors take the same two ballots in opposite orders, restore their snapshots, then each takes a different third aye. They share two ballots and each has one the other lacks. Equal totals cannot settle the discrepancy.

## Run two collectors and a witness

The following shell block runs a complete rehearsal in about a minute. It makes fresh private directories under your home directory, starts a new process for every command and waits for two real deadlines. Run it as one block. The organiser makes the synthetic ballots for convenience. Each collector creates its own key and keeps its own [SQLite store](../../examples/research/inclusion/store.ts). The witness has a third store and needs no secret key. The `publish` command only writes a signed event to standard output.

```sh
(
  set -eu
  umask 077
  lab=$(mktemp -d "$HOME/.veil-inclusion-XXXXXXXX")
  printf 'Private synthetic files in %s\n' "$lab"
  inclusion_cli() { node --import tsx examples/research/inclusion/cli.ts "$@"; }
  wait_for_deadline() {
    node -e 'setTimeout(() => {}, require(process.argv[1])[process.argv[2]] * 1000 - Date.now())' "$lab/times.json" "$1"
  }

  first=$(inclusion_cli key "$lab/a")
  second=$(inclusion_cli key "$lab/b")
  inclusion_cli prepare "$lab/organiser" "$first" "$second" 30 30 > "$lab/times.json"
  brief="$lab/organiser/brief.json"
  inclusion_cli pin "$lab/a" "$brief"
  inclusion_cli pin "$lab/b" "$brief"
  inclusion_cli watch "$lab/witness" "$brief"
  for box in a b; do
    for i in 1 2 3; do
      inclusion_cli submit "$lab/$box" "$lab/organiser/ballot-$i.json" > "$lab/$box-$i.json"
    done
  done
  inclusion_cli check "$brief" "$first" "$lab/organiser/ballot-1.json" "$lab/a-1.json"

  wait_for_deadline closesAt
  for box in a b; do
    inclusion_cli seal "$lab/$box" > "$lab/$box-seal.json"
    inclusion_cli record "$lab/witness" seal "$lab/$box-seal.json"
  done
  inclusion_cli records "$lab/a" > "$lab/records.json"
  inclusion_cli publish "$lab/organiser" "$lab/records.json" > "$lab/tally.json"
  inclusion_cli record "$lab/witness" tally "$lab/tally.json"
  inclusion_cli record "$lab/witness" appeal "$lab/a-1.json"
  wait_for_deadline appealUntil
  inclusion_cli decision "$lab/witness"
)
```

Expect `true` for the voter's acknowledgement check, `incomplete` while evidence is missing, `appeals-open` while the matching receipt is checked and finally `accepted` with the exact event ID from `tally.json`. To try a split, repeat in a fresh directory and give collector B ballot 4 instead of ballot 3. The witness should report `collector-disagreement`. Delete the printed rehearsal directory and all transferred copies after the exercise.

**For separate operators**, install the same revision on each machine, allow longer windows with the two durations in seconds on `prepare`, and exchange only the necessary files over a private authenticated channel. The shell block uses one machine to show the order. Each operator keeps their own directory, key and database. Send the two public keys to the organiser. Before `pin` and `watch`, independently compare the full `brief.json` across participants, including the organiser key, motion ID, electorate, ordered collector keys and appeal deadline. The signed motion alone appoints no collector and sets no appeal deadline. A substituted brief could appoint an attacker's keys.

Deliver each original signed ballot to both collectors. Return each receipt to the voter for `check`. Give the witness both seals and every candidate closing event. The organiser needs one collector's recorded ballots to construct a candidate. Keep the witness available to receive appeals independently of the organiser.

## Retry, appeal and decision

- **Before close**, resend the same signed contribution with `submit` after a lost reply. The original receipt includes the same signature and acceptance time. Signing the same choice again can create a conflicting proof. The collector refuses another contribution for that image.
- **At or after close**, `recover COLLECTOR_DIR BALLOT_FILE` can retrieve an existing receipt for the exact contribution without adding a ballot. Contact the witness privately and use `record WITNESS_DIR appeal RECEIPT_FILE` for either collector's receipt. The witness checks the signature, motion, acceptance time, key image and commitment. A forged receipt fails the command. A missing or changed acknowledged contribution blocks the decision. No appeal adds a vote.
- **From close until the exclusive appeal deadline**, record both seals, each signed tally and any appeals. The witness timestamps arrival itself. A second valid event ID blocks the decision even for identical ballots. Two different valid sets sealed by the same collector also block it. A repeated delivery counts once. Check command success and retry failed transfers promptly. Late evidence is refused.
- **At the deadline**, only `accepted` together with the matching event ID permits reliance on this local comparison. Stop on `incomplete`, `collector-disagreement`, `forked-close`, `receipt-conflict` or `ballot-mismatch`. Preserve the evidence privately for the agreed dispute period. If the discrepancy cannot be explained, discard the round and start a fresh motion. This procedure has no automatic merge or majority override.

## What the checks establish

The voter signs a binary contribution with Veil's v2 LSAG proof. The collector calls `acceptBallot` and signs a receipt with a separate Schnorr key. The witness calls `reconcile` to verify the organiser's signature, advisory tally and strict NIP-85 syntax. Kind **30383** carries the signed motion ID in both `d` and `e`. This agreement uses `rank` for a sum of binary votes. A standard NIP-85 reader cannot infer voting semantics from that field.

The [browser checks](../../test/experiments/inclusion.test.ts) reconstruct the ballot commitment from the verified key image, challenge, election ID, signed message, responses and domain. JSON object key order does not matter. Each collector signs its set of key images and commitments. A separate closing signature binds the motion, both appointed collectors, appeal deadline, closing collector and sorted set including individual acceptance times. The two collectors' times can differ. The experiment hashes UTF-8 JSON tuples with SHA-256, separating purposes under `nostr-veil:research:inclusion:v1`.

The [storage checks](../../test/experiments/inclusion-store.test.ts) race two processes, kill a writer just before and just after SQLite commit, cross deadlines during writes, restore older databases, substitute a ballot and present conflicting signed closes. The store serialises writers with `BEGIN IMMEDIATE`, verifies the previous signed collector snapshot and commits the updated snapshot with its receipts before replying. It checks the local clock inside the transaction and again immediately before commit. A deadline does not bound the time the disk takes to finish a commit. Use local storage with reliable locking. This small example limits ballot files to 16 KiB, other inputs to 128 KiB and the witness to 32 distinct statements for four synthetic voters.

## Limits and privacy

The browser uses a simulated clock and no disk. Separate local processes exercise storage recovery. Independent operators, separate devices, power loss, trusted time, independent implementations and protocol and privacy review remain untested. An operator can lie about time, withhold a receipt, restore an older authentic database or hide a conflicting close from a witness. Only evidence reaching the witness in time can affect its decision. A witness whose own log is rolled back can forget a dispute.

Receipts and snapshots are transferable evidence. The key image links an acceptance time to a public choice. Someone holding a published contribution could request the corresponding receipt from an operator, so keep collector commands private. The files, databases and possible backups contain clear text. Agree who holds each copy and when to delete it. The browser returns counts and outcomes only. This experiment is unsuitable for secret or coercion-sensitive ballots.
