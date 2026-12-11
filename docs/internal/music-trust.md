# Verifiable music demand and DJ airplay

Pilot independent DJ airplay first. An artist can share a curator’s receipt with a promoter, who can verify the count without asking for DJs’ identities. Start gig demand with a private poll. Add Veil if a venue wants to verify the result before booking. Reuse existing listening, sharing and creator surfaces for both.

## Gig demand without a mailing list

Ask a fan club or local scene about one act, town, date window and price band. Sign a fresh statement for every change. A curator who knows the community can enrol one round key per eligible fan without passing contact details to the artist or venue. Share the decision through the original channel and send the gig link once booked. Keep sign-in, watch or chat activity, check-ins and tipping out of eligibility and proofs.

The receipt can say “Five enrolled fan keys expressed interest in this offer.” Ticket intent, likely turnout and market size require separate evidence. The same fan can support competing dates, so report them separately. If the organiser alone needs a count, use a private aggregate poll with one invitation per eligible member. Veil earns its place when the venue wants independent verification and fans want to keep their choices private. For a yes-or-no question, [the advisory voting helper](../../src/profiles/voting.ts#L151) works with an atomic, timed ballot store. A positive-only count gives no measure of rejection.

## Independent DJ airplay

Ask enrolled DJs to attest that they played a specific recording in an eligible set during one named week. Put the exact master or mix digest, time window, eligible set types and claim wording in a signed statement. For the first round use one already released, cleared track. Exclude the release team, paid placement and shared operator accounts. Define eligibility before issuing keys and enrol at most one round key per DJ or operator. The artist can share one receipt alongside the release. The verifier pins the statement, curator’s circle and trusted publisher. Keep set logs, venue names, precise play times and audio clips out of the proof. A trusted reviewer can sample corroboration with the DJ’s consent, then report coverage separately.

“Three enrolled DJ keys attested to playing this version during the stated week” is the defensible claim. The signature establishes a statement by an enrolled key. It cannot establish that a track was audible, where it played, audience size, royalty entitlement or the independence of whoever controlled the keys. A signed set list or station log is simpler when named attribution and reliable play records are available. Veil fits where independent parties want to verify a count and naming individual DJs would discourage reporting.

## Shared controls

Use an unscoped circle and fresh random keys per round. Reject any `veil-scope` tag in this pilot because the circle ID alone leaves the scope unspecified. Bind each v2 event assertion to the signed statement ID, require a `sum` of mandatory `rank: 1` contributions, and pin the kind, subject, circle, publisher and minimum count. Verification covers the included contributions. The collector controls submission deadlines and can omit a submission.

If several clubs must combine results, agree one shared scope and one proposal in advance. Enrol each overlapping member with the same key for that offer. Check the agreed scope and each club's appointed publisher when reading the proofs. Federation deduplicates that signing key within the common scope, kind and subject. Someone admitted with two keys still counts twice. A repeated key image exposes participation in both clubs and can identify a signer in a small intersection. [Typed contributions](../../src/proof/contribute.ts#L467) · [aggregation](../../src/proof/aggregate.ts#L612) · [issuer policy](../../src/profiles/policy.ts#L552) · [federation](../../src/proof/federate.ts#L20)

Collect locally during the rehearsal. A later pilot needs delivery without account identifiers, payment references, tracking links or per-submission telemetry. The collector and transport can still see sender metadata and timing. Publish once at close and share only with the intended recipient initially. The proof exposes roster keys, values and key images to that recipient. A narrow roster, outside knowledge or full participation can reveal who contributed. Keep identity-to-key enrolment with the curator and agree a short deletion window for collection metadata. [Privacy boundary](../../README.md#threat-model)

## Where existing tools fit better

| Use | Practical first step |
| --- | --- |
| Venue delivery | Use signed handover, soundcheck and delivery records for a specific gig. Veil could later count independent confirmations of recurring failures across many gigs, where reporting together protects individual crew members. |
| Promoter payment experiences | Use settlement evidence and private reconciliation for an owed fee or share. Consider a coarse survey across a broad roster of paid acts only if people with verified experience can participate without revealing the transaction. A score cannot settle or adjudicate an obligation. |
| Fan commissioning | Put a private poll ahead of budgeting. Use ordinary payment and contractual records if the artist offers a funded commission, with clear settlement and refund terms. Never count a vote as funds raised. |
| Independent prerelease review | Start with confidential listening and a private structured review. Use Veil when a second party must verify a panel’s collective assessment. Bind a coarse rubric to one master digest, distribute audio separately under access control and keep comments private. |

## Smallest pilot and decision

Run one track and one week with eight eligible DJs, and one specific gig offer with eight eligible fans as a private-poll comparison. For the local proof rehearsal, require three eligible signatures per statement. Have a second person verify offline and reject duplicates, unaccepted circles, wrong publishers, changed questions or masters, and out-of-window submissions at collection. Ask one promoter which action the receipt changed and check participant understanding of the claim and privacy limits. Stop if independent verification changes no decision, corroboration of sampled airplay fails, the curator cannot enforce one key per eligible participant, or the proof or collection path lets the intended recipient infer who answered.
