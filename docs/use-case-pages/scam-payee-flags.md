# Scam payee flags

Use this when member firms or traders want to warn each other about a
Lightning address that was used to take money in a scam, without each of them
saying in public that they were targeted. A wallet or a payment desk checks the
count before paying. The proof shows how many members flagged the address, and
it hides which ones only while the ring is well above that count and the
collector cannot see who sent each flag.

## Fit

- Status: supported today, for Lightning addresses.
- NIP-85 kind: 30385 identifier assertion.
- Subject: the Lightning address as an LNURLp subject, for example
  `lnurlp:refunds@payouts.example`.
- Canonical helper: `canonicalLnurlpSubject`.
- Helpers: `contributeIdentifierAssertion`, then
  `aggregateIdentifierContributions` with `{ aggregate: 'sum' }`.
- Proof version: v2.
- Metric: `reaction_cnt` as a flag. A member who flags the address contributes
  exactly 1, so the published value is the number of flags and equals
  `distinctSigners`. `rank` would read the wrong way round: a client that reads
  `rank` as trust would take more flags as a better score. Refuse a contribution
  that carries any other metric when collecting. The profile verifier refuses an
  assertion that holds one, as it refuses any signed metric the profile does not
  list unless the deployment policy names it in `metricPolicies`.

The `k` value is `9734`, NIP-57's kind for a zap request, the event a Nostr
client signs to pay a Lightning address. Here it is a nostr-veil profile
namespace, not a NIP-73 type: NIP-73 has no type for a Lightning address.
[NIP-05, domain, and service-provider trust](./nip05-domain-service-provider-trust.md)
scores the same `lnurlp:` subjects under `0`. Proof v2 binds `k`, so a flag
does not verify as a provider score, and a provider score does not verify as a
flag.

This profile flags a payee. It is not a score for coins, transactions, or
on-chain addresses, and it does not follow funds from one address to the next.
An on-chain address should be used once, so a flag on one says little about
the next payment. For a seller's standing in one marketplace, use
[vendor and marketplace signals](./vendor-marketplace-signals.md).

## Subject design

- Canonicalise the address with `canonicalLnurlpSubject` before anyone signs.
  It trims the address, drops an `lnurlp:` prefix, and writes the domain in
  lower case without a trailing dot, with a name in another script in its
  `xn--` form, so `refunds@Bücher.example` gives
  `lnurlp:refunds@xn--bcher-kva.example`, but keeps the name before the `@` as
  given. Agree to write the name in lower case: `Refunds@` and `refunds@` are
  two subjects, and flags on one never count towards the other.
- One subject per address. The same holder at another address is another
  subject.
- Keep the details of the scam out of the assertion. They belong in the review
  that follows, and they can show who flagged.
- An address can change hands, and its domain can change owner. A flag is
  about the address as members saw it used, not about whoever holds it later.

## What to publish

- Nothing until the count reaches the threshold. The collector holds the flags
  it receives.
- Then a kind 30385 assertion from `aggregateIdentifierContributions`, with the
  canonical address in `d`, `9734` in `k`, `veil-agg` set to `sum`, and
  `reaction_cnt` equal to the number of flags.
- Publish it where the members' wallets and payment desks read it, under the
  collector's own key, with a NIP-40 `expiration` set shortly after its next
  publication is due. Where the deployment cannot run an appeal, keep it off
  public relays.
- Name the collector in `acceptedPublishers`. The circle does not sign the
  `expiration`, so without that anyone could strip it and sign the flag again
  under their own key.
- The profile's freshness window is five minutes (`maxAgeSeconds: 300`), so a
  flag goes stale five minutes after its `created_at`. The collector publishes it
  again while it stands, or a wallet that should keep warning between
  publications passes a longer `maxAgeSeconds`.

## Implementation recipe

1. Admit member firms or traders into a circle with per-circle keys, keep the
   ring well above the threshold, publish what counts as a scam attempt, and
   name the collector and the appeal route.
2. A member who saw the address used to take money in a scam contributes
   `{ reaction_cnt: 1 }` and sends it over a channel that does not show the
   collector who sent it. The evidence goes to the review separately.
3. When enough distinct members have flagged the address, the collector
   aggregates the flags with `{ aggregate: 'sum' }` and contribution bounds of
   exactly 1, and publishes.
