# Anonymous credential or attestation co-signing

An issuer signs a holder-bound NIP-VA credential. An accepted circle endorses
its exact event id with a proof v2 assertion. The verifier checks the current
credential and a private holder-signed request before accepting the assertion.

## Fit

- Credential format: direct-claim [NIP-VA](https://github.com/forgesworn/nostr-attestations/blob/main/NIP-VA.md) kind 31000 with `type` set to `credential`, a unique `credential:<identifier>` in `d`, the holder key in `p`, a configured class in `schema`, and a required `expiration`.
- Endorsement: kind 30383 with the credential's immutable event id in `d` and `e`. This recipe requires three distinct signers and `rank: 100` from every signer under `median`.
- Presentation: a short-lived kind 27235 [NIP-98 HTTP Auth](https://nips.nostr.com/98) event signed by the holder for the verifier's HTTPS endpoint.

## Subject design

Approve the issuer, schema, attestor circles and assertion publishers together
for each credential class. Use a new credential event id when any issued
credential changes, even when the issuer reuses its address. A replacement
requires a fresh endorsement.

The verifier issues a 32-byte random nonce for that event id and its exact
HTTPS POST URL, including any query parameters. Store the challenge before
giving it to the holder. A challenge is valid for up to 120 seconds.

## What to publish

- Publish or share the NIP-85 endorsement according to the class's privacy policy. Its event reference can link to the credential wherever that credential is available.
- Share the credential, challenge and holder's signed request privately with the verifier. Send the kind 27235 event in the NIP-98 `Authorization` header.
- Keep the current credential or its signed revocation available at the issuer's authoritative source. A revocation uses the same kind, issuer key and `d` tag with `status: revoked`.

## Worked example

<!-- use-case-example: anonymous-credential-attestation-cosigning -->

## Deployment recipe

Use `buildCredentialPresentationRequest()` to obtain the exact POST body and
unsigned authorisation event. Have the holder sign the event with the key in
the credential's `p` tag. The body binds the nonce to the credential id. The
signed `payload` hashes those exact bytes, and the `u` and `method` tags bind
them to the verifier's endpoint.

Resolve the challenge from the verifier's own store and the current credential
from an issuer-authoritative source configured for that class. The status lookup
targets kind 31000, the approved issuer key and the credential's exact `d` tag.
With an issuer-operated relay, query those three fields and require the complete
answer from that source. A random public relay or a copy supplied by the holder
can omit a replacement or revocation. Record the verifier's observation time
only after its trusted source answers.

Pass the decoded authorisation event, the signed credential and its endorsement,
and the raw POST body to `verifyCredentialPresentation()` as plain JSON data.
The application can resolve the two signed records by credential id through
its private credential exchange. The verifier's options supply
the verifier-owned challenge, current record and class policy. The helper calls
`consumeChallenge` only after all verification checks pass. Implement that
operation as one transaction that matches the issued record, checks the supplied
exclusive deadline against the server clock, and consumes the nonce once.
Act on `{ valid: true }` only after that transaction commits.

The example uses an in-memory challenge store. Use shared persistent storage for
a verifier with multiple processes or restarts. A valid result is for one POST.
Keep later access decisions subject to your current credential and revocation
policy.

## What to verify

- Verify the original issuer signature, the exact credential class and the `p`, `d`, `schema` and `expiration` tags. Enforce `valid_from` and `valid_to` if present.
- Verify the holder signature, the POST method and URL, the SHA-256 payload and the issued challenge. The authorisation event must be less than 60 seconds old.
- Require the current issuer record from a trusted observation made after challenge issuance and less than 30 seconds ago. Its id must match the endorsed credential.
- Verify the endorsement's exact event id, accepted circle and publisher, three distinct signers, `rank: 100` from each signer and assertion freshness.

## What not to claim

The proof hides contributing keys within the ring. The verifier sees the holder
key and the credential fields sent with the request. Sharing an assertion can
link readers to an available credential. The issuer controls the claim and its
status, and the operator controls which credential classes and attestors it trusts.

The public relay check round-trips the synthetic endorsement. The example also
runs the credential and holder verification locally with a verifier-owned
status observation and challenge store.

## Failure handling

Deny on a missing, stale, revoked or replaced record. Reject the request if the
issuer, schema, holder, subject, audience, signature, expiry or proof policy fails.
Keep the nonce available for a valid retry after a verification failure. A nonce
already consumed, an expired deadline at consumption or an unavailable challenge
store denies the request.
