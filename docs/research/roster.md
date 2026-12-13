# Fixed roster admission

A guest can prove they held a place on an agreed list without giving the door that list, a name or a public key. In the [issuer-only exercise](./hidden.md), the issuer can grant another credential whenever it wants. Here an extra guest can produce a genuine proof for an enlarged list, but the door refuses it.

**Synthetic research only.** Two stewards sign one roster commitment. A door pins their two distinct keys and the exact current record digest independently of the presenter. The [browser](../../examples/research/roster.ts) rechecks four saved test proofs against a simulated clock. The [local prover](../../examples/research/roster/prove.ts) creates new proofs. No part issues a Nostr event, contacts a relay or establishes that two keys belong to different people.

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
5. Require both approvals, the pinned digest, the validity window and all four public signals. Consume both nonce and nullifier atomically. The [sample reader](../../examples/research/roster/verify.ts) keeps these in a local set for one process. A restart loses it. Multiple doors need shared durable state and a retention policy before any live use.

## Cryptographic boundary

This exercise uses the [Semaphore v4 membership circuit](https://docs.semaphore.pse.dev/guides/proofs) at depth 12 with the [4.13.0 proving files](https://github.com/privacy-scaling-explorations/snark-artifacts/tree/main/packages/semaphore). It supplies its own domain-separated SHA-256 message and scope reduced to 248 bits. Its transcript differs from the standard Semaphore SDK message encoding. The proof has four public signals in order, the roster root, nullifier, challenge digest and scope. The local verifier checks canonical field values, curve and subgroup membership, and the Groth16 pairing equation against the fixed verification key. The [key licence](../../examples/research/roster/semaphore-12-LICENCE.txt) also accompanies the offline edition.

This depends on the circuit and its setup. Neither verifier establishes that the stewards acted honestly, that credentials cannot be copied or that transport hides timing and IP addresses. This is an admission exercise. It does not establish a hidden LSAG ring or an anonymous vote. Before handling real admission data, review the protocol, implementation, ceremony, custody, update distribution and replay storage independently.
