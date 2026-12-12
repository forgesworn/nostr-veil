# How people join a ring

A newsroom already has a staff list. Its editor checks a reporter against
that list, invites the reporter's chosen public key and asks two current
members to vouch for the application. The reporter signs the invitation.
Once the registrar accepts all four people's signatures, the group gives
readers an updated list of keys. The editor knows who applied. Later, the
ring proof hides which members contributed each score.

The first five reporters in this example were chosen at a founding meeting.
Other groups can start from a ticket issuer, an existing co-operative or a
directory that members already trust. The founders agree who can enrol
members, who hears appeals and how readers obtain the authentic roster.

## Try it locally

Run the [example](../examples/ring-membership.ts) from the repository root.

```sh
npm run build
node --import tsx examples/ring-membership.ts
```

To play each role in a browser, run `npm run demo` and open `?join` on
the URL Vite prints. Try an invalid ticket or ask the same sponsor twice.
After accepting an applicant, compare the proof against each roster, renew
the term, remove the key and decide an appeal. The exercise uses disposable
keys and a simulated clock. The offline download works without a server.

## Agree what counts as a place

| Group | Evidence the organiser checks privately | Who signs |
| --- | --- | --- |
| Newsroom | One current staff record per reporter | Editor and applicant |
| Conference | One valid ticket, redeemed once for this ring | Organiser and ticket holder |
| Community | A private membership record and personal endorsements | Registrar, applicant and two current members |

Store one stable random 32-byte `seatId` per entitlement, encoded as 64
lowercase hex characters. Look it up on the organiser's side for every
request. Never let applicants pick it. Never put a name, ticket number or
email address in it. Keep the mapping separate from the registry. The
request carries a hash of the seat ID and a fresh nonce. Two tickets could
belong to the same person. The group decides whether that qualifies for two
places and has to enforce its rule when issuing seats.

## From invitation to roster

Import the functions from `nostr-veil/membership` or the package root.

1. **Establish the registry once.** Give `createMembershipRegistry` at least
   two checked founding keys and seats, a public name, purpose and profile
   IDs, and separate registrar and reviewer keys. Verify control of the
   founding keys through the group's existing process. Both authority keys
   must be outside the ring. Set `sponsorsRequired` from zero to one less
   than the founding size so a founder can renew without sponsoring
   themselves. Set `requestSeconds` shorter than `termSeconds`. Keep a
   durable private copy of the returned registry.
2. **Apply privately.** Give the applicant a way to reach the registrar
   through an authenticated channel. Explain who sees the evidence and
   which keys will be public. The applicant supplies a fresh public key
   and keeps its secret on their device. The registrar looks up the seat,
   calls `createMembershipRequest(registry, 'join', seat)` and signs the
   returned request with intent `invite`. Send only the request and that
   signature privately.
3. **Check the invitation.** The applicant calls
   `verifyMembershipInvitation(request, invite, context)`. Pin the
   registrar, registry ID and current roster hash independently. For an
   active roster the hash is its circle ID. Supply the expected action
   and the applicant's own public key. Check the term and sponsor count
   before signing with intent `accept`. Each signature covers the request,
   including its nonce, revision and time window, and the signer's intent.
4. **Check eligibility.** Verify the applicant's signature with
   `verifyMembershipSignature(request, consent, 'accept', seat.pubkey)`.
   The registrar checks the real evidence and signs `eligible` or
   `refuse`. Where required, each sponsor checks the invitation and
   applicant and signs the same request with intent `sponsor`.
5. **Record one decision.** Call
   `applyMembershipDecision(registry, seat.seatId, request, signatures)`.
   It throws on invalid input and returns a new private registry on
   success. Commit that revision before confirming admission.
6. **Distribute the current roster.** Use `membershipManifest(committed)`.
   Members can check that their key appears. Readers need an authenticated
   source for the manifest, such as a signed deployment bundle from a
   publisher they already trust. Use the accepted circle ID for new
   proofs and retire the previous roster at each reader.

The built-in `signMembershipRequest(request, intent, privateKey)` helper
takes a lowercase hex secret on the signer's device. An external BIP-340
signer can sign the bytes from `membershipSigningDigest(request, intent)`
and return `{ intent, pubkey, sig }` with the x-only public key and
signature in lowercase hex. Have the signer display the request and intent.
These messages are private and carry no Nostr event kind. A detached
signature check alone says nothing about whether the request is still
current.

## Lifecycle

| Action | Required signatures on one request | Result |
| --- | --- | --- |
| `join` | Registrar `invite` and `eligible`, applicant `accept`, exactly the required number of `sponsor` signatures | The key receives a term |
| `join` refused | Registrar `invite` and `refuse`, applicant `accept` | The key and its seat are blocked |
| `renew` | Same checks as joining, with fresh signatures | The term ends one term length after the new request was issued |
| `revoke` | Registrar `revoke` | The key leaves the active roster immediately |
| `appeal` | Affected key `appeal`, reviewer `uphold` or `overturn` | Upholding closes the case. Overturning permits a new application |

Sponsors must be distinct current members other than the applicant. A
renewal must extend the term. An expired member can apply afresh with
the same seat and key. Revocation or refusal blocks ordinary re-entry
even if the applicant changes one of those identifiers. An appeal
requires the affected key. Groups need a separate process for lost keys,
a compromised authority or a ring with too few sponsors to recover.
Agree how to establish a replacement registry and retire the old one.

All times are whole Unix seconds. Supply a trusted, monotonically advancing
clock. The default is the local clock. Deadlines include the stated second.
The public manifest expires with the earliest current term. Recompute it
after each roster change and expiry. If fewer than two keys remain, or
there is no positive validity interval, the function returns `undefined`.
Pause publication and tell readers to retire the previous roster.

## What the host application must do

- **Serialise decisions.** Treat the registry as trusted private state.
  Never load it from the applicant. Commit the returned registry with a
  conditional write against the previous registry ID and revision. Include
  seat allocation and ticket redemption in the same transaction. If another
  writer won, discard the attempted result and request new signatures.
  Every decision advances the revision, including a private refusal.
  Requests also become stale when the active roster changes through expiry.
  Reusing an old snapshot defeats one-time use.
- **Keep records private.** A seat ID, application, signatures, dispute or
  contact detail can link a person to a key. Restrict access, agree retention
  periods and avoid publishing the registry, logging requests or relaying
  these messages publicly. Only the manifest is designed for readers.
  Public roster differences can reveal who joined or left.
- **Define the round.** Identical key lists always give the same circle ID.
  A renewal can keep that ID. Removing a recent arrival can restore an
  earlier ID. A reader that still trusts an old roster can still accept its
  proofs. Distribute the latest authenticated policy, use fresh round
  subjects and enforce publisher and time checks. Keep a fixed roster for
  an ongoing vote.

Enrolling contributors and proving entitlement to enter a session are
different operations. See [circle governance](./circle-governance.md) for
operator duties and [community admission](./use-case-pages/relay-community-admission.md)
for the later session check.
