# When does a group need a verifiable count?

Internal exploration · 11 December 2026 · nostr-veil 0.70.1 at `64ff4287bf99`

**Try a request for a written recap in KithMoot first.** One participant
can ask privately without having to interrupt the meeting. When three
eligible keys support the same request the chair gets a prompt. A
participant can check that the chair had grounds to act. The host can
still decline. The meeting needs no new recording or transcription.

The most useful discovery was that three apparently similar requests have
different stopping rules. Stop collecting once a recap is requested.
Keep collecting until close for DJ airplay. Keep failures and incomplete
runs in view throughout hardware testing, even after enough passes arrive.
**Reuse Veil's statement profile. Defer a new library** until at least two
products need the same collection, receipt, deletion and recovery rules.

## Which pilot earns its cost?

Rank proposals by who would act on the proof, why the contributor needs
privacy, how well the organiser knows the roster and what would go wrong
if a submission were missing. These are engineering judgements. No user
interviews, enrolments, live events or field trials took place.

| Order | Who makes a decision | Why use Veil | What would change the decision |
| --- | --- | --- | --- |
| 1 · [Meeting interventions](./collective-action.md) | Chair receives one recap request from a group of eight. | Three supporters suffice even if the majority needs no recap. Existing room polls and moderator endorsements provide a comparison. | Keep the poll if nobody finds asking easier. Stop if people expect secrecy from the collector. |
| 2 · [Independent DJ airplay](./music-trust.md) | A promoter checks reports about one recording for one week without a DJ contact list. | Portable evidence matters when the promoter trusts the panel but wants to check the artist's count. | Prefer a named station log if available. Stop if the promoter would act identically without the proof. |
| 3 · [Hardware acceptance](./field-verification.md) | A maintainer sees passes for a specific build, hardware class and procedure alongside failures. | Volunteer testers may prefer to keep device ownership private. | Use named checklists where follow-up matters more. Hold a release on missing or conflicting evidence. |

## Results from local trials

The [eight tests](../../test/experiments/applications.test.ts) use synthetic
keys with real ring signatures, signed Nostr events and deployment policies.
The [in-memory collector](../../test/experiments/support-round.ts) uses the
[co-signed statement profile](../use-case-pages/co-signed-advisories-statements.md).
It generates a trusted statement locally and pins its event ID. A different
round nonce, wording, board, artefact digest, checklist or mix gives a new
ID. Each eligible key contributes one unit. Only the result is a kind 30383
assertion. No event leaves the process.

| Question | Observed result | Consequence |
| --- | --- | --- |
| Can a single key force a request? | A repeat signature from one key did not advance the count. The third distinct key produced one proof. A fourth produced no second proof. | Enforce one eligible key per member at enrolment. A service would also need durable deduplication. |
| Does a valid proof authorise a prompt? | Individually valid proofs with the wrong publisher, scope, subject, roster, timestamp or too few signers failed the application check. | Pin the exact statement and authority. Close each round locally. A contribution carries no clock. |
| Can a reader tell that someone was left out? | The appointed publisher could produce accepted counts of both three and four from the same four submissions. | Say “at least three”. The collector sees the first request immediately. It can suppress the entire result. |
| Does a named endorsement count as a test run? | A signed `nostr-attestations` 3.0.1 endorsement referenced the brief, passed validation, expired and did not qualify as a Veil result. | Label organiser approval separately from field observations. |
| Can we advertise twelve testers? | Four of the same eight keys signed each of three board statements. All three counts verified. Even assigning a common scope could not combine different subjects. | Display four confirmations per revision. Twelve reports can come from four keys. |
| Can we count plays? | One DJ key signing twice counted once for the same mix and week. Changing either invalidated the receipt for that other question. | Count reporting keys. Audience size, play counts and audibility need other evidence. |
| Did two fan clubs meet a target of six? | Three signatures per club gave **five distinct keys** on one scoped proposal. One key signed in both clubs. The six-key policy rejected the result. | Only combine clubs that deliberately share one election and enrolment key per fan for this offer. Recurring key images expose overlap. |

