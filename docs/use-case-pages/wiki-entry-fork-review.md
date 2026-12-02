# Wiki entries and competing forks

Use this when subject experts want to score NIP-54 wiki entries, competing
entries on the same topic included, so that readers and clients can choose
between them, without the proof showing the entries' authors which expert gave
which score.

## Fit

- Status: supported today.
- NIP-85 kind: 30384 addressable event assertion.
- Subject: one entry's address, `30818:<author-pubkey>:<d-tag>`.
- Canonical helper: `canonicalAddressSubject`.
- Helpers: `contributeAddressableAssertion`,
  `aggregateAddressableContributions`.
- Proof version: v2.
- Useful metrics: `rank`.

NIP-54 expects many authors to write entries on the same topic, under the same
`d` tag. A fork is another author's entry under that `d` tag, which can point
at the version it came from with `a` and `e` tags marked `fork`. NIP-54 leaves
the choice of which entry to show to clients, through reactions, lists of
trusted authors, and the like. A circle of experts that scores each entry gives
clients an ordering, and the dispute stays about the text: the proof does not
show an author which expert marked their entry down.

## Subject design

- Use kind 30384: an entry is an addressable event, identified by its kind, its
  author's pubkey, and its `d` tag.
- Each competing fork has an address of its own, because its author differs.
  Score each entry separately, with the same circle, and compare entries only
  where the same circle scored each of them.
- Build the subject with `canonicalAddressSubject(30818, authorPubkey, dTag)`.
  It lower-cases and checks the pubkey, but only trims the `d` tag. NIP-54
  requires lower case and hyphens for whitespace in the `d` tag, and asks for
  punctuation to be removed. So copy it from the entry's event: a `d` tag typed
  by hand, such as `Bitcoin`, names another address. Pin the exact address as
  `expectedSubject`.
- An author can rewrite an entry without changing its address. Record the
  event id of the revision the circle reviewed, and treat any other revision as
  unreviewed. Link readers to the reviewed revision, or mark the current one as
  unreviewed.
  An outside verifier reads that id from the circle's published review
  record, or from the assertion's `content` under a publisher pinned in
  `acceptedPublishers`, where it is the publisher's claim and not the
  circle's. Keep a copy of the reviewed event, as relays may drop an old
  revision, and ask more than one relay for the current one.
- Keep the authors of entries on a topic out of the ring that scores entries on
  it. The subject is an address, so the proof cannot detect an author scoring
  their own entry or its rivals.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the expert circle member keys that no other circle uses,
  such as per-circle keys derived with nsec-tree, and name its publisher in the
  deployment policy's `acceptedPublishers`.

## What to publish

- One kind 30384 assertion per entry, created with
  `aggregateAddressableContributions`, with the entry's address in `d` and
  `a`.
- A `rank` whose meaning is stated before anyone scores: for example, how
  accurate, well sourced, and complete the entry is under the circle's
  published editorial standard.
- Publish under a key used for this profile only. A NIP-85 assertion is
  addressed by its kind, its publisher, and its `d` tag, so one publisher's
  scores for two profiles about the same entry would replace one another on
  relays.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a review should stand, which for an entry that does not change
  can be months.
- Review notes and corrections in the circle's own records, not in the
  assertion.

## Implementation recipe

1. A curator admits experts in a subject area. For each topic, the ring is
   formed from experts who have not written or forked an entry on it, each
   with a key used in that ring only, such as one derived per ring with
   nsec-tree.
2. Fetch every entry under the topic's `d` tag, and note each revision's event
   id.
3. Members score each entry with `contributeAddressableAssertion`, over a
   channel that does not show the sender, and each entry's assertion is
   aggregated with proof v2.
4. Before showing a score, fetch the current entry and check its event id is
   the one the circle reviewed. `fetchAddressableEventFromRelay()` returns the
   newest revision a relay sends for the address. Check its signature with
   `verifySignedEvent()` before comparing ids.
5. Order the competing entries by score, and mark entries the circle has not
   reviewed.

## Worked example

<!-- use-case-example: wiki-entry-fork-review -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30384, with `d` and `a` equal to the entry's address, which starts with
  `30818:`. Pin it as `expectedSubject`.
- The circle is the one formed for this entry's topic, accepted for it alone,
  and `proof.distinctSigners` meets the threshold. A circle formed for another
  topic can hold the entry's author. Per-circle keys hide whose key is whose, so keeping
  authors out of the ring for their topic rests on the curator.
- The current entry is the revision the circle reviewed.
- The assertion came from the publisher named in `acceptedPublishers`, the
  aggregate is the median the profile pins, and the assertion is fresh under
  the deployment policy's window.

## What this proves

- Distinct members of the accepted circle scored the same entry address.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds the score to kind 30384 and the `a` subject hint.

## What not to claim

- Do not claim the entry is accurate, neutral, or complete. The proof carries
  the experts' consensus about it.
- Do not claim each score is hidden. Every contributed value is public, and a
  distinctive one can point to its author in a small ring, so score in coarse
  steps where that matters.
- Do not claim a score covers another author's entry under the same `d` tag,
  or a later revision of the entry scored.
- Do not claim one entry is better than another on the strength of scores from
  different circles.
- Do not claim nobody can learn who scored. The ring lists every member, so a
  score from every member shows that each took part, and a collector that
  knows who sent each score knows who gave it.

## Failure handling

- Reject events about another address, unknown circles, stale scores, and
  scores for a revision that is no longer current.
- Show a rewritten or unscored entry as unreviewed, and keep showing the other
  entries on the topic.
- Show disagreement between circles as disagreement.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| The author can rewrite the entry after the review. | Record the reviewed event id, check it before acting, and review again on change. |
| An author can score their own entry and its rivals. | Form the ring for a topic from experts who have not written or forked an entry on it. |
| A `d` tag typed by hand can name another address. | Copy the `d` tag from the entry's event, and pin the exact address as the expected subject. |
| A score from every member shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A proof does not say which profile it was made for. | Give the circle member keys that no other circle uses, and name its publisher in `acceptedPublishers`. |

## Policy choices

- What does `rank` measure: accuracy, sourcing, completeness, or all of these?
- Which topics does the circle cover, and who counts as an expert?
- How long does a score stand for an entry that does not change?
- Does a rewritten entry lose its score at once, or keep it marked as a score
  of an earlier revision?
