# Can two trustees open only the combined count?

**Synthetic research only.** Four keys are eligible to answer “Open the reading room on Sunday?” Three vote. A reader with the agreed election details, three independently retained acknowledgements, the encrypted ballots and two verified decryption shares can recover **two ayes and one no**. Neither trustee needs to open a ballot. Both trustees together could decrypt individual choices, including before close.

The [browser exercise](../../examples/research/confidential.ts) runs all roles in one worker. The [offline command-line rehearsal](../../examples/research/confidential/cli.ts) separates the two trustees and the reader into different processes. It creates no service, relay event, NIP-85 metric or library export. It has had no independent protocol review. Do not run a real election or collect personal information with it.

## Reproduce the result

With development dependencies installed, run the [tests](../../test/experiments/confidential.test.ts) against source. The command-line example uses the local library build.

```sh
npm run build
npm test -- test/experiments/confidential.test.ts test/experiments/confidential-cli.test.ts
node --import tsx --input-type=module -e "import { runConfidential } from './examples/research/confidential.ts'; console.log(runConfidential())"
```

The lab returns counts and check outcomes only. Each run generates fresh keys and proofs. Expect `verified` and all six rejection flags to be true.

| Attempt | Why it fails |
| --- | --- |
| Split the witnesses | Two signatures over different receipt sets cannot authorise the close. |
| Open with one share | The two independent key contributions are both needed. Losing either stops the tally. |
| Release before close | Each trustee checks its own supplied clock. Time in this exercise is simulated. |
| Sign a second choice | The same eligible key produces the same image in this round. The collector rejects the conflict. The reader also rejects a repeated image. |
| Drop a ballot | The separately retained acknowledgement set has an unmatched entry. Tests also substitute another valid aye at the same total. |
| Encrypt two | The exercise adds one to an encrypted aye and signs again as an eligible voter. The binary choice proof fails. |

The tests separately check masks under known synthetic keys, unanimous counts, forged shares, transferred proofs, mismatched elections and two different acknowledgement times for the same ballot. The mask check is an arithmetic example. It cannot establish general ballot secrecy.

## Rehearse separate trustee processes

Run this block from the repository root after building. Use a POSIX system and a Node release with built-in `node:sqlite` enabled, such as Node 24. Node may print an experimental SQLite warning to standard error. The eight-second poll uses the actual system clock. If setup misses close, start over in a new directory.

```sh
(
  set -eu
  umask 077
  lab=$(mktemp -d "$HOME/.veil-trustees-XXXXXXXX")
  printf 'Private rehearsal directory %s\n' "$lab"
  poll="$lab/poll"
  confidential_vote() { node --import tsx examples/research/confidential/cli.ts "$@"; }
  for seat in a b
  do
    confidential_vote key "$lab/$seat" > "$lab/key-$seat.json"
  done
  confidential_vote prepare "$poll" "$lab/key-a.json" "$lab/key-b.json" 8 > "$lab/expected"
  for seat in a b
  do
    confidential_vote pin "$lab/$seat" "$poll/brief.json" > "$lab/pin-$seat"
    cmp "$lab/expected" "$lab/pin-$seat"
  done
  sleep 8
  for seat in a b
  do
    confidential_vote witness "$lab/$seat" "$poll/receipts.json" > "$lab/seen-$seat"
  done
  cmp "$lab/seen-a" "$lab/seen-b"
  for seat in a b
  do
    confidential_vote release "$lab/$seat" "$poll/ballots.json" > "$lab/share-$seat.json"
  done
  confidential_vote verify "$poll/brief.json" "$poll/receipts.json" "$poll/ballots.json" \
    "$lab/share-a.json" "$lab/share-b.json"
)
```

