# Lightning service providers and wallet back ends

Use this when customers or node operators want to score a Lightning service
provider (LSP) or a hosted wallet back end, such as a Nostr Wallet Connect
service, without any of them publishing which provider they depend on.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion.
- Subject examples: `service:nwc:wallet.example.com`,
  `service:lsp:lsp.example.com`.
- Canonical helper: `canonicalServiceSubject`.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Useful metrics: `rank`.

The `k` value is `13194`, the kind a NIP-47 wallet service publishes to
describe itself. It names the wallet half of this profile, and LSP subjects
share it. Like `10002` in [relay and service reputation](./relay-service-reputation.md),
it is a nostr-veil profile namespace, not a NIP-73 type. Proof v2 binds it, so
a provider score does not verify under a profile with another namespace.

This is not [NIP-05, domain, and service-provider trust](./nip05-domain-service-provider-trust.md),
which scores identifiers such as a NIP-05 name, a domain, or a Lightning
address, for identity and domain control. This profile scores how a provider
runs the service you route payments through or keep funds with: payments,
channels, fees, withdrawals, and uptime. Score a Lightning address there and
the provider behind it here.

## Subject design

- Use kind 30385: a provider is reached by host or URL, not through a stable
  Nostr key. A NIP-47 connection names a wallet service key that should be
  unique per connection, so that key does not identify the provider.
- Canonicalise with `canonicalServiceSubject(serviceClass, hostOrUrl)`, one
  class per kind of service: for example `nwc` for a wallet back end and `lsp`
  for a Lightning service provider. One domain can run both, and each gets its
  own subject.
- Write each service the same way every time: `lsp.example.com` and
  `https://lsp.example.com` are different subjects.
- A connection string names no provider. Look the score up where the user
  chooses a provider, or where the client already knows which provider it is,
  not from the connection string alone.
- The service class is a convention of the circle's policy. The profile
  accepts a `service:` subject of any class, so the verifier pins the exact
  subject.

## What to publish

- A kind 30385 assertion created with `aggregateIdentifierContributions`, with
  the canonical provider subject in `d` and `13194` in `k`.
- A `rank` whose meaning is stated before anyone scores: for example, payments
  that succeed, channels opened as paid for, fees as quoted, and withdrawals
  honoured.
- Proof v2 tags, the accepted circle policy, the threshold, a short expiry,
  and downgrade assertions after failures.
- No balances, channel sizes, invoices, or node details. Each contributed value
  is public, so contribute one coarse score.

## Implementation recipe

1. Curate a circle that scores several providers. The ring is public, so a
   circle of one provider's customers would publish who they are.
2. Canonicalise each provider subject with `canonicalServiceSubject`, one
   service class per subject.
3. Define what `rank` measures before anyone scores.
4. Members contribute with `contributeIdentifierAssertion` under the `13194`
   namespace, and the assertion is aggregated with proof v2.
5. The wallet or client verifies the subject, namespace, circle, threshold,
   and freshness, and keeps balance caps and live payment checks whatever the
   score.

## Worked example

<!-- use-case-example: lightning-service-providers-wallet-backends -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the canonical subject of the provider being
  chosen, and `k` equal to `13194`. Pin the subject as `expectedSubject`: the
  profile's format check accepts any `service:` subject.
- The circle is accepted for provider review, and `proof.distinctSigners`
  meets the threshold.
- The aggregate is the median the profile pins.
- The assertion is fresh, and no later downgrade replaces it.

## What this proves

- Distinct members of the accepted circle scored the same canonical provider
  subject.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds the score to kind 30385, the provider subject, and the
  `13194` namespace.

## What not to claim

- Do not claim the next payment will succeed, or that funds the provider holds
  are safe.
- Do not claim the score identifies the provider behind a wallet connection.
- Do not claim a score for one service class covers another service on the
  same domain.

## Failure handling

- Reject unexpected provider subjects, wrong namespaces, unknown circles, and
  stale scores.
- Warn on failed payments or withdrawals whatever the score says, and publish
  a downgrade.
- Review a provider again when it changes hands, terms, or fees.
- Fall back to small balances and a warning when no accepted circle has scored
  the provider.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score is not a live check. | Pair it with payment probes, balance caps, fee checks at the time of payment, and expiry. |
| The ring is public. | Curate a circle that scores many providers, so membership does not show which provider a member uses. |
| One domain can run several Lightning services. | Use one canonical subject per service class, and pin the exact subject as the expected subject. |
| A connection string names no provider. | Look scores up where the provider is chosen, not from the connection string. |

## Policy choices

- Which services does the circle score: LSPs, hosted wallets, or both?
- What does `rank` measure?
- How short is the expiry?
- What balance cap applies to a provider with a low score, or none?
