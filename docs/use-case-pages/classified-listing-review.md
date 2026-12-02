# Classifieds and single listings

Use this when market moderators or reviewers want to score one classified
listing before buyers act on it, without the proof showing the seller which
reviewer gave which score.

## Fit

- Status: supported today.
- NIP-85 kind: 30384 addressable event assertion.
- Subject: the listing's address, `30402:<seller-pubkey>:<d-tag>` for a NIP-99
  classified listing, or `30018:<merchant-pubkey>:<d-tag>` for a NIP-15
  product.
- Canonical helper: `canonicalAddressSubject`.
- Helpers: `contributeAddressableAssertion`,
  `aggregateAddressableContributions`.
- Proof version: v2.
- Useful metrics: `rank`.

A NIP-99 classified listing (kind 30402) offers goods, a service, work, a
rental, or anything else, with a title, a price, a location, and a status in
its tags, and NIP-99 treats the key that signs it as the party that created it.
This profile scores one listing.
[Vendor and marketplace signals](./vendor-marketplace-signals.md) scores a
seller across everything it offers, and
[clients who post jobs and bounties](./job-bounty-client-reputation.md) scores
the key behind listings for work.

## Subject design

- Use kind 30384: a listing is an addressable event, identified by its kind,
  its seller's pubkey, and its `d` tag.
- Build the subject with `canonicalAddressSubject(30402, sellerPubkey, dTag)`.
  It checks the kind is decimal, lower-cases and checks the pubkey, and trims
  the `d` tag without changing its case, so copy the `d` tag from the listing
  as published.
- Pin the exact address as `expectedSubject`. The profile's address format
  accepts an address of any kind, and a draft or inactive listing (kind 30403)
  has an address of its own.
- The listing is replaceable. Its seller can change the price, the
  description, or the terms without changing the address, and a score attaches
  to the address. Record the event id of the revision the circle reviewed, and
  treat any other revision as unreviewed.
  An outside verifier reads that id from the circle's published review
  record, or from the assertion's `content` under a publisher pinned in
  `acceptedPublishers`, where it is the publisher's claim and not the
  circle's. Keep a copy of the reviewed event, as relays may drop an old
  revision, and ask more than one relay for the current one.
- Score the listing, not the seller. The seller's other listings and its key
  are other subjects.
- Keep a listing's seller out of the circle that reviews it. The subject is an
  address, not a pubkey, so the proof cannot detect a seller scoring their own
  listing.
- A proof does not say which profile it was made for, so the circle gives it
  its meaning. Give the review circle member keys that no other circle uses,
  such as per-circle keys derived with nsec-tree, and name its publisher in the
  deployment policy's `acceptedPublishers`.

## What to publish

- A kind 30384 assertion created with `aggregateAddressableContributions`,
  with the listing address in `d` and `a`.
- A `rank` whose meaning is stated before anyone scores: for example, the
  reviewers' score, under a published checklist, of whether the listing looks
  genuine, describes what is offered honestly, and states a price and terms
  the seller can be held to.
- Proof v2 tags, the accepted circle policy, and the threshold.
- Publish under a key used for this profile only. A NIP-85 assertion is
  addressed by its kind, its publisher, and its `d` tag, so one publisher's
  scores for two profiles about the same listing would replace one another on
  relays.
- The profile allows 300 seconds after `created_at`, so a score goes stale five
  minutes after it is published. Set `maxAgeSeconds` in the deployment policy
  to how long a review should stand, such as the life of the listing. A NIP-40
  `expiration` can end a score with the listing, but the circle does not sign
  it, so anyone can republish the score without it unless the deployment policy
  names the publisher in `acceptedPublishers`.
- The reviewed revision's event id and the review notes in the circle's
  published review record. The assertion's `content` may carry the id too, as
  the publisher's claim under a publisher pinned in `acceptedPublishers`.

## Implementation recipe

1. The market curates reviewers who check many listings, such as its
   moderators, rather than the buyers of one listing. The ring is public, so a
   circle of one listing's buyers would publish who bought.
2. Fetch the listing, note its event id, and review it under the circle's
   checklist.
3. Members contribute with `contributeAddressableAssertion`, over a channel
   that does not show the sender, and the assertion is aggregated with proof
   v2.
4. Before showing the score, fetch the current listing and check its event id
   is the one the circle reviewed. `fetchAddressableEventFromRelay()` returns
   the newest revision a relay sends for the address. Check its signature with
   `verifySignedEvent()` before comparing ids.
5. Show the score beside the listing, and keep escrow and the market's dispute
   process for the trade itself.

## Worked example

<!-- use-case-example: classified-listing-review -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30384, with `d` and `a` equal to the listing address, which starts with
  `30402:`, or `30018:` for a NIP-15 product. Pin it as `expectedSubject`.
- The circle is accepted for listing review, and `proof.distinctSigners` meets
  the threshold. Per-circle keys hide whose key is whose, so keeping a seller
  out of the circle that reviews their listing rests on the curator.
- The current listing is the revision the circle reviewed.
- The assertion came from the publisher named in `acceptedPublishers`, the
  aggregate is the median the profile pins, and the assertion is fresh under
  the deployment policy's window.

## What this proves

- Distinct members of the accepted circle scored the same listing address.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds the score to kind 30384 and the `a` subject hint.

## What not to claim

- Do not claim the item or service exists, matches the listing, or will be
  delivered. The proof carries the reviewers' consensus about the listing.
- Do not claim each score is hidden. Every contributed value is public, and a
  distinctive one can point to its author in a small ring, so score in coarse
  steps where that matters.
- Do not claim the score covers a later revision of the listing, or the
  seller's other listings.
- Do not claim the score is about the seller. Score the seller separately when
  that matters.
- Do not claim nobody can learn who scored. The ring lists every member, so a
  score from every member shows that each took part, and a collector that
  knows who sent each score knows who gave it.

## Failure handling

- Reject events about another address, unknown circles, stale scores, and
  scores for a revision that is no longer current.
- Show a changed or unscored listing as unreviewed, and leave the choice to the
  buyer.
- Publish a new score when a review changes, for example after a dispute shows
  the listing misdescribed what was offered.
- Show disagreement between review circles as disagreement.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| The listing can change after the review. | Record the reviewed event id, check it before acting, and review again on change. |
| The proof does not inspect what is offered. | Review under a published checklist, and keep escrow, payment after delivery, and dispute handling for the trade. |
| A circle of one listing's buyers publishes who bought, and the seller knows whom it dealt with. | Curate reviewers who check many listings, such as market moderators. |
| A score from every member shows who took part, and a collector can see who sent each score. | Keep the ring well above the threshold, and collect scores over a channel that does not show the sender. |
| A low score names a seller and their listing. | Keep the evidence behind each score in the market's dispute process, give the seller a route to answer it, and publish a new score when the review changes. |
| The address format accepts an address of any kind. | Pin the exact listing address as the expected subject. |
| A proof does not say which profile it was made for. | Give the reviewer circle member keys that no other circle uses, and name its publisher in `acceptedPublishers`. |

## Policy choices

- What does `rank` measure, and which checklist do reviewers follow?
- Which listings does the circle cover: NIP-99 listings, NIP-15 products, or
  both?
- How long does a score stand, and does it end with the listing?
- Does an edited listing lose its score at once?
