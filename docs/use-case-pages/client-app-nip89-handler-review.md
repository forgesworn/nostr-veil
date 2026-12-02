# Client apps and NIP-89 handlers

Use this when security reviewers want to score a Nostr client app by the NIP-89
handler record it publishes, without the app's authors learning which reviewer
gave which score.

## Fit

- Status: supported today.
- NIP-85 kind: 30384 addressable event assertion.
- Subject: the handler record's address, `31990:<app-pubkey>:<d-tag>`.
- Canonical helper: `canonicalAddressSubject`.
- Helpers: `contributeAddressableAssertion`,
  `aggregateAddressableContributions`.
- Proof version: v2.
- Useful metrics: `rank`.

A NIP-89 handler record (kind 31990) tells other clients how to open events of
the kinds in its `k` tags in an app, with a URL template per platform. A client
that offers to open an unfamiliar event kind elsewhere reads these records,
often found through kind 31989 recommendations, which are signed by whoever
recommends. This profile lets a circle of reviewers score the record and the
app it points to without showing which reviewers gave which score.

## Subject design

- Use kind 30384: the handler record is an addressable event, identified by
  its kind, its author's pubkey, and its `d` tag.
- Build the subject with `canonicalAddressSubject(31990, appPubkey, dTag)`. It
  checks the kind is decimal, lower-cases and checks the pubkey, and trims the
  `d` tag.
- The record is replaceable. Its author can change the URLs it points to
  without changing the address, and a score attaches to the address. Record
  the event id of the revision the circle reviewed, and treat a newer revision
  as unreviewed.
- Score the app's record, not its author. The author's pubkey, notes, and
  other apps are other subjects.
- Keep the app's authors out of the circle that reviews their app. The subject
  is an address, not a pubkey, so the proof cannot detect an author scoring
  their own app.
- Give the reviewer circle member keys that no other circle uses, such as
  per-circle keys derived with nsec-tree, and name its publisher in the
  deployment policy's `acceptedPublishers`.

## What to publish

- A kind 30384 assertion created with `aggregateAddressableContributions`,
  with the handler address in `d` and `a`.
- A `rank` whose meaning is stated before anyone scores: for example, the
  reviewers' confidence that the app handles keys and user data as it says,
  and that its handler URLs open the app they name.
- Proof v2 tags, the accepted circle policy, the threshold, and a short expiry.
- The reviewed revision's event id and the review notes in the circle's own
  records, not in the assertion.

## Implementation recipe

1. The curator admits security reviewers, and keeps an app's authors out of
   reviews of that app.
2. Fetch the handler record, note its event id, and review the app it points
   to: how it handles keys, what it sends where, and what it does with the
   events it opens.
3. Members contribute with `contributeAddressableAssertion`, and the
   assertion is aggregated with proof v2.
4. Before acting on the score, fetch the current record and check its event
   id is the one the circle reviewed. `fetchAddressableEventFromRelay()`
   returns the newest revision a relay sends for the address. Check its
   signature with `verifySignedEvent()` before comparing ids.
5. Show the score beside the handler when a client offers apps for an event
   kind.

## Worked example

<!-- use-case-example: client-app-nip89-handler-review -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30384, with `d` and `a` equal to the handler address, which starts with
  `31990:`. Pin it as `expectedSubject`: the profile's address format accepts
  any addressable kind.
- The circle is accepted for app review, and `proof.distinctSigners` meets the
  threshold.
- The current handler record is the revision the circle reviewed.
- The aggregate is the median the profile pins, and the assertion is fresh.

## What this proves

- Distinct members of the accepted circle scored the same handler address.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds the score to kind 30384 and the `a` subject hint.

## What not to claim

- Do not claim the app is safe, handles keys well, or is free of malware. The
  proof carries the reviewers' consensus about it.
- Do not claim the score covers a later revision of the handler record, or a
  build of the app the reviewers did not see.
- Do not claim the score is about the author. Score the author's pubkey
  separately when that matters.

## Failure handling

- Reject events about another address, unknown circles, stale scores, and
  scores for a revision that is no longer current.
- Show a changed or unscored handler as unreviewed, and leave the choice to the
  user.
- Publish a downgrade when the app changes hands, starts asking for keys it
  did not ask for before, or sends data somewhere new.
- Show disagreement between reviewer circles as disagreement.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| The handler record can change after the review. | Record the reviewed event id, check it before acting, and review again on change. |
| The proof does not inspect the app. | Review builds, key handling, and network traffic before scoring. nostr-veil carries the result. |
| App authors can pressure reviewers. | Keep authors out of the circle, and collect contributions without logging who sent them. |
| The address format accepts any addressable kind. | Pin the exact `31990:` address as the expected subject. |

## Policy choices

- What does `rank` measure: key handling, privacy, honest handler URLs, or all
  of these?
- Which platforms does a review cover: web, iOS, or others the record lists?
- How quickly do scores expire?
- Does a changed record lose its score at once?
