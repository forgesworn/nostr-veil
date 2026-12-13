# Blind enrolment for an event rating

Can a ticket desk authorise a fresh ring member without learning which public key they will use? A ticket desk signs a blinded request. A registrar checks the unblinded credential and control of the key without receiving the ticket. Three enrolled keys can form a Veil circle and rate a signed note.

**Synthetic trials only.** The [browser exercise](../../examples/research/blind.ts) runs every role in one worker with a simulated clock. The [command-line desks](../../examples/research/blind/cli.ts) run as separate processes with separate private storage and can be installed by different operators. Neither trial contacts a service. The tests run on one host. They do not demonstrate anonymity between independently operated sites.

## Reproduce the trials

Use Node 24 with development dependencies installed. The desks use the built-in `node:sqlite` module. They ship as source examples outside the npm package. From the repository root run the following commands.

```sh
npm ci
npm test -- test/experiments/blind.test.ts test/experiments/blind-desks.test.ts
node --import tsx --input-type=module -e "import { runBlind } from './examples/research/blind.ts'; console.log(await runBlind())"
```

Expect **three enrolled keys, three distinct signers and a median rank of 72** in each trial. The [worker tests](../../test/experiments/blind.test.ts) check that only three blind signatures are made, including retries. Its report omits tickets, credentials, keys and individual proofs. The [desk tests](../../test/experiments/blind-desks.test.ts) start new processes for each command, interrupt an uncommitted transaction, race two writers, replay requests, check the cut-offs and test cancellations. They inspect the retained database bytes for misplaced identifiers and verify a real signed Nostr assertion. They use a fixture clock. The operator commands read the host clock.

## Who sees what

| Role | Private input and retained state |
| --- | --- |
| Applicant | Generates a fresh Schnorr key and blinds a message binding the scope, common expiry and public key. The pending database links the ticket and key. On successful unblinding it replaces that state with the credential and private key. Keep this device private. |
| Ticket desk and issuer | Takes a synthetic list of random 32-byte tickets. Receives only `ticket` and `blinded` for issuance. Stores a SHA-256 digest of each ticket, the accepted blinded bytes and the signed reply, alongside the separate RSA signing key. A ticket digest still identifies a known ticket. |
| Registrar | Issues one common challenge. Receives `scope`, `expiresAt`, `pubkey`, `nonce`, `signature` and `possession` for redemption or withdrawal. Keeps public keys with a withdrawal flag. At close replaces its signing secret with the signed, sorted roster. |
| Rating publisher and readers | See the roster and individual contributions. The NIP-85 result contains none of the ticket, blinding data, enrolment credential, registrar challenge or registrar signature. |