Expect `{"turnout":3,"ayes":2,"noes":1}`. Each invocation is a fresh process. The organiser knows the three synthetic choices and receives only the trustees' public keys. It creates the election brief, ballots and receipts. For this rehearsal, a single directory simulates their different delivery routes. In a separated setup each trustee needs an independently authenticated brief before close and a complete receipt set obtained from witnesses at close. Never let the ballot supplier choose the expected set.

- **Compare before releasing.** `pin` stores one immutable election in each [trustee database](../../examples/research/confidential/store.ts) before the exclusive closing time. Only at or after close can `witness` lock a verified receipt set. It prints the count and H("witness", E, sorted receipt digests). Compare the outputs from both trustees before sending either any ballots. Stop on any difference.
- **Retry safely.** Repeat `release` with the same ballots after losing a reply. A writer takes an immediate SQLite transaction, reconciles every ballot against the pinned receipts, and commits the share and its proof before printing them. A second writer reads the committed proof. A different receipt set or missing ballot stops the process. The separate `verify` command opens neither trustee database.
- **Protect the files.** The printed directory contains two unencrypted SQLite databases with secret keys. Each trustee directory is created with mode 0700 and its database with 0600. Never share or archive these files. Remove the disposable directory after the rehearsal. The example uses one OS account, so the processes share access. Copied databases, rollback, a compromised host or a forged system clock can defeat local protections.
- **Reproduce the failure cases.** The [CLI tests](../../test/experiments/confidential-cli.test.ts) race two different receipt sets, try simultaneous releases, terminate a writer immediately before and after commit and retry in a new process. They use `prepare` with the optional `--fork` flag to produce a second synthetic collector view with the same totals. Ordinary preparation creates only the agreed set.

## Recount from separate records

Use the [JSON record types](../../examples/research/confidential/types.ts) with the role functions below. Each party must obtain the same brief independently of the tally. Treat a thrown error or a failed receipt check as a reason to stop.

1. **Appoint the trustees.** Each calls `createTrustee()` once and gives out only its `key`, including a Schnorr proof of possession. Agree on a fresh round name, question, opening and closing times, 3–16 eligible x-only public keys, a separate collector key and both trustee keys in order. Compare `electionId(election)` through an authenticated channel. The lab has no channel for doing this. The fixed threshold is two of two.
2. **Cast and acknowledge.** The voter calls `cast(election, voterSecretHex, bit)`, where 1 means aye and 0 means no. The collector calls `openBox(election, collectorSecretHex)` once. Its `submit(ballot, now)` checks the election-scoped LSAG, choice proof and time, then signs a receipt for the exact ballot. Opening time is inclusive and closing time exclusive. An exact retry while open returns the original receipt. Keep the original encrypted ballot for retries.
3. **Witness inclusion.** Check `receiptMatches(election, ballot, receipt)` and convey each valid receipt separately to the witnesses. Obtain the encrypted list from `box.ballots()`. A witness needs the complete agreed receipt set to check inclusion. The collector cannot establish its own completeness by supplying both lists.
4. **Release once.** At or after close each trustee calls `release(election, ballots, receipts, now)` on its own instance. Each recomputes the aggregate after verifying every ballot and receipt, exact set equality, unique images and at least three participants. It refuses a different closing set after its first release. An identical set in another order returns the original share.
5. **Read independently.** Pass only the agreed brief, encrypted list, independently retained receipts, both shares and the reader's clock to `readTally(election, ballots, receipts, shares, now)`. Compare the returned turnout, ayes and noes with any announced result. The reader needs no signing or decryption key. The lab's outcome-only report cannot replace these records.

## How the evidence fits together

