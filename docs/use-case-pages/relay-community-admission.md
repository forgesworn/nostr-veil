# Relay or community admission

An approved member can open a private community session without saying which
enrolment key they hold. The verifier checks one membership proof from the
configured roster and gives access to a separate session key. A community can
also use the public NIP-85 vouch to admit a specific Nostr account.

## Fit

Use the private gate when an approved roster already exists and each member
needs a session for a defined period. Use the public vouch when the operator
needs to make a decision about a particular account.

## Subject design

Use `createAnonymousAdmissionGate()` in both the operator and client code. Give
both sides the same trusted audience, enrolment roster, start and exclusive
end time. A roster has 2 to 64 distinct keys. Issue dedicated enrolment keys
and let the client generate a fresh session key for the period.

## Private membership gate

1. The client sends the session public key to the gate over a private transport.
2. The gate calls `createChallenge(sessionPubkey)` and stores the issued
   challenge before responding. The challenge binds the session key, audience
   and nonce and lasts up to two minutes.
3. The client calls `createRequest(challenge, sessionPrivateKey, memberPrivateKey)`
   locally. It sends the resulting request. The session signature proves
   control of the session key and the ring signature binds the membership
   proof to that challenge and approved roster.
4. The gate calls `admit(request, commit)`. The commit callback checks the
   issued challenge and the store's clock, then consumes the challenge and
   writes the grant in one transaction. Keep uniqueness on both
   `(periodId, keyImage)` and `(periodId, sessionPubkey)` and check revocation
   in that transaction.
5. The application verifies a fresh signature from the granted session key
   on each protected action. Check current revocation, expiry, permission
   stage and quotas when committing the action.

The key image is the member's repeat-use handle for that exact audience and
period. A second challenge or session key yields the same handle for that
member. Another audience or period produces a different handle. Keep revoked
grants in the store until period end so the same member cannot redeem another
grant in that period.

### Use a device-held session key

The application can keep the session key in its own signer. In step 3,
prepare the presentation inside the client, using its configured audience,
the signer's public key and the local clock. Sign the digest with the device
key. Give the signed presentation to the code that holds the enrolment key.

```ts
import { hexToBytes } from '@noble/hashes/utils.js'
import { prepareAdmissionPresentation } from 'nostr-veil/profiles'

const { payload, digest } = prepareAdmissionPresentation(challenge, {
  expectedApplicantPubkey: device.pubkey,
  expectedAudience: gate.audience,
})
// This app-owned method returns the BIP-340 signature as lowercase hex.
const signature = await device.signBip340Digest(hexToBytes(digest))
const request = gate.createRequestFromPresentation(challenge, { ...payload, signature }, memberPrivateKey)
```

For a native signer, the v1 digest is SHA-256 of the UTF-8 prefix
`nostr-veil-admission-presentation:v1` followed by a newline and compact JSON.
Serialise the fields in alphabetical order (`applicantPubkey`, `audience`,
`challengeId`, `createdAt`, `type`, `version`). Use
`nostr-veil-admission-presentation` for `type`, the integer `1` for `version`
and Unix seconds for `createdAt`.
Validate the challenge and derive the digest in the client before asking the
device to sign. Use the same device key for Wok room `AUTH` after admission.

### Complete the membership proof with the CLI

Save a trusted copy of the operator's `audience`, `members`, `startsAt` and
`endsAt` in `gate.json`. Use the complete enrolment roster and the operator's
Unix-second period. For KithMoot, the audience is `wok-room:<room ID>` and
`endsAt` is the finite room's signed end time. Tap **Copy signed request** and
save the copied JSON as `device-request.json`. Prepare the gate configuration
before asking to join because the device request expires within two minutes.

Pipe the member's dedicated 64-character lowercase hexadecimal enrolment key
from their local key store to stdin. If the member keeps it in an
owner-readable key file, the command is

```bash
umask 077
nostr-veil complete-admission gate.json device-request.json \
  < enrolment.key > membership-proof.json
```

Each JSON input may be up to 16 KiB. The command checks the challenge and
device signature against the trusted room configuration locally. Return the
completed JSON through the private channel. In KithMoot, paste it into
**Membership proof** and tap **Check proof**. After expiry, get a fresh
signed request from the app.

## Self-hosted community example

