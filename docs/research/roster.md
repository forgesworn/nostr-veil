# Fixed roster admission

A guest can prove they held a place on an agreed list without giving the door that list, a name or a public key. In the [issuer-only exercise](./hidden.md), the issuer can grant another credential whenever it wants. Here an extra guest can produce a genuine proof for an enlarged list, but the door refuses it.

**Synthetic research only.** Two stewards sign one roster commitment. A door pins their two distinct keys and the exact current record digest independently of the presenter. The [browser comparison](../../examples/research/roster.ts) rechecks four saved test proofs against a simulated clock. The [walkthrough](#one-guest-two-doors) adds a second, smaller group. The [local prover](../../examples/research/roster/prove.ts) creates new proofs. No part issues a Nostr event, contacts a relay or establishes that two keys belong to different people.

## Run both readers

Run the first command after installing the normal root dependencies. The optional prover installs separately and needs about 170 MB of circuit files. It uses only local files when generating proofs. The website and library do not ship that toolchain.

```sh
npm test -- test/experiments/roster.test.ts
npm --prefix examples/research/roster ci --ignore-scripts
npm --prefix examples/research/roster run rehearse
```

The [rehearsal](../../examples/research/roster/rehearse.ts) generates a group of 2,049 synthetic identities, removes one, agrees on the remaining 2,048, then tries adding a late guest. It verifies five proofs through snarkjs and an independent pairing check using Noble. A second request from the same current member also succeeds in isolation but cannot spend the same place twice. To deliberately refresh the public synthetic test vector, append `-- --save-fixture` to the last command. Never use private inputs to generate a public fixture.

| Path held by guest | Proof calculation | Decision for revision 2 |
| --- | --- | --- |
| Current member | Valid | Admit once |
| Same member, older path | Valid | Request an updated path |
| Former member, before withdrawal | Valid | Refuse |
| Late addition, larger group | Valid | Refuse |

A real door sees a mismatch, not its cause. The exercise knows who was removed because it constructed the group. The [fixture](../../examples/research/roster/fixture.json) contains no identities or paths. A matching round code links the same guest’s two attempts.

## Who controls a change?

1. Holders keep a fresh Semaphore secret. Each hands its commitment to the stewards over a private channel. The stewards control eligibility, enforce unique enrolment and privately resolve corrections and appeals.
2. For each update the stewards agree the group, revision, root, active size and validity interval. Both sign the same digest. Send the new digest to the door through an authenticated independent channel. Stop admission if the door cannot establish the latest digest. Two signatures do not stop rollback to an earlier signed decision.
3. Supply each remaining holder with a fresh Merkle path in private. The holder checks their own leaf and root before presenting. A withdrawn member has no current path. A holder missing their update must check with the stewards, who may see the request. The door sees no path.
4. The door makes a fresh 32-byte nonce and a challenge lasting at most a minute for the room. Bind it to an authenticated session. The proof binds the response to those exact terms and roster. The nullifier is scoped to group, room and opening time so a revision within that round does not reset an admission. A new round needs a new opening time.
5. Require both approvals, the pinned digest, the validity window and all four public signals. Consume both nonce and nullifier atomically. The [sample reader](../../examples/research/roster/verify.ts) keeps these in a local set for one process. A restart loses it. The [two-door exercise](#one-guest-two-doors) uses one shared SQLite store and explicit expiry instead.

## Cryptographic boundary

This exercise uses the [Semaphore v4 membership circuit](https://docs.semaphore.pse.dev/guides/proofs) at depth 12 with the [4.13.0 proving files](https://github.com/privacy-scaling-explorations/snark-artifacts/tree/main/packages/semaphore). It supplies its own domain-separated SHA-256 message and scope reduced to 248 bits. Its transcript differs from the standard Semaphore SDK message encoding. The proof has four public signals in order, the roster root, nullifier, challenge digest and scope. The local verifier checks canonical field values, curve and subgroup membership, and the Groth16 pairing equation against the fixed verification key. The [key licence](../../examples/research/roster/semaphore-12-LICENCE.txt) also accompanies the offline edition.

This depends on the circuit and its setup. Neither verifier establishes that the stewards acted honestly, that credentials cannot be copied or that transport hides timing and IP addresses. This is an admission exercise. It does not establish a hidden LSAG ring or an anonymous vote. Before handling real admission data, review the protocol, implementation, ceremony, custody, update distribution and replay storage independently.

## One guest, two doors

Run the [whole journey](../../examples/research/roster/walkthrough.ts) with the root and optional prover dependencies installed as above. The workshop is fictional. No accounts, servers or real eligibility data are needed.

```sh
npm --prefix examples/research/roster run typecheck
npm --prefix examples/research/roster run walk
npm test -- test/experiments/doors.test.ts test/experiments/journey.test.ts
```

The driver starts new processes with private SQLite files and a simulated clock. It plays the applicant, organisers, reviewer and both approving stewards. Expect two successful terminal checks and **one** committed entry in the first meeting. The other door sees a fresh, valid proof for the same spent place. An unlisted applicant fails, as does a second identity offered during renewal. The tests kill the admitting process on each side of the commit, check the original session after a lost reply and inspect the database for misplaced secrets.

The site runs a [new blind application and signed decisions](../../examples/research/club.ts) in memory. It separately [rechecks seven saved door presentations](../../examples/research/journey.ts) from one walkthrough. Those presentations deliberately show which attempts belong to the same round. They contain no holder secret, Merkle path or ticket. Only the command-line exercise connects the actual key that redeemed the pass to the actual proof generator. Use only synthetic inputs with the fixture writer.

### What each operator does

Send each command a single private JSON object on standard input, bounded to 16 KiB. It writes JSON after commit. Directories are local, owner-only and separate. Use Node 24 with `node --import tsx examples/research/roster/desk-cli.ts COMMAND DIRECTORY` for the [stewards](../../examples/research/roster/desk.ts) or substitute `door-cli.ts` for the [door](../../examples/research/roster/doors.ts). Use fresh directories for each rehearsal. The private desk and door schemas have changed. Never initialise a replacement store in the middle of an admission round. The files are plaintext. The walkthrough shows the exact messages, including which party signs each decision.

1. **Ticket desk and registrar.** Use the [blind enrolment](./blind.md) windows. Give the stewards the signed closed list of disposable keys and confirm the common policy independently. Three founders have already agreed to take part. The ticket desk need never receive the list.
2. **Stewards.** Use `init` with the agreed policy, closed list, founding commitments, registrar and reviewer keys and meeting expiry. Only the steward may run `request` for an eligible key. It replaces a pending decision for that key. Never expose this command to applicants. Verify the invitation before acceptance. The desk accepts three or four founders and up to 128 disposable keys. Use compact JSON to stay within the byte limit. Each founder or applicant signs a binding between the enrolment challenge, disposable key and Semaphore commitment. They also prove control of that commitment in a tree with one leaf. Its root must equal the commitment. The message and separate ownership scope come from `ownershipInputs`. This proof goes only to the stewards. Use `apply` with the decision signatures. The database consumes the pending request and changes the private register in one write. Recover a lost reply with `current`. For a path, send `path-challenge` with `{}`. It takes no key and issues a separate nonce on each call. Up to 256 challenges can be outstanding. Keep the nonce private. The holder checks the returned digest against the approved terms and signs `pathHash(digest, pubkey, nonce)`. Send `path` with the disposable `pubkey`, nonce and signature. The desk verifies the signature before looking up the key. The challenge lasts at most 60 seconds, works once and ends on a roster change. Deliver the result over a private authenticated channel. Keep all desk commands behind the operator and limit requests. The stewards can link this path request and disposable key.
3. **Approvers.** Independently check the active list and sign the same terms. Send the exact digest and both public keys to the door through a trusted route. Run `init` once for this room and round. Never take the policy from the guest. If a signature or the current digest is missing, keep the room closed.
4. **Door.** Generate a fresh random 32-byte session reference at the authenticated host. Send `request` with that reference as lowercase hex in `session`. Give only the challenge and digest to the holder. The optional [terminal](../../examples/research/roster/terminal.ts) prechecks the response. Send `admit` with the original session, nonce and proof to the common store. Only an explicit committed `admitted: true` opens a door. After a lost reply, `status` tells the original session whether the entry was recorded. It never grants entry again. Refer an unresolved physical entry to a steward.
5. **Changes.** Run `suspend` with `{ "until": 5 }` before applying a withdrawal due at revision 5. Obtain that minimum revision from the stewards over an authenticated channel. A later suspension cannot lower the minimum. All outstanding challenges become invalid. Only `update` with a higher, twice-approved revision at or above that minimum for the same room, group, stewards and interval can resume admission. Replaying the old update leaves the suspension in place. An overturned withdrawal clears the way for a new application. It grants no place by itself. Restore the same holder secret from a protected backup for recovery. Losing every copy or suspecting compromise means withdrawing the place and deferring replacement to a fresh blind cohort and a fresh desk after the old round closes. Advancing the same desk to another meeting preserves its key bindings.
6. **Close.** At expiry run `purge` at the door. At the desk either `purge` or `advance` to a non-overlapping meeting within all remaining terms. Initialise a fresh door directory for the new opening. A new opening changes the one-use code. Delete private scratch files, backups and any retained handoff copies on the agreed schedule. SQLite page clearing alone cannot guarantee erasure.

The door retains nonce, time limits, a session digest and a digest of the spent code until purge. Expired unused challenges are removed on the next request. At 8,192 live or spent entries it refuses new ones. A writer holds the lock through verification. This trades throughput for a single decision and needs upstream rate limits. Each terminal must use the **same local database through its host**. A second database, a restored snapshot, a dishonest clock or two operators disagreeing on the current digest can break the guarantee. Stop admission on uncertain state. No network transport, service operator or independent reviewer is supplied by these examples.

The optional `run walk -- --terminals /absolute/path/to/launcher` starts the trusted launcher twice, passing 0 or 1. Each invocation forwards the synthetic JSON on stdin to the bundled [terminal entry point](../../examples/research/roster/terminal-cli.ts) and returns its JSON on stdout. The 13 December 2026 check, before the extra ownership and path checks, used a Samsung SM-A326B and Pixel 10 Pro XL over USB. Both prechecked different challenges. The host generated the proofs, retained both session references and raced the two submissions against one SQLite file. This tested two physical readers with one operator. Proof generation on the phones and network deployment remain open.