The [companion voting code at 8087e9e](https://github.com/forgesworn/nostr-anon-vote/blob/8087e9e196a53329dc876430319b66a2cc7b7fa3/src/voting.ts#L395-L405) signs a commitment to encrypted content with LSAG. It encrypts to the first tally key and [decrypts each choice](https://github.com/forgesworn/nostr-anon-vote/blob/8087e9e196a53329dc876430319b66a2cc7b7fa3/src/voting.ts#L620-L644) with one private key. A threshold tag alone cannot prevent that holder from reading a choice. This experiment uses the same ring-signature dependency with Veil's agreed trust circle and a separate ballot format.

The [proof code](../../examples/research/confidential/proofs.ts) uses exponential ElGamal on secp256k1. For base point G and public trustee points X and Y, let K = X + Y. A fresh secret r masks bit m as the pair (R, C) = (rG, rK + mG).

- A disjunctive Chaum–Pedersen proof shows knowledge of r for either (R, C) or (R, C − G) relative to bases G and K. Its challenge binds the election, key image and both ciphertext points. Another member cannot simply sign a copy under a fresh image. The LSAG signs the same fields and both proof branches.
- The collector's receipt binds the election, the complete signed ballot and time. Each trustee and reader adds the R points and C points separately. Write the sums as A and B.
- The holder of x with X = xG returns D = xA and proves equality of the discrete logarithms of X and D relative to G and A. The other trustee does the same for Y. Each proof binds the closing set. Subtract both factors from B and compare with 0G through turnout × G. The matching integer is the aye count.

See [ElectionGuard on proving binary selections](https://electionguard.vote/concepts/Verifiability/), [Helios on trustee verification and recounting](https://sites.google.com/site/heliosvoting/verification-specs/helios-v3-verification-specs) and [RFC 9497 §2.2 on discrete logarithm equality](https://www.rfc-editor.org/rfc/rfc9497.html#section-2.2). The curve, transcript and composition here are experimental. No compatibility with those protocols is claimed.

### Transcript for a second reader

Let H(purpose, …fields) be lowercase hex SHA-256 of UTF-8 JSON for the array `["nostr-veil:research:confidential:v1", purpose, ...fields]`, without whitespace. Use the string encoding of `JSON.stringify` without Unicode normalisation. Keep non-ASCII characters as UTF-8, escape quotes, backslashes and control characters and refuse isolated surrogates. Text fields are nonblank and at most 512 UTF-16 code units. Points are compressed SEC1 hex. Scalars are 32-byte big-endian hex below the group order q. Hex is lowercase throughout. Interpret challenge hashes as integers modulo q. Hash the fields below in order.

| Purpose | Fields after the purpose |
| --- | --- |
| `trustee` | Compressed trustee point. Check its BIP-340 signature over the 32 hash bytes using the point's x-coordinate. |
| `election` | Round, question, opening time, closing time, Veil circle ID, collector key, ordered array of two trustee points. Call this digest E. |
| `choice` | E, image, R, C, two reconstructed commitments for 0, then two for 1. With proof scalars [c₀, z₀, c₁, z₁], branch i gives zᵢG + cᵢR and zᵢK + cᵢ(C − iG). Require c₀ + c₁ modulo q to equal the challenge. |
| `eligible` | E, image, R, C, choice proof array. Verify the LSAG over the digest's hex text using E as election ID, sorted roster and ring-sig's default domain. |
| `ballot` | Eligibility message, LSAG initial challenge, LSAG response array. This digest is the receipt ID. |
| `receipt` | E, receipt ID, acceptance time. Verify the collector's BIP-340 signature over the hash bytes. |
| `close` | E, lexicographically sorted array of receipt digests, A, B. |
| `share` | Close digest, trustee point X, A, factor D, zG + cX, zA + cD. Require c from the proof [c, z] to equal this challenge. |

## Require both witnesses

The original `pin`, `witness`, `release` path trusts the receipt set supplied to each trustee. To require two signed witness records, use the [observed intake](./inclusion.md#independent-witnesses-for-ratings-and-encrypted-votes) and the following alternative from the outset. Neither trustee may switch between modes after pinning.

1. Create the two trustee keys as above. Choose a separate collector and two witnesses. Agree the election and the result of `votingPlan(election, witnessKeys, appealsUntil)` independently of any incoming tally. Save only these two fields as `{ "election": …, "plan": … }` in the private pin file.
2. Run `pin-observed TRUSTEE_DIR PIN_FILE` with the confidential CLI on each trustee. Each checks its appointment and both witness keys. The holder sends the original ciphertext to the collector and checks the signed receipt with `receiptMatches`. Have the witnesses collect receipts independently, including challenges.
3. After the appeal deadline, assemble `{ "receipts": […], "seals": […] }` in the private agreement file. Run `agree TRUSTEE_DIR AGREEMENT_FILE` on each trustee. Both distinct witness signatures must cover the exact same set. Run `release TRUSTEE_DIR BALLOTS_FILE` only against that agreement. The trustee rechecks the seals, voter eligibility, binary choice proofs and exact ciphertext IDs before releasing a share.
4. A reader uses `verify-observed PIN_FILE AGREEMENT_FILE BALLOTS_FILE SHARE_A SHARE_B` with its own pin. It refuses missing or inconsistent witness evidence even if both decryption shares are valid. The ordinary `verify` command checks the original, narrower contract.

The [process rehearsal](../../test/experiments/witness-store.test.ts) tests all five stores, including a holder who supplies a missing receipt before close of appeals. An operator who can copy both trustee secrets can ignore this software. Keep the operators and their backups separate.

## Recount with Ruby and OpenSSL

The [second reader](../../examples/research/confidential/reader.rb) reconstructs the election ID, LSAG chain, choice proofs, inclusion, witness commitments, two share proofs and result from the synthetic [shared vector](../../examples/research/confidential/example.json). Run from the repository root with Ruby and its OpenSSL extension.

```sh
ruby examples/research/confidential/replay.rb
npm run build
node --import tsx examples/research/confidential/vector.ts | ruby examples/research/confidential/replay.rb /dev/stdin
```

Expect two ayes, one no and 21 refusals on both the saved and fresh transcripts. These include extra record fields, mixed-case keys and images, and a read before appeals end. The fresh question contains accents, quotation marks, a line break and a supplementary character. The reader checks the deadline against the local clock. The Ruby reader treats the fixture as its source of agreed terms. It is a second implementation by the same project for controlled test vectors. The private witness set uses the same hash convention as the transcript above. Hash `private-receipts` with the string `encrypted`, E, collector, ordered witness array, opening, closing, appeal deadline and sorted member array. Hash `witnessed-close` with that digest and the sorted array of receipt digests. Each witness signs the resulting 32 bytes.

## Limits and stop conditions

- One host can see every synthetic choice and both keys. Real separation, trustworthy clocks, authenticated briefs and confidential intake require independent operators. The exercise makes no network requests. Only the command-line rehearsal persists records. Keep records private and discard the worker after the exercise. JavaScript provides no reliable memory erasure or constant-time guarantee here.
- A key represents one place on a visible roster. It establishes no unique person. Receipts, acceptance times, transport metadata and within-round key images can link activity. A unanimous or small tally can expose choices. The three-vote floor provides no general protection against inference, collusion, coercion or a voter revealing their randomness. A valid binary proof cannot establish that a device encrypted the intended choice.
- A collector can refuse a submission, backdate a receipt or show different sets to different people. An unobserved omission can pass if everyone is given the same incomplete evidence. The CLI persists a trustee’s approved receipt set and share. The observed mode adds two witness stores and a challenge window. It supplies no trusted clock, appeal adjudicator or recovery from lost trustee state. Stop on disagreement or loss of a trustee. Avoid opening competing subsets, since comparing results can expose a vote.
- Before any sensitive use, require independent cryptographic and privacy review, review of the two readers and their shared vectors, separate devices and operators, agreement on a single closing set, recovery and adversarial tests at the actual storage and transport boundaries. Keep this experiment separate from the [public advisory voting profile](../../src/profiles/voting.ts).