The reference service uses a loopback HTTP listener and SQLite. A valid grant
enables a session to submit posts after the configured write delay. The client
signs the exact URL, POST method and payload hash with the session key in a
NIP-98 authorisation.
The service checks the grant, write delay, quota and request id and records the
post in one transaction. Moderator revocation is a local operator call,
`revokeSession(sessionPubkey)`. Grants, revocations and write receipts survive
a restart when the operator uses a database file. [NIP-98](https://github.com/nostr-protocol/nips/blob/master/98.md)
[Reference service](https://github.com/forgesworn/nostr-veil/blob/main/examples/anonymous-admission-community.ts)

The HTTP client posts `{ sessionPubkey }` to `/challenge`, then posts the
admission request to `/admit`. For each post, send `{ text }` to
`/posts` with the base64-encoded signed kind 27235 event in the
`Authorization: Nostr …` header. The reference
`buildCommunityPostAuthorization()` helper prepares the event for signing.

## Connect a self-hosted Wok relay

The same admission service can supervise a dedicated `wok-roomd` instance
through its private Unix control socket. Run a single supervisor for that
instance. Each sync replaces the relay's full allowlist. The example was
checked with Wok 0.8.2. [Wok room relay setup](https://github.com/forgesworn/wok/blob/v0.8.2/crates/wok-roomd/README.md)

Run the relay and admission service on the same machine. Use a private
directory for the control socket and database. Choose a 32-byte room id, a
separate inviter key and a gate audience unique to this room. The Wok room
period is at most 30 days. Pass the socket path and room configuration when
starting the service. [Admission service](https://github.com/forgesworn/nostr-veil/blob/main/examples/anonymous-admission-community.ts)

```ts
const community = await startAnonymousAdmissionCommunity({
  gate,
  databasePath: './private/admission.sqlite',
  publicOrigin: 'https://community.example',
  writeDelaySeconds: 60,
  writesPerMinute: 3,
  wokRoom: {
    controlSocket: './private/relay.sock',
    roomId,
    inviterPubkey,
  },
})
```

Redeem the membership proof through `/challenge` and `/admit` over the
private transport. Connect to the relay using its configured WebSocket URL.
When it sends an `AUTH` challenge, sign a kind `22242` event with the fresh
session key. Include the `relay` and `challenge` tags, `['room', roomId]`, and
`['mode', 'room']`. After the relay accepts `AUTH`, send `REQ` to read and
`EVENT` to publish. A published event needs a NIP-40 `expiration` at or before
the gate's period end. Sign the example post with the session key. Wok also
supports rotating event authors within an authorised connection. [NIP-42](https://github.com/nostr-protocol/nips/blob/master/42.md)

Only committed session pubkeys reach the relay's allowlist. A grant opens
read access and enables writes after the delay. Wok applies its room limits
to WebSocket traffic. The service's `writesPerMinute` policy applies to
HTTP `/posts`. Wok's separate ask door can accept sealed messages to the
inviter from keys that know the room id. Use the `room` mode for admitted
clients. [Wok room access and limits](https://github.com/forgesworn/wok/blob/v0.8.2/crates/wok-roomd/README.md#what-it-does)

The service normally refreshes the relay every three seconds. An HTTP
admission response confirms the database commit. `await community.relay.sync()`
confirms that Wok acknowledged a fresh snapshot. An operator can use it after
`community.revokeSession(sessionPubkey)` to apply the withdrawal promptly.
Each update grants up to 15 seconds of access, capped at the period end.
After an unacknowledged update with active keys, the supervisor waits for
those previously sent permissions to expire before retrying. A graceful
shutdown stops renewals and clears the allowlist when Wok acknowledges the
update. Keep the admission database to recover grants and bans on restart.

## What to verify

With Node 22.13 or later, run the HTTP integration from the repository checkout.

```bash
npm test -- test/examples/anonymous-admission-community.test.ts
```

The integration uses separate HTTP sessions and two database connections to
check competing redemptions. It checks copied requests, wrong URLs, changed
bodies, write delays, rate limits, exact expiry, and revocation across a
database restart. Any ordinary response retries use the same session key.
Once the grant is committed, the session key can authorise a new action even
if the admission response was lost.

Build `wok-roomd` from Wok v0.8.2 using `cargo build --locked -p wok-roomd` in
that checkout. Pass the path to the built binary when running these tests.

```bash
WOK_ROOMD_BIN=/path/to/wok/target/debug/wok-roomd npm test -- test/examples/anonymous-admission-wok.test.ts
```

The relay test starts a disposable loopback instance. A separate signer
signs the admission presentation and uses the same key to log into the room.
The test checks staged publishing, refusal before the restarted relay receives
its allowlist, history recovery, outsider denial and durable revocation. The
control socket test also checks automatic lease renewal and recovery after a
lost acknowledgement.

## Privacy and operation

- Give clients a trusted copy of the complete roster and period before they
  sign. Use dedicated enrolment keys and keep the roster fixed for a period.
  The gate recognises repeat attempts by the same member within the period.
  Posts signed by one session key are linkable within that session.
- A session ban applies to the protected actions and to replacement attempts
  using that enrolment key during the rest of its period. For compromised
  enrolment keys, remove the key from the operator's approved roster and switch
  to a new period. Stop serving the old gate when switching.
- Keep enrolment keys client-side and admission requests off public relays.
  Minimise timing and network correlation with a private transport and short
  proxy logs. Small rosters, connection metadata, shared keys and identifying
  post content can weaken anonymity. An enrolment key compromise allows past
  attempts by that key to be identified where the proofs were retained.
- Configure the exact HTTPS origin used by clients when proxying the loopback
  example. Keep the database and backups in an operator-private directory,
  limit ingress before signature checks, and expire replay and rate-limit
  state with the associated grants. The operator governs enrolment,
  moderation, retention and appeals.

## What to publish

Distribute the agreed roster and period through the community's trusted
configuration source. Keep membership requests and session grants private.
The optional public NIP-85 vouch is a separate assertion about a named account.

## What not to claim

The proof hides which roster key signed. The gate can recognise repeated
attempts within one period. Anonymity against network or content
correlation depends on the transport and what clients share.

## Failure handling

Refuse access on an unissued, expired or spent challenge, a proof for a
different session or roster, a revoked handle, or an unavailable grant store.
A signed write needs a current grant and permission to post. The service
rejects writes during the trial delay or above the quota. A client can sign a
fresh request when its limit permits. Each signed write creates at most one
post.

## Public pubkey-bound vouch

Where a community wants to admit a known Nostr account, use the existing
kind 30382 assertion. The `d` and `p` tags name the candidate account pubkey.
The review circle contributes `rank` as its admission confidence, and proof
v2 binds the kind and subject. Keep the assertion tags canonical and carry
the signed operator policy separately.

1. Build an admission circle manifest and a signed deployment bundle for the
   candidate key. Pin the reviewer circle, threshold, allowed publishers,
   freshness, signature checks and a bounded `rank`.
2. Create an admission challenge for the candidate key and relay or community
   audience. The candidate signs it with `createAdmissionPresentation()`.
3. Verify the fetched vouch, bundle, challenge and presentation with
   `verifyAdmissionRequest()`. Provide the expected audience, trusted bundle
   publishers, used challenge ids and revoked candidate keys from verifier
   state. Supply revocation and replay lists as arrays or sets of hex keys
   and ids. An invalid list entry denies the request.
4. Apply the decision band. Admit, stage or rate-limit, queue for manual
   review, deny, or revoke per the operator's policy. Consume the challenge
   atomically with any access grant.

```ts
const result = verifyAdmissionRequest(vouchFromRelay, signedBundle, challenge, presentation, {
  admitRank: 90,
  expectedAudience: 'relay:wss://relay.example.com',
  rateLimitRank: 75,
  revokedApplicantPubkeys,
  trustedPublishers: [operatorBundlePubkey],
  usedChallengeIds,
})
```

The public vouch hides which reviewers signed while naming the candidate's
account key. The candidate's signature demonstrates control of that key for
the specific challenge. In the private membership flow the operator instead
gets a roster proof bound to a session key.

## Worked example

<!-- use-case-example: relay-community-admission -->

## Live relay proof

The live checks use synthetic data. The atlas harness publishes the example's
kind 30382 vouch. The pubkey-bound smoke test publishes the vouch and a
NIP-78 kind 30078 carrier for the signed bundle, fetches both by id and verifies
that `verifyAdmissionRequest()` admits the fetched material. Private membership
proofs and session requests are exercised locally.

```bash
npm run test:admission-gate:relay -- --dry-run
```
