# Anonymous advisory voting

A committee signs a motion, collects one anonymous ballot per enrolled key
and publishes a verifiable count after the vote closes. The worked example
records two ayes and one no from a circle of six.

## Fit

- Use this flow for voluntary binary advisory votes. Each ballot is an aye (`rank: 1`) or a no (`rank: 0`). A member who submits neither is counted under `notVoting`.
- The organiser signs a [NIP-78 app motion](https://nips.nostr.com/78) for one fixed, unscoped electorate of up to 100 keys. Set quorum to the minimum turnout the group agreed to require.
- The final assertion is a kind 30383 proof v2 `sum` about the motion's exact event id. For an approval-only petition, use the [petitions and open letters profile](./petitions-open-letters.md).

## Subject design

`buildAdvisoryMotion()` creates a kind 30078 event. Its `content` holds the
question and `created_at` opens voting. The organiser's signature covers
these tags.

| Tag | Value |
| --- | --- |
| `d` | `nostr-veil:advisory-motion:<roundId>` |
| `circle` | The electorate's `circleId` |
| `quorum` | Minimum turnout as a decimal integer |
| `endsAt` | Exclusive closing time in Unix seconds |

Choose a unique round id of up to 64 lowercase letters, digits, dots,
underscores or hyphens, starting with a letter or digit. Distribute the
signed motion and the approved roster through the group's app. Pin the exact
motion id for collection and verification. A correction or repeat vote gets
a fresh motion and round id.

## What to publish

- Give eligible members the signed motion and approved ring. Send individual contributions to the collector over the group's chosen transport.
- Publish the organiser-signed tally after closing. It carries the ring, the sum of the aye ballots and each included anonymous contribution. Retain its exact event id and the signed motion for later verification.
- The relay smoke test publishes the synthetic tally. The signed motion and the ballot store are exercised locally.

## Worked example

<!-- use-case-example: anonymous-group-decisions -->

## Deployment recipe

Open the pinned motion with `createAdvisoryVote(motion, circle, organiserPubkey)`.
Have each voter create a proof v2 contribution with `contributeEventAssertion()`
over `vote.motionId`, then send it to the collector. `acceptBallot()` verifies
the contribution and voting window before calling `recordBallot`.

In a production collector, record accepted ballots in shared storage with
one unique key per `(motionId, keyImage)`. Check the collector's clock against
the exclusive deadline and insert the ballot in one transaction. Return `true`
only after the insert commits. The first committed ballot for a key image
counts. The example uses an in-memory store for the same first-in rule.

After closing, take a consistent snapshot of the accepted records. Use
`buildTally()` to validate and aggregate it, then sign the event with the
organiser key. Verify the signed tally with `verifyTally()` before acting on
its outcome. A tie has no majority. The app decides what to do with the
advisory result.

## What to verify

- Authenticate the organiser's motion and match its electorate, quorum and closing time. Use the collector's receipt time for each ballot.
- Check the exact subject, proof v2, one `0` or `1` from each signer, distinct key images, `sum` and quorum.
- Check the signed organiser is the tally publisher and its `created_at` is at or after closing. Ayes are the sum, noes are turnout minus ayes, and `notVoting` is roster size minus turnout.

## What not to claim

The proof covers the ballots included in the tally. The organiser's collection
process establishes when ballots arrived and which submissions were included.
Ballot values and the ring are public. A voter can demonstrate how they voted,
and collection metadata or knowledge about a small circle can reveal a signer.
Votes that require receipt-freeness need a protocol designed for it.

Each ballot includes one response per ring member. Measure the signed event
against the relay's size limit when choosing the electorate and expected turnout.

## Failure handling

Refuse an invalid, early or late ballot before writing it. The store must also
refuse a repeated key image or a write after closing. Withhold a tally when
quorum fails or the stored ballots include duplicates, another motion's
contributions or any receipts outside the voting window. A failed tally
verification yields no advisory result.
