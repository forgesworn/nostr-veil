# Circle governance for production deployments

nostr-veil proves that distinct members of a published ring contributed to an
aggregate. It does not prove that the ring is legitimate, independent, or safe
to act on. Production deployments need an explicit circle policy.

## Admission

[Try the enrolment exercise](https://veil.forgesworn.dev/?join) with a
fictional staff list, ticket or pair of sponsors. Anyone can make a ring.
What gives it standing is the process the reader trusts for choosing its
members.

1. **Establish the first roster.** Founders agree on the purpose, who can
   enrol members and how readers can recognise the organisers' keys. For
   example, a newsroom can start from its existing staff directory. A new
   co-operative can confirm the first roster at its founding meeting.
2. **Invite or apply privately.** Tell the applicant which public keys will
   be visible, who will see the application and how an appeal works. Use a
   separate key for this circle. Check control with a fresh, expiring
   challenge bound to the request, key and intended circle. Consume it once.
3. **Check eligibility separately.** An editor checks a staff record, an
   organiser redeems a ticket once, or distinct current members sign the
   same request. Specify what counts as a place. Two tickets can belong to
   one person. A signature by itself establishes control of a key.
4. **Agree on the update.** Record one place per eligible unit and publish
   the new roster through the agreed channel. A public diff can reveal who
   joined or left. Consider batching changes and keep identifying records
   out of the manifest. Give members a way to confirm their inclusion.
5. **Change rounds.** Readers independently accept the new circle ID and
   retire the previous one for future rounds. Replacing a lost key halfway
   through a vote can let one person take two turns.

The exercise runs all roles on one device with practice keys. It uses
[`nostr-veil/membership`](./ring-membership.md) to sign private invitations,
check approvals, renew a term, revoke a key and decide an appeal. The host
application supplies a directory, private delivery, real evidence checks and
durable storage. Proving existing membership
to join a session is a [later step](./use-case-pages/relay-community-admission.md).

- Publish who can join the circle and who approves membership.
- Require conflict-of-interest disclosure for high-impact decisions.
- Keep sensitive evidence outside the public assertion event.
- Use separate circles when one circle would concentrate too much authority.

## Rotation and revocation

- Give every circle a review cadence.
- Remove lost, compromised, inactive, or conflicted keys.
- Treat a membership change as a new circle ID.
- Keep clients on an allow-list of accepted circle IDs rather than trusting any
  ring that appears on a relay.
- Prefer machine-readable circle manifests so verifiers can reject expired,
  revoked, superseded, or wrong-profile circles without hand-written glue.

## Independence

- Define whether members must be independent people, teams, organisations, or
  systems.
- For federations, define which circles may participate and whether overlap is
  acceptable, which circles must each take part (`requiredCircleIds` in the
  deployment policy, with `acceptedPublishers`, or `minCircles` set to the
  number of circles accepted where all of them must), and how many signers each
  circle needs on its own (`minSignersPerCircle` in the profile).
- Use scoped federation only when cross-circle deduplication is worth the
  privacy trade-off.

## Freshness and incident response

- Set a freshness window per use case. Abuse moderation may need short windows;
  package review may tolerate longer windows for immutable releases.
- Publish correction assertions when a subject is cleared, remediated, or
  re-reviewed.
- Decide who publishes the circle's assertions, and have verifiers name that
  key in the deployment policy (`acceptedPublishers`). The ring signatures are
  public and carry no time. Without the list, anyone can republish an old proof
  under a new timestamp, so a correction can be followed by the score it
  replaced.
- Have a recovery path for compromised contributors, bad evidence, or mistaken
  scores.

## Appeals and evidence

- Do not put private evidence into the nostr-veil event.
- Keep an evidence workflow, reviewer criteria, retention policy, and appeal
  process outside the proof layer.
- Make the client action proportional to the score and the circle authority.

## Verifier checklist

Use `createDeploymentPolicy()` and `verifyProductionDeployment()` with:

- accepted circle IDs or circle manifests;
- expected subject;
- expected subject hint where it is not the subject itself;
- proof v2 requirement;
- minimum distinct signer count, set to a turnout that matters for the circle
  size;
- freshness window;
- the aggregate function the profile pins, or the policy's own `aggregate`;
- metric bounds and required metrics;
- per-contribution bounds for any aggregate but `median`;
- Nostr event signature verification for relay-fetched events;
- the accepted publisher keys, where the circle has a designated publisher;
- federation scope policy, when applicable.

Use the returned `issues[].code` values for operational handling, for example
`circle.revoked`, `circle.superseded`, `circle.unaccepted`,
`event.signature_invalid`, and `event.publisher_unaccepted`.

Use `createCircleManifest()` for production circles. A manifest binds the
circle ID to the member list and records the allowed profile IDs, issue/expiry
times, superseded circles, revoked circles, policy URI, contact, and evidence
process. Treat manifests as signed or otherwise trusted deployment policy, not
as self-authenticating evidence from an arbitrary relay.

For portable deployments, put manifests inside a signed deployment bundle and
pin the publisher pubkey in the verifier. This lets operators rotate or revoke
circles without asking applications to trust unsigned policy material from a
relay or website.
