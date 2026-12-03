# Ecash mint reliability

Use this when a wallet or community wants a score for a Cashu ecash mint from a
circle of mint users or auditors, without any of them publishing which mint
they use.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion.
- Subject: the mint URL as a service subject, for example
  `service:cashu-mint:https://mint.example.com`.
- Canonical helper: `canonicalServiceSubject`.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Useful metrics: `rank`.

The `k` value is `38172`, NIP-87's kind for a Cashu mint announcement. A NIP-87
recommendation of a Cashu mint (kind 38000) carries the same value in its own
`k` tag. Here it is a nostr-veil profile namespace, not a NIP-73 type: NIP-73
has no type for mints. Proof v2 binds it, so a mint score does not verify under
a profile with another namespace, and a score made under another namespace does
not verify here.

A NIP-87 recommendation is signed by the person who recommends the mint, so it
tells everyone which mint they use. This profile is the circle's version: a
verifier learns that a threshold of the circle scored the mint, and not which
members did unless every member did.

This profile covers Cashu mints, which wallets reach at a URL. A Fedimint
federation is identified by its federation id and invite codes rather than a
URL, so it needs a subject convention and a profile of its own.

## Subject design

- Use kind 30385: a Cashu mint is reached at a URL, not through a Nostr key.
- Canonicalise the mint URL with `canonicalServiceSubject('cashu-mint', url)`
  before anyone signs. It lower-cases the scheme and host, drops the query, the
  fragment, and the slashes the path ends in, keeps any path, and refuses a
  URL that carries a username or password. Give the URL with its scheme, as
  `https://mint.example.com`: the bare host is another subject.
- Use one subject per mint URL. A mint reachable at two URLs is two subjects
  unless the circle agrees which one is canonical.
- The `cashu-mint` class is this page's convention. The profile accepts a
  `service:` subject of any class, so the verifier pins the exact subject.
- Note the pubkey the mint reports at `/v1/info` when it is reviewed. If it
  changes, review the mint again before relying on the old score.

## What to publish

- A kind 30385 assertion created with `aggregateIdentifierContributions`, with
  the canonical mint subject in `d` and `38172` in `k`.
- A `rank` whose meaning is stated before anyone scores: for example,
  confidence that the mint honours redemptions, based on members' own use or
  audits.
- Proof v2 tags, the accepted circle policy, the threshold, a short expiry,
  and a downgrade assertion when redemptions fail.
- No balances, amounts, or transaction details. Each contributed value is
  public, so contribute one coarse score.

## Implementation recipe

1. Curate one circle that scores many mints. The ring is public, so a circle of
   one mint's users would publish who they are.
2. Publish the curator's rule for who counts as a user or auditor. The proof
   cannot show that members hold funds at a mint.
3. Canonicalise the mint URL with `canonicalServiceSubject` and define what
   `rank` measures: redemption reliability, uptime, fee honesty, or operator
   conduct, as one documented meaning.
4. Members contribute with `contributeIdentifierAssertion` under the `38172`
   namespace, and the assertion is aggregated with proof v2.
5. The wallet verifies the subject, namespace, circle, threshold, and
   freshness, then checks the mint answers before sending it funds.

## Worked example

<!-- use-case-example: ecash-mint-reliability -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the canonical subject of the mint the wallet
  is about to use, and `k` equal to `38172`. Pin the subject as
  `expectedSubject`: the profile's format check accepts any `service:` subject.
- The circle is accepted for mint review, and `proof.distinctSigners` meets
  the threshold.
- The aggregate is the median the profile pins.
- The assertion is fresh, and no later downgrade replaces it.

## What this proves

- Distinct members of the accepted circle scored the same canonical mint
  subject.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds the score to kind 30385, the mint subject, and the `38172`
  namespace.

## What not to claim

- Do not claim the mint is solvent, holds the bitcoin behind its ecash, or will
  honour the next redemption. A score is the circle's view of the mint's past.
- Do not claim the circle's members hold funds at the mint. The proof shows
  they are in the circle. Who counts as a user is the curator's rule.
- Do not claim a score follows a mint to a new URL, or covers a look-alike URL.

## Failure handling

- Reject non-canonical or unexpected mint subjects, wrong namespaces, unknown
  circles, and stale scores.
- Warn the user when the mint does not answer or a redemption fails, whatever
  the score says, and publish a downgrade.
- Review a mint again when its URL, its operator, or the pubkey it reports
  changes.
- Fall back to small amounts and a warning when no accepted circle has scored
  the mint.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score is not a solvency check. | Keep balances small, check the mint live before each deposit, and spread funds across mints. |
| Who counts as a user is a curation question. | Publish the admission rule, and accept only circles whose curator you trust for it. |
| The ring is public. | Curate a circle that scores many mints, so membership does not show which mint a member uses. |
| The profile accepts a `service:` subject of any class. | Pin the exact canonical mint subject as the expected subject. |

## Policy choices

- Who may join the circle: users, auditors, or both?
- What does `rank` measure?
- How short is the expiry?
- How does the circle report a failed redemption?
