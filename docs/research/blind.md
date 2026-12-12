# Blind enrolment for an event rating

Can a ticket desk authorise a fresh ring member without learning which public key they will use? In this [local experiment](../../examples/research/blind.ts), the desk signs a blinded request. A registrar later checks the signature and the applicant's control of the key without receiving their ticket. Three such keys form a Veil circle and rate a signed note.

**All roles run in one process or browser worker.** The trial checks the messages passed between them. The process itself can see every association. It uses disposable keys, synthetic tickets and a simulated clock, with no relay, storage or network service.

## Reproduce it

Use Node 24 with development dependencies installed. The [tests](../../test/experiments/blind.test.ts) run against source. The second command uses the local package build, so run `npm run build` first if needed.

```sh
npm test -- test/experiments/blind.test.ts
node --import tsx --input-type=module -e "import { runBlind } from './examples/research/blind.ts'; console.log(await runBlind())"
```

Expect **three blind signatures, three enrolled keys, three distinct signers and a median rank of 72**. Every rejection check should be true. The report includes field names and results. It omits tickets, credentials, keys and individual proofs.

## Who sees what

| Role | Input and action |
| --- | --- |
| Applicant | Generates a fresh Schnorr key. Blinds a message binding the cohort, common expiry and public key. Keeps the private key and blinding inverse locally. Unblinds and verifies the desk's answer. |
| Ticket desk and issuer | Receives only `ticket` and `blinded`. Checks the synthetic ticket list and its own deadline. Reserves that ticket for exactly those bytes before awaiting a blind signature. |
| Registrar | Supplies a random challenge for this run. Receives `scope`, `expiresAt`, `pubkey`, `nonce`, the issuer's unblinded `signature` and a Schnorr `possession` signature over the challenge and credential. Checks the cohort, expiry and both signatures before inserting the key once. |
| Rating reader | Receives a signed NIP-85 event assertion in the experiment. The public ring includes all three keys. The issuer's ticket, blinding data, credential and redemption challenge stay outside the assertion. |

The trial uses [Cloudflare's blind RSA library](https://github.com/cloudflare/blindrsa-ts) 0.4.6 with the [RFC 9474 randomised SHA-384 PSS variant](https://www.rfc-editor.org/rfc/rfc9474.html#section-5). The registrar reconstructs the prepared message from the 32-byte random prefix (`nonce`) and the expected enrolment fields. The two signatures use separate, versioned UTF-8 JSON tuples.

**Use one trusted issuer key for the entire cohort and a separate key for each scope and expiry window.** The issuer cannot inspect what the applicant blinded. Reusing the signing key across windows would let an applicant request a credential for another window. A different key for each applicant would let the verifier distinguish applicants. This trial creates one fresh 2,048-bit RSA key pair for its single cohort and uses it only for blind issuance. See [RFC 9474 on key use](https://www.rfc-editor.org/rfc/rfc9474.html#section-6.2).

## Retry and rejection

- An identical concurrent retry and a later retry receive the original answer while the window remains open. A different blinded request for the same ticket fails. A retry requires the original blinded bytes and the applicant's matching local state. A fresh blinding changes those bytes.
- The trial rejects an unknown ticket, a scope change and both issuance and redemption at the exact ten-minute deadline. It also rejects a different key signing for the original credential and a replacement key with its own valid possession signature.
- Two copies of one valid redemption race. Only one can insert the signed public key, and a further replay fails. The roster entry doubles as the spent record. Deleting it would allow reuse while the credential remains valid. A copied complete redemption can arrive first and register the same key.
- A failed signing operation aborts the run. No state survives a restart. The in-memory reservation and roster insertion provide no durability or cross-process coordination.

## What NIP-85 readers learn

The newly enrolled members rate a signed kind 1 note at 44, 72 and 90. A separate publisher signs a kind **30383** assertion whose `d` and `e` name the note. Strict NIP-85 validation and `parseAssertion` recover the expected event ID and one metric, `rank` 72. The trial checks the publisher signature separately. Veil also checks the accepted circle, kind, v2 proof, median aggregation and a required integer rank between 0 and 100 from every signer.

The Veil proof exposes each contribution's value and the roster. With three signers in a three-key ring, everyone can infer that every member participated. A reader cannot establish ticket eligibility or blind issuance from that proof. A trusted roster still has to come from somewhere.

## Before any live use

1. **Establish eligibility and governance.** A ticket can be passed on, a person may hold several and an issuer can mint extra credentials. A registrar can omit or insert keys. Define independent oversight and a trusted roster handoff. This trial creates a circle directly. It bypasses the [membership registry](../../examples/ring-membership.ts), whose private seat and identity records could restore the link to a person.
2. **Separate the operators and review metadata.** Test independently operated services, authenticated key distribution, common issuance windows and delayed redemption in sufficiently large groups. Timing, network addresses, account sessions, logs, reused keys and small cohorts can identify participants. Reversing the order of redemption in this trial provides no protection against such correlation.
3. **Test recovery and review the cryptography.** Specify durable atomic ticket reservations, redemption, retention, withdrawal and lost-key recovery. Test failures, restarts, rollback and concurrent writers. Require independent review of key custody, side channels, challenge binding, interoperability and privacy before handling real eligibility data. This is an experiment with extractable RSA keys and a shared worker.