The timed fixture lasts two minutes and tests a one-off trigger. It does
not implement the proposed five-minute meeting UI, a week's collection,
post-close music receipts, a release decision or a hosted service. Real
clients must authenticate the original statement and active roster from
their own trusted configuration. A separate policy must specify how long
a final receipt can be checked after submissions close.

A separate [KithMoot web pilot](./collective-action.md#local-kithmoot-pilot)
now exercises the five-minute request in a hosted call on loopback.
The remaining question is whether real participants find it easier to
ask this way than through an ordinary poll.

### Cost of one signed result

| Eligible keys | Included signatures | UTF-8 bytes | Reader, one local run |
| ---: | ---: | ---: | ---: |
| 8 | 3 | 5,222 | 103 ms |
| 16 | 4 | 9,334 | 268 ms |
| 25 | 25 | 65,763 | 2,611 ms |
| 50 | 16 | 72,178 | 3,324 ms |

Node 24.14.0, one `rank` value, JSON parsing and policy verification.
Sizes exclude the proposal, transport and encryption. A 65,536-byte
event budget already excludes the last two. Measure the actual delivery
path and target phones before expanding a circle. A unanimous result also
identifies every member as a signer. Timings are illustrative.

Run from the repository root with dependencies installed.

```sh
npm test -- test/experiments/applications.test.ts
node --import tsx test/experiments/measure.ts
```

The same eight tests passed against KithMoot's locked Veil 0.69.1
package. The local comparison checked the cached tarballs against the
lockfile SHA-512 values, reproduced the nested dependency versions and
switched the trial imports to the package entry point in an isolated
directory. That comparison ran the package alone. The separate
[web pilot](./collective-action.md#local-kithmoot-pilot) exercised the
KithMoot application. Its pin predates the optional
`maxSignatureWork` limit in 0.70.1. Bound the number of signers, ring
size and input bytes in the host.

## Other applications

Each row names the smallest useful comparison or reason to defer. The
[music study](./music-trust.md) also covers venue delivery, promoter
payment experiences, fan commissioning and prerelease review.

| Proposal | What to try or use instead | What limits the claim |
| --- | --- | --- |
| v4v gig booking | Start with a private invitation poll for one act, town, date and price band. Give a venue a verifiable count only if it affects a booking. | Interest can overlap across dates. It does not reserve seats. |
| Gamestr Arcade | Repeat launch, play, quit and relaunch on a named OS, driver, cabinet and game digest. Compare volunteer reports with the maintainer's checklist. | One combination cannot clear another. Keep booth acceptance separate. |
| Bothy archive recovery | Run a private restore exercise using a synthetic archive and a known manifest. Count operators reporting a match. | Keep the actual comparison. The proof cannot recover missing data. |
| Wildbloom preservation | Separate a time-limited promise to retain a work from a later retrieval exercise with the original host offline. | Multiple signers could use one replica. A promise is weak evidence of future availability. |
| Group destination planning | Ask about a coarse destination with no origins attached. In a small group prefer the ordinary private poll. | Few possible travellers and overlapping rounds can reveal preferences. |
| Girnel task escalation | Let three eligible members privately request review of a specific overdue task revision. Compare with a normal reminder. | Reuse the recap mechanism only if it changes who feels able to ask. Never assign blame automatically. |
| Wok and Spry feature retirement | Ask operators about dependence on a specific behaviour before removing it. A threshold can trigger a migration discussion. | Low response cannot establish non-use. Keep a route for a single affected operator. |
| Collective purchasing | Count interest in a fixed specification, quantity per member and price ceiling. Offer a separate, voluntary ordering step. | Quotes, orders and payment commitments require separate confirmation. |
| Community commissioning | Seek interest in one brief and delivery window. Ask whether a creator would prepare a budget at that threshold. | Keep pledges and funds out of this count. |
| Accessibility requests | Provide a private one-person request route first. Use a voluntary preference survey to plan additional capacity. | Never make an individual accommodation depend on a quorum or disclose a reason. |
| Repair networks | Ask qualified repairers to confirm a repeatable fix for a particular consumer device, revision and fault. Compare with annotated service notes. | Count reported outcomes. Keep failed repairs and contradictory diagnoses visible. |
| Software adoption | Invite known downstream operators to co-sign “we ran this version in production this quarter”. Try it for a maintainer deciding support priorities. | An open download count gives no roster. Check one key per organisation. |
| Collective negotiation | Defer where an employer or another party can demand evidence of individual choices. | Roster exposure, coercion and selective publication defeat the intended protection. |
| Community infrastructure | Count interest in a named area and service level before commissioning a feasibility study. Avoid exact locations. | A self-selected circle cannot estimate demand across a neighbourhood. |
| Translation and localisation | Give bilingual reviewers one revision and glossary. Require a separate error channel before publishing the approved text. | Use named review if contributors want credit. An edit invalidates approval. |
| AI oversight | Require separate subject and editorial panels to sign the same frozen answer and rubric. Test rejection when one panel is absent. | Two panels can share members or the same blind spot. A count cannot establish correctness. |
| Digital heritage | Ask local historians to corroborate one photo caption, date range or provenance claim. Preserve dissent and original records. | Multiple memories may share one source. Prefer attributed testimony where consent permits. |

## How the libraries divide the work

These are composition options based on local source. Only Veil, its
ring-signature dependency and the named attestation above ran together
in the trials. Each remaining combination needs its own integration test.

| Library | Role and boundary | Local revision and source |
| --- | --- | --- |
| `signet` + `nsec-tree` | Check a relevant credential before enrolment. The organiser still controls duplicate enrolment. A derived persona can be re-derived, so use fresh random round keys where separation matters. Signet's LSAG domain differs from Veil's. Use Veil to sign the actual contribution. | `450a4ce784` · `src/credentials.ts`, `src/lsag.ts` and `30304c845f` · `src/derive.ts` |
| `dominion` | Encrypt a private proof for the chosen audience. Rotation governs future access. A holder can retain a copy. | `a909009ada` · `src/content-keys.ts`, `src/encrypt.ts` |
| `nostr-attestations` | Link a named endorsement to the brief or use the [credential workflow](../use-case-pages/anonymous-credential-attestation-cosigning.md) for a holder presentation. Check expiry and current revocation separately. | `2ea1bee310` · `src/builders.ts` |
| `nostr-succession` | Verify the precommitment and migration first. A circle may corroborate the transition. Endorsements cannot transfer control. | `36bd388484` · `src/index.ts` |
| `canary-kit` | Offer a separate human call check during enrolment. Keep duress signals out of shared proofs. A member can still be pressured to reveal a choice. | `0cf3e3b290` · `src/session.ts` |
| `nostr-anon-vote` | Choose encrypted ballots if choices must be hidden from readers. The tally key holder can decrypt early. This cannot enforce a secret support threshold. | `8087e9e196` · `src/voting.ts` |
| `range-proof` | A range proof bounds a committed value. Confidential totals still need a protocol linking commitments to eligible signatures and verifying the aggregate. Defer private amounts. | `6d3caca92f` · `src/range-proof.ts` |
| `rendezvous-kit` | Propose destinations independently from counting interest. Routing can expose origins to whoever computes the route. Never put individual coordinates into the statement. | `5620ced187` · `src/rendezvous.ts` |
| `nostr-release-kit` | Verify the Android release and its APK identity separately before counting installation reports. Use each other platform's own release verification. | `54b0437469` · `src/release.rs` |
| `epoch-seal` | Leave delayed recovery, shares and refusal with the existing protocol. Veil might summarise a separate practice run. A Veil result must never override the recovery rules. | `3e8adf5bfa` · `src/recovery.ts` |

Keep all pilots opt-in and local to the participating group. No shared
ForgeSworn collector, customer database or relay publication is needed.
Apply the [promotion gates](./future-use-case-delivery-roadmap.md#promotion-gates)
before treating any proposal as a supported integration.
