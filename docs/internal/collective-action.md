# “I'd like a written recap if two others do too”

Try this in one KithMoot meeting with eight eligible keys. A member can
request a short, human-written summary of decisions without being the first
person to ask in chat. The third distinct request prompts the host. Only the
room receives the announcement. The host can accept or decline, and reviews
the wording before sharing a recap.

**The condition governs the announcement.** A supporter signs immediately.
The room's chosen collector can read that contribution even if nobody else
joins. Tell members this before they tap **Count me in**, including that
there is no withdrawal. Silence says nothing about opposition.

## Which problem needs solving?

| Need | Choice | What people learn |
| --- | --- | --- |
| Decide whether most voters want minutes | Keep the KithMoot advisory poll | Once counted, it shows yes and no totals. Two yes and one no satisfy a turnout quorum of three. |
| Ask only when three members support it | Pilot a Veil statement with a trusted collector | The room can verify three distinct eligible keys backed these words. No running total. The collector sees each request and can suppress or disclose it. |
| Keep even partial support secret from the collector | Stop this pilot for that group | A separate design would need to compute the threshold privately, constrain what can be opened, and address traffic analysis and collusion. |

Splitting a decryption key with Shamir gives trustees a reconstruction
threshold. It cannot tell them that three eligible people asked for a recap.
KithMoot's separate audience experiment blinds credential issuance, but its
ballot store still receives the choice. Neither meets the third requirement.

## What KithMoot would enforce

1. **Agree the question.** The room authority signs one proposal containing
   the exact request, room, call, fresh round nonce, circle ID, threshold,
   collector key, room-only audience and five-minute window. Each client
   checks the authority against the room and compares the eight sorted
   voting keys against an agreed roster. Use dedicated keys. Eligibility
   and one key per member are organiser responsibilities. Cancel on a
   roster or authority change and require fresh support for any revision.
2. **Send privately.** Sign the proposal event ID with
   `contributeEventAssertion`, v2, just `{ rank: 1 }`. Use one unscoped
   circle. Borrow the sealed replies from KithMoot's moderator endorsements.
   Deliver directly to the room operator's collector without a
   named chat post or account identifier. No ForgeSworn service or public
   relay is needed. The operator may still associate timing or IP addresses
   with members, especially at the instant the third request arrives.
3. **Record once.** Bound input size and verification work. Validate each
   contribution against the fixed circle, subject, kind and required unit
   value. Atomically recheck the active round and deadline, insert once
   per proposal ID and key image, and freeze the first three at threshold.
   After a lost reply retry the saved contribution before expiry. Return
   its prior acknowledgement without incrementing or reopening. A storage failure
   means “Unconfirmed”, never “Counted”.
4. **Announce once.** Persist the collector-signed aggregate before sending.
   Recover after interruption by looking up the proposal and retrying the
   same event while current. Recipients deduplicate by proposal ID. Check
   the proposal is still active, reject scope overrides and verify with
   `CO_SIGNED_ADVISORIES_STATEMENTS_PROFILE`, pinning publisher, circle,
   subject, v2 event assertion, sum and three distinct signers. Check the
   issue time falls within the round and is no later than now. Show
   “Three verified requests for a recap” only after verification.
   Send the proof inside the room. KithMoot's portable poll card carries
   totals without the underlying evidence.
5. **Close quietly.** If the deadline or call end arrives first, stop
   collection and delivery. Show “Closed without a verified request”,
   since the collector could have omitted contributions. Purge pending
   contributions, retries and receipts at call end or expiry. Copies already made
   cannot be recalled. Proof readers see the whole roster, individual
   values and key images. The proof establishes neither arrival times nor
   completeness. Avoid repeated rounds with slightly different rosters,
   which could reveal a supporter by elimination.

This asks a human for a summary. It grants no permission to record,
transcribe or involve an agent. KithMoot's existing Scribe can already
write minutes on `!minutes` or after a call ends. Run without it to test
the value of the request itself.

## How the pilot could fail

Rehearse locally with synthetic keys. At zero, one and two requests inspect
room traffic, logs and restart state for leaked progress. Race requests
three and four, drop the acknowledgement, restart between saving and sending,
and reconnect a reader. Expect one verified prompt. Repeat across expiry
and a roster change. Expect none. Check deletion in the store and its
journal before inviting real participants.

In two opt-in rehearsals compare the ordinary poll and the conditional
request. Ask participants privately who could see a lone request and
whether they would have asked in the poll. Stop if anyone expects secrecy
from the operator, or the host mistakes support for consent. Keep the
poll if nobody finds asking easier.

