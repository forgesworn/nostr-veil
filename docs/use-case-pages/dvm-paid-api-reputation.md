# DVMs and paid APIs

Use this when the paying customers of a Nostr service, such as a NIP-90 data
vending machine (DVM) or a paid API with a Nostr service key, want to score it
without the provider learning which customer gave which score.

## Fit

- Status: supported today.
- NIP-85 kind: 30382 user assertion.
- Subject: the service's pubkey in `d` and `p`. For a DVM, that is the key that
  signs its job results.
- Canonical helper: `canonicalPubkeySubject`.
- Helpers: `contributeAssertion`, `aggregateContributions`.
- Proof version: v2.
- Useful metrics: `rank`.

The pubkey route covers a paid API only when it acts under a Nostr key that
customers can check, for example one that announces the service or signs its
responses. An API known only by its URL is a service subject: score it with
[relay and service reputation](./relay-service-reputation.md) instead.

This is not [AI agent trust and vouching](./ai-agent-trust.md). There, a
curated circle vouches that an agent's key is legitimately operated, before the
agent is let in. Here, customers score a service they paid, on whether it
delivered. Both are kind 30382 events about a pubkey, and nothing in the event
says which question was asked. The accepted circle does.

## Subject design

- Use kind 30382: the service acts under a Nostr key. A DVM signs its job
  results with it, and customers can address job requests to it.
- Canonicalise the key with `canonicalPubkeySubject`, and put it in both `d`
  and `p`.
- Keep one assertion per service key. A score covers every job kind the key
  serves. Where quality differs by job kind, say which job kinds the circle
  scored, or ask operators to run separate keys.
- If the service key is a member of the circle, one valid signature may be its
  own. The profile verifier sets one signature aside before comparing against
  the threshold.

## What to publish

- A kind 30382 assertion created with `aggregateContributions`, about the
  service pubkey.
- A `rank` whose meaning is stated before anyone scores: for example, whether
  paid jobs were delivered, correct, on time, and at the quoted price.
- Proof v2 tags, the circle's admission rule, the threshold, an expiry, and a
  re-review policy.
- Customer scores under a publisher key used for nothing else. A NIP-85
  assertion is addressed by its kind, its publisher, and its `d` tag, so one
  publisher's customer score and agent vouch for the same key replace one
  another on relays.
- No job inputs, results, invoices, or amounts in the assertion.

## Implementation recipe

1. Curate customers of a service class, such as people who pay for translation
   or transcription jobs, who score several providers. The ring is public, so a
   circle of one provider's customers would publish who they are.
2. Define what `rank` measures before anyone scores.
3. Members contribute with `contributeAssertion`, and the assertion is
   aggregated with `aggregateContributions` and proof v2.
4. The client verifies the subject, circle, threshold, and freshness, then
   uses the score to choose a provider or to warn before paying.
5. Score again after failed deliveries, wrong results, price changes, or a
   change of operator.

## Worked example

<!-- use-case-example: dvm-paid-api-reputation -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30382, with `d` and `p` equal to the service key the client is about to
  send a job or a payment to.
- The circle is accepted as a customer circle for this service class. A circle
  accepted for agent vouches or moderation does not count: its events have the
  same shape.
- `proof.subjectInRing` is false, or compare `proof.independentSigners`
  against the threshold.
- The aggregate is the median the profile pins, and the assertion is fresh.

## What this proves

- Distinct members of the accepted customer circle scored the same service
  pubkey.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds the score to kind 30382 and the `p` subject hint.

## What not to claim

- Do not claim the service will deliver the next job, return a correct result,
  or charge what it quotes.
- Do not claim the score answers a question the circle was not asked. Agent
  vouches and user reputation use the same kind of event.
- Do not claim customers' use of the service is hidden. NIP-90 job requests are
  signed by the customer, and job results tag the customer's key. The ring
  hides which customer gave which score.
- Do not claim the score covers an API known only by its URL, or another key
  the same operator runs.

## Failure handling

- Reject events about another key, unknown circles, proofs below the
  threshold, and stale scores.
- Fall back to small jobs, payment after delivery, or a spend cap when no
  accepted circle has scored the service.
- Publish a downgrade after failed deliveries or a change of operator, and
  score a new key afresh.
- Show disagreement between customer circles rather than averaging it away.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| Customer scores, agent vouches, and user reputation share one event shape. | Accept circles by purpose, give each circle member keys that no other circle uses, and name each purpose's own publisher key in `acceptedPublishers`. |
| The ring is public. | Curate customers of a service class who score several providers, so membership does not show who buys from whom. |
| Use of a NIP-90 service is often public already. | Rely on the ring only to hide who scored. Where use itself is sensitive, keep job requests and payment off the customer's main key. |
| Quality can differ by job kind behind one key. | Say which job kinds the circle scored, and ask operators to run separate keys. |

## Policy choices

- Which service class does the circle cover?
- What does `rank` measure: delivery, correctness, speed, or price honesty?
- How long does a score last, and what triggers a new one?
- Does the client pay before or after delivery when a service scores low?