The [shared protocol](../../examples/research/blind/protocol.ts) uses [Cloudflare's blind RSA library](https://github.com/cloudflare/blindrsa-ts) 0.4.6 with the [RFC 9474 randomised SHA-384 PSS variant](https://www.rfc-editor.org/rfc/rfc9474.html#section-5). The registrar reconstructs the prepared message from the random 32-byte prefix (`nonce`) and the enrolment fields. Schnorr signatures bind the challenge and credential under distinct `redeem` and `withdraw` domains.

**Use one trusted issuer key for the entire cohort and a fresh key for each scope and expiry window.** The issuer cannot inspect what was blinded. Reusing a signing key across windows would let an applicant request a credential for another window. Per-applicant keys would let the registrar distinguish applicants. Issuer initialisation creates one extractable 2,048-bit RSA key pair, only for blind issuance. See [RFC 9474 on key use](https://www.rfc-editor.org/rfc/rfc9474.html#section-6.2).

## Operator runbook

Install the same reviewed source and dependencies on separate systems for the issuer, registrar and each applicant. Keep their accounts, private directories, backups and support channels separate. Use a local filesystem with SQLite locking. **Both redemption desks must run against the same registrar database on one host.** Never run a second writable copy or put the database on a network share. Each command takes one JSON object on standard input, capped at 16 KiB, and returns one JSON reply on standard output. A refusal exits non-zero with a generic error. There is no listener, built-in transport, telemetry or application request log.

The snippets use a POSIX shell and `jq`. On **each** system set up a private working directory and helper. Names below denote local files. Transfer only the named messages between systems over independently selected private, authenticated channels. Keep secrets out of command arguments, shell history, shared storage and terminal recordings. Disable request logging and shell tracing.

```sh
umask 077
work=$(mktemp -d "$HOME/veil-synthetic.XXXXXXXX")
blind_desk() {
  node --import tsx examples/research/blind/cli.ts "$@"
}
```

### 1. Pin a common policy

The issuer chooses a disposable scope, an issuance cut-off (`redeemAt`) and an enrolment deadline (`expiresAt`) in Unix seconds. The example gives ten minutes to each phase. Use synchronised clocks. The ticket list accepts 1 to 128 unique values in lower-case hex. Generate three and deliver one private `ticket.json` to each applicant. Change the index for each ticket.

```sh
node --input-type=module > "$work/setup.json" <<'JS'
import { randomBytes } from 'node:crypto'
const now = Math.floor(Date.now() / 1000)
const tickets = Array.from({ length: 3 }, () => randomBytes(32).toString('hex'))
console.log(JSON.stringify({ scope: 'synthetic-readers', redeemAt: now + 600, expiresAt: now + 1200, tickets }))
JS
blind_desk issuer init "$work/issuer" < "$work/setup.json" > "$work/issuer-policy.json"
jq '{ticket: .tickets[0]}' "$work/setup.json" > "$work/ticket.json"
```

Send only `issuer-policy.json` to the registrar. It contains the scope, both cut-offs and the public issuer key in hex-encoded SPKI form. The registrar adds one challenge and a separate Schnorr verification key.

```sh
blind_desk registrar init "$work/registrar" < "$work/issuer-policy.json" > "$work/policy.json"
```

Authenticate the exact same `policy.json` to every applicant and reader. Compare it independently across the group, including both keys and the challenge. A personalised policy or split view can defeat anonymity. Never send ticket records to the registrar. An `init` command requires a new directory. Recover a lost policy with `issuer policy` or `registrar policy` against the existing directory.

### 2. Obtain the credential before the cut-off

Each applicant combines their own ticket and the common policy **locally**, then sends only `request.json` to the issuer.

```sh
jq --slurpfile p "$work/policy.json" '{ticket, policy: $p[0]}' "$work/ticket.json" |
  blind_desk applicant init "$work/applicant" > "$work/request.json"
```

The issuer returns only `reply.json` to that applicant.

```sh
blind_desk issuer issue "$work/issuer" < "$work/request.json" > "$work/reply.json"
```

The applicant unblinds and verifies the reply. Expect `ready`. Retire the ticket, request and reply files once the applicant has confirmed success.

```sh
blind_desk applicant finish "$work/applicant" < "$work/reply.json"
```

### 3. Redeem in a later batch

From `redeemAt` inclusive until `expiresAt` exclusive, each applicant prepares a claim. Deliver only `claim.json` to the registrar. Batch and shuffle deliveries. Avoid the account, identifiers, route and ordering used for ticket collection.

```sh
blind_desk applicant present "$work/applicant" > "$work/claim.json"
```

Either desk at the registrar can process the claim. A copied complete claim can arrive first but can register only the same key.

```sh
blind_desk registrar redeem "$work/registrar" < "$work/claim.json"
```

### 4. Close and rate

At or after `expiresAt` the registrar closes the roster. Subsequent exports return the same signed answer. A clock rollback after this command cannot reopen the stored roster.

```sh
blind_desk registrar roster "$work/registrar" > "$work/roster.json"
```

Distribute the same signed roster to the applicants, publisher and independent readers. Compare copies and check for omissions before using it. Each applicant verifies the agreed signed kind 1 note separately and records its ID as the sole `id` in `note.json` or uses the complete verified event. Choose an integer rank from 0 to 100 locally.

```sh
jq --slurpfile note "$work/note.json" '{roster: ., eventId: $note[0].id, rank: 72}' "$work/roster.json" |
  blind_desk applicant rate "$work/applicant" > "$work/rating.json"
```

The command requires a valid registrar signature over the pinned policy and sorted roster, at least three keys and the applicant's own key. The enrolment deadline closes changes to membership. It does **not** expire a published rating or set the publication deadline. Fix the note, publisher, rating window and accepted roster separately. Deliver only the contribution in `rating.json` to the publisher, without an identifying return address.

The [end-to-end test](../../test/experiments/blind-desks.test.ts) shows how to call [`verifyRoster(policy, roster)`](../../examples/research/blind/desks.ts), build a circle with `createTrustCircle(roster.members)`, aggregate the contributions and verify the signed result. Verify the registration deadline independently. A valid roster signature establishes what the registrar signed. A dishonest registrar could omit or add keys or sign two views.

## Recovery, withdrawal and appeal

- **Lost issuance response.** Before `redeemAt`, run `applicant request` against the original directory and resubmit those exact bytes to `issuer issue`. The issuer returns its committed answer. A different blinding fails. If `finish` was interrupted, check `applicant status`. A pending applicant with the reply can finish until expiry. Never reset a ticket after an uncertain outcome.
- **Lost redemption response.** Resend the claim during redemption. One copy gets `enrolled`, later copies get `already enrolled`. Both confirm the same key. A storage error, timeout or lost connection gives no such assurance. The desks use `BEGIN IMMEDIATE`, a ten-second lock wait and full SQLite synchronisation, committing before replying. The worker exercise instead rejects every duplicate and loses all state at exit.
- **Withdrawal.** During redemption, run `applicant withdraw` and send its output privately to `registrar withdraw`. The registrar checks both signatures and records a permanent cancellation for this window, even if the redemption is still in transit. Repeat to confirm `withdrawn`. An ordinary claim cannot withdraw. The spent entry stays until closure. After closure, stop relying on a disputed roster and arrange a fresh cohort. Already shared proofs cannot be recalled.
- **Renewal or replacement.** After retiring the old decision, start a new, non-overlapping cohort for everyone with fresh tickets, issuer key, scope, challenge, registrar key and member keys. A lost secret or blinding state has no mid-window replacement. Stop the decision if that exclusion matters. Issuing again against a claimed loss could grant two places. Do not import a seat or identity into the [membership registry](../ring-membership.md) to recover a key.
- **Appeal.** Agree a private appeal period before acting on the closed roster. Bring ticket and exact blinded request problems only to the issuer. Bring credential, challenge or roster problems only to the registrar using the fresh key. Never join two support records, ask for private keys or require both halves as evidence. An independent reviewer can compare the common policy and signed roster copies. Suspend a disputed result if any omission, split view or unresolved withdrawal remains.

## What the trial cannot establish

Timing, IP addresses, reused sessions, file metadata, process logs and small groups can still join the visits. The separated windows and lack of application timestamps reduce some clues. Inspect the actual channels and operating-system logs with synthetic traffic before considering any pilot. The database is plaintext with private permissions. SQLite page clearing cannot erase backups, snapshots or transfer files. Protect storage, set deletion dates at setup, retire the issuer key and records after issuance appeals, and remove registrar and applicant state once the rating and appeal periods end. Retain only the agreed evidence. Never put research records on a public relay.

Interrupted transactions and restoring an obsolete database are different failures. A stale copy can forget issuance, withdrawal or closure. There is no external rollback witness. If a store is missing, forked, restored to an uncertain point or compromised, halt that cohort and reject its result. Do not rebuild it from applicant identities. A ticket can be shared, a person can hold several and the issuer controls minting.

The synthetic members rate a note at 44, 72 and 90. The publisher signs kind **30383** with `d` and `e` naming that note. Strict NIP-85 parsing recovers `rank` 72. Veil additionally checks the accepted circle, kind, v2 proof, median and required bounded integer ranks. The proof exposes the roster and each value. Three signatures in a three-key ring reveal everyone's participation. A reader cannot infer ticket eligibility from the proof.

Independent operators, transport measurements, review of key custody and side channels, a second implementation and independent protocol and privacy review remain outstanding. Keep real eligibility data out of this experiment.

## From a pass to a private room

The [two-door walkthrough](./roster.md#one-guest-two-doors) follows one disposable key from a blind application through a signed invitation, admission, renewal, recovery, withdrawal, appeal and reapplication. The steward register accepts keys from the pinned registrar's closed list and keeps the same commitment on renewal. The ticket desk, registrar, stewards and door have separate stores. The driver controls all processes, so this checks the messages and persistence boundaries under one operator. It cannot demonstrate that independent operators or their logs cannot link visits.