4. Before paying, a wallet builds the subject from the address it is about to
   pay, verifies the assertion against it with `verifyUseCaseProfile`, and
   warns the payer or holds the payment.

## Worked example

<!-- use-case-example: scam-payee-flags -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, `d` equal to the canonical address about to be paid, and `k`
  equal to `9734`.
- `veil-agg` is `sum`, every flag is exactly 1, and `reaction_cnt` matches the
  recomputed sum.
- The ring is the accepted circle and the count meets the threshold.
- The assertion came from the collector's key and has not expired.
- The address still resolves over HTTPS to an LNURLp endpoint at the time of
  payment. The flag does not replace that check.

## What a surfaced flag proves

- At least the threshold of distinct members each flagged that address, each
  counted once.
- The published count matches the signed flags.
- Proof v2 binds each flag to kind 30385, the `9734` namespace, and the
  address.

It does not show the address took money in a scam, who holds it now, or that a
payment to it will be lost. The count is a floor, not a total: a publisher can
leave flags out.

## What not to claim

- Do not claim whoever holds the address is a fraudster. The proof counts flags.
- Do not claim an address with no flags is safe to pay. A member who saw
  nothing does not sign, and flags below the threshold are never published.
- Do not claim the flags are independent. Members can coordinate, and the
  collector sees each flag before the count is published.
- Do not claim the proof hides who flagged when the count equals the size of
  the ring. Then every member flagged the address.
- Do not claim the collector cannot know who flagged. A collector that can see
  who sends each flag knows who signed it.
- Do not claim the member who raised a flag can withdraw it, or that anyone can
  find who raised it from the proof. Only whoever holds a member's key can find
  that member's flags, and a member who raised none can be pressed to show it.

## Brigading inside the circle

As few members as the threshold can flag a rival's address, or a counterparty
in a dispute, and the proof cannot tell. Key images stop a member flagging the
same address twice, not a member flagging many addresses. Keep members with a
stake in a payee out of the circle, set the threshold against the size of the
circle, and have a reviewer check the evidence before a flag holds payments for
long.

## Appeal

Whoever holds the address, and the operator of its domain, need a published
route to contest a flag. The proof cannot be opened, so the review weighs the
evidence the members gave, not their names. If the flag is withdrawn, the
collector stops republishing it and sends a NIP-09 deletion request. A
deployment that names the collector in `acceptedPublishers` refuses the old
flag from anyone else, but a copy the collector published still verifies until
the freshness window the wallet uses has passed. To bound that, the collector
sets each publication's `expiration` shortly after its next publication is due:
the profile verifier checks the expiration whatever its window.

## Failure handling

- Reject an assertion about another address, under another `k`, from an
  unknown circle, below the threshold, or with an aggregate other than `sum`.
- Warn the payer or hold the payment, rather than block it outright, until the
  review has confirmed the flag.
- Review a flag when the domain of the address changes owner.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A flag names a payee, who may be a person, and can be wrong. | Publish an appeal route, decide appeals on evidence, and keep counts off public relays where the deployment cannot run that process. |
| A look-alike domain imitates a flagged address, or a flagged address moves. | Canonicalise with `canonicalLnurlpSubject`, pin the exact subject, resolve the address over HTTPS at the time of payment, and watch for changes of domain ownership. |
| Evidence sent with a flag can show who flagged. | Send evidence to the review separately, and only what the review needs. |
| The collector sees each flag before the count surfaces, and a collector that sees who sends a flag knows who signed it. | Choose a collector the circle trusts, collect over a channel that does not show who sent each flag, keep no record of senders, and publish nothing below the threshold. |
| A count equal to the size of the ring shows that every member flagged the address. | Keep the ring well above the threshold. |
| An old flag outlives the scam, or an appeal. | Name the collector in `acceptedPublishers`, and set each publication's NIP-40 `expiration` shortly after the next is due, so a flag the collector stops publishing lapses whatever window a wallet uses. |
| A flag goes stale five minutes after its `created_at`. | Publish it again while it stands, or pass a longer `maxAgeSeconds`. |

## Policy choices

- What counts as a scam attempt, and what evidence must a member keep?
- How many flags trigger a warning, and how many a hold?
- Who hears an appeal, and how fast?
- How long does a flag stay fresh, and when does it expire?