**Keep the workflow in KithMoot.** Consider a shared helper only when a
second application needs the same signed proposal, deduplication and
release rules. A petition that stays open to collect every signature
already has a different lifecycle.

## Local KithMoot pilot

The KithMoot branch `feat/veil-recap-pilot` is based on `774985a37c56`.
It uses the room's eight enrolment keys and the existing Veil 0.69.1
dependency. The keeper signs the question and keeps the panel open.
The node sees a ticket derived from the current epoch secret, call and epoch number.
It cannot independently establish who is on the call. A keeper can
contribute one of the three requests with their own enrolment key.

The pilot delivers the proof on demand to the open panel. It posts
nothing to chat. The host needs to tell members where to look. A lost
connection stops renewal and leaves at most a minute on the lease.
The keeper checks the proof against the saved room roster. Guests check
the keeper's signed proposal and must supply their original roster to
contribute. A ticket holder sees that signed roster even before three
requests arrive.

On 13 December 2026 the four recap test files passed all 42 checks in
an isolated export of KithMoot `93ad219e0e25e43617bf308cd0ab3a56563d3403`
with the pinned Veil 0.69.1. The same 42 checks passed after substituting
the public Veil 0.72.0 archive with the same runtime dependency ranges.
Its SHA-256 was `ef6c3807a1dbf7ccd918fcc27be97d6f8465816e4d8e8642a1b0270a67a8637a`.
The pilot branch still pins its original version.

The Chromium test in `test/kithmoot-node-ui.spec.ts` ran on that 0.72.0
copy with Wok `2ccdae5b7284` and Spry `b026973bfdef`. It used eight
browser sessions with synthetic media and three distinct requesting keys. All decoded
video. With two contributions, the keeper received no proof. At three,
the keeper could open an unsent draft. Another round left an existing
message untouched. The test also checked keyboard cancellation and the
member panel at 320 pixels wide. The node tests in
`src/node/kithmoot-node/recaps.test.ts` exercised simultaneous requests,
retries, restarts, cancellation and SQLite cleanup. The operating
instructions are in KithMoot's `docs/kithmoot-node-operations.md`.
Real participant feedback and independent privacy review remain open.

## Facilitator handoff

Use the candidate’s `docs/veil-recap-review.md` and
`docs/veil-recap-trial.md`. Keep the trial local and synthetic until a
reviewer independent of the implementation and the operator has checked
lone submissions, proxy logs, interruptions, deletion and recovery on
the intended installation. Confirm who can observe network timing,
who controls backups and who can correlate a request with attendance.

If the review permits a comparison, invite eight willing participants
including the keeper. Offer a direct route to a recap throughout. Use
two fresh practice rooms and fresh dedicated keys. Run the poll first
and the collective request second. Reverse the order for a second group.
Explain who sees the roster and individual poll answers, the operator's
access to a lone request, the keeper's own eligibility, the three-key
threshold and the absence of withdrawal. Check understanding privately.
Three ballots allow a tally. Check separately for three yes votes.
Stop on confusion, pressure or anyone leaving. Make no recording. Never interpret a
missing request as opposition or a request as permission to transcribe.

Keep one anonymous note for each method and discard it after the group
decides whether to continue. Leave unavailable results unconfirmed.

| Method | Order | Three supporters confirmed? | Keeper action | Any interruption or confusion? | Easier to ask? |
| --- | --- | --- | --- | --- | --- |
| Ordinary poll | | | | | |
| Collective request | | | | | |

Exclude names, times, key files, receipts, quotes and individual responses.
Continue only if participants understand the disclosures and at least one
finds it easier. There are no participant results or confirmed partners yet.

## Local source evidence

- nostr-veil `64ff4287bf99` — `examples/use-cases/co-signed-advisories-statements.ts`,
  `src/profiles/voting.ts`, `test/profiles/advisory-voting.test.ts`.
- KithMoot `7343b03f238b` — `src/node/kithmoot-node/polls.ts`,
  `app/src/room-endorsements.ts`, `app/src/veil-poll-result.ts`, `src/node/scribe.ts`,
  `experiments/meeting-audience/meeting.mjs`. Its `package.json` pins
  Veil 0.69.1. The [trial checks](./application-trials.md#results-from-local-trials)
  also ran against that package. See the local pilot above for the
  separate browser and node checks.
- shamir-core `d21405ae0f93` — `src/index.ts`.
