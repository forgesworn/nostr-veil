# Did this build work on this hardware?

An operator deciding whether to try a firmware update wants to know whether
anyone saw a real board reconnect after losing Wi-Fi. A volunteer may be
willing to report that result without putting their usual Nostr identity on
a public list of device owners. Start with a private group of operators who
already test releases. Where they are happy to sign named checklists, keep
those. They make follow-up easier.

This is a design proposal based on local source. No hardware was tested.

## What the operator would see

> **T-Display · Wi-Fi recovery · example only**
>
> 4 of 16 enrolled keys confirmed a pass for revision A.
>
> Application SHA-256 `af62…91bd` · procedure `7bc1…a920` · view full hashes
>
> One failure under review. Hold rollout. Other revisions unassessed.

The failure comes from a separate report. The count says how many distinct
keys in the accepted circle co-signed the same first-person statement.
It cannot establish that the run happened, that the testers were independent,
or how many devices passed. Show missing results as **unknown**.

## What each tester signs

Have the test organiser sign a fresh Nostr statement for each combination of
artefact, hardware class and procedure. Include the full SHA-256 of each
input, the hardware revision and software environment, the checklist digest
and readable steps, the pass condition, a unique run identifier and closing
time. Ask the tester to compare the local bytes, read the verified
statement and co-sign only after completing every step. Changing a single
input requires a new statement.

* **Heartwood.** In `heartwood-esp32` at `46503a8a1d`,
  `.github/workflows/release.yml` marks `tdisplay` as non-OTA.
  Check the board and application digest against the release signature
  with a pinned key (`common/src/ota_sign.rs`). Pin the bootloader and
  partition table hashes separately. On a disposable test board, check
  the written image, board and version as in
  `docs/HARDWARE-TEST-CHECKLIST.md`. For a proposed test of
  `firmware/src/wifi_retry.rs`, save two test networks. Switch off the
  connected access point. Confirm association with the other within
  90 seconds and again after a cold boot. Record the observed revision
  separately from the firmware's board identifier.
* **Gamestr Arcade.** Pin the installer, game archive and launcher. For
  BTC Proof of Play, name the Linux GPU and driver class and graphics API.
  Play a card with the mouse, choose Quit, return to the carousel and play
  again after relaunch. Windows needs its own run. Keep final booth and
  controller acceptance separate from this test on another cabinet.

## Counting and privacy

Reuse `CO_SIGNED_ADVISORIES_STATEMENTS_PROFILE` in
`nostr-veil` at `64ff4287bf` (`src/profiles/profiles.ts`). Release reputation
and firmware review give scores. Rebuilders confirm a digest match and
maintainers sign off a commit. Here the statement describes an observed
outcome. Verify the organiser's signature and pin the statement's event ID
as `expectedSubject`. Accept only the chosen circle and assertion publisher.
Require v2 kind 30383 with matching `e` and a sum of mandatory `rank = 1`
contributions. Have the application reject `veil-scope` for this pilot
and enforce the run deadline locally. The profile's
300-second freshness window dates the published assertion. Individual
signatures carry no test time.

**Four confirmations on each of three revisions give twelve reports.**
The same four keys could have signed all three. Even a shared scope cannot
deduplicate across different statement IDs (`src/proof/circle.ts`,
`electionIdV2`). Never display “12 independent testers”. A single statement
saying “I tested at least one listed revision” can count distinct keys
across the campaign but loses per-revision coverage.

Have an independent coordinator enrol one dedicated key per eligible
operator and exclude the release team. The proof exposes the roster of
keys. Rare boards, timing and a unanimous result can identify participants.
Batch submissions offline, omit serial numbers, network names, logs and
exact test times, and keep identifying follow-up voluntary. The collector
can still correlate handovers or omit reports.

## A pilot that can fail

Try one T-Display revision with a circle of sixteen. Collect private
checklists, including failures and incomplete runs, through a second
coordinator. Issue one random receipt per scheduled run. The volunteer
retains a copy. Against each receipt record the brief ID and outcome.
For a pass, the coordinator privately verifies the contribution and
records its key image. Compare the exact set of passing images with
the verified aggregate. Keep failures and incomplete runs in the
register and flag any missing receipt. Equal totals alone can hide a
substitution. A failure withheld from both channels can still go unseen.
Keep receipts out of the proof and destroy the mapping after review.
If the coordinator knows who holds a receipt, that coordinator can link
the operator to their result.
Require four matching passes and hold on any discrepancy, unresolved
failure or incomplete run. In separate rehearsals, omit a recorded failure,
submit a duplicate contribution and change the image digest.
Each must prevent clearance. Stop if a participant can be singled out or
the proof adds no useful privacy over named reports. Keep release authority
with the maintainer.

## Where else it fits

For a named organiser's endorsement, `nostr-attestations` at `2ea1bee310`
(`src/builders.ts`) can reference the exact statement via `assertion.id`.
For Android, `nostr-release-kit` at `54b0437469` (`src/release.rs`) supplies
the pinned channel's APK digest, size and certificate. Its checks apply
to APKs only.

For Bothy, try restoring a synthetic archive on a clean machine and
compare every file with a known manifest. For Wildbloom, take the original
server offline and recover a test file in a fresh browser using a replica, saved
event and separately held key (`wildbloom` at `c6c59d818a`,
`docs/APPLICATION-RECOVERY.md`). A successful recovery establishes a result
for that exercise alone. A full read cannot establish independent storage
or future availability (`wildbloom-node` at `4e807b36b4`,
`docs/STORAGE-AUDITS.md`). Keep real archive identifiers and keys private.
