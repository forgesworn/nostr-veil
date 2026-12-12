# Private eligibility with a shared issuer

Can a reading room check a membership credential without seeing the member's identifier or a list of members? The [local experiment](../../examples/research/hidden.ts) does this for two synthetic members. The room trusts one issuer to decide who qualifies. Anyone with a copy of a valid credential can present it.

**The issuer can mint another credential at will.** The verifier has no independently agreed roster commitment to check. A successful presentation establishes knowledge of an issuer signature over the expected membership terms and a hidden identifier. It cannot establish that someone appears on a particular roster or is still eligible after a withdrawal.

## Run locally

From the repository root with the development dependencies installed, run the [tests](../../test/experiments/hidden.test.ts) or print the measurements.

```sh
npm test -- test/experiments/hidden.test.ts
node --import tsx --input-type=module -e "import { runHidden } from './examples/research/hidden.ts'; console.log(await runHidden())"
```

Expect **304 bytes per proof**, two disclosed messages, one hidden message and every check set to `true`. This counts only the raw proof bytes. The issuer key, public terms, challenge and any transport framing are separate. The proof size follows the number of hidden messages. This run measures no LSAG speedup or roster capacity.

## What each party learns

| Party | Data and decision |
| --- | --- |
| Issuer | Uses one key to sign the same group and expiry for two members. Each credential has a different random 32-byte member identifier. The issuer sees the identifier at issuance. |
| Holder | Receives the full credential. Derives a new proof for the room's audience, random 32-byte nonce, issue time and challenge expiry. |
| Verifier | Pins the issuer public key and supplies the expected group and expiry as disclosed messages 0 and 1. It receives the proof bytes. The member identifier at position 2 and the original signature stay with the holder and issuer. |
| Demo reader | Sees byte and message counts and check outcomes. The example runs all roles locally, uses a synthetic clock and makes no network requests. |

The example calls [Digital Bazaar's BBS library](https://github.com/digitalbazaar/bbs-signatures) version 3.1.0 with BLS12-381 and SHA-256. A fixed signature header identifies this research credential. A separate presentation header binds the verifier's challenge to the proof. The [BBS draft's privacy discussion](https://datatracker.ietf.org/doc/html/draft-irtf-cfrg-bbs-signatures-15#section-5) explains why the issuer key, visible fields and message positions matter. A unique expiry or a different issuer key per member can identify someone. Small groups, network metadata and timing can also reveal them.

## Read the results

- Both members pass on separate requests. The first member also passes again with a fresh challenge. **One successful use per challenge still allows repeated use of the credential.** There is no per-period key image, distinct-person count or voting limit.
- The verifier rejects an altered proof, a different issuer, a different audience and an old proof offered against a new nonce. A failed attempt leaves the challenge available. One of two concurrent valid presentations can consume it within the same worker.
- The credential expires after 30 synthetic seconds while the challenge lasts 60. The expiry check runs at the exact credential deadline. Separate tests cover challenge expiry, invalid clocks, changed public terms and malformed bytes.
- Two proofs derived for the same challenge differ. This observation alone cannot establish unlinkability across presentations.

## Boundary with Veil

Keep this private exchange off relays and out of public archives. It creates no NIP-85 assertion and supplies no trust score, LSAG contribution, signer threshold or evidence for a published metric. The [existing admission gate](../use-case-pages/relay-community-admission.md) uses an approved roster and period-scoped LSAG checks. This experiment changes none of those checks.

Before considering real admission, test independent implementations against shared vectors, review issuer enrolment and key rotation, and demonstrate withdrawal and recovery without exposing a stable member identifier. Bind each private request to an authenticated session and test atomic challenge consumption across workers and restarts. Review metadata exposure and credential copying with independent specialists. If the requirement is membership against a committed roster, evaluate that separately with an agreed roster root, updates and proof of inclusion. This credential cannot meet that requirement on its own.
