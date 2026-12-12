# nostr-veil use-case delivery roadmap

Internal planning note · 12 December 2026 · Veil 0.70.1 · original inventory at `64ff4287bf99`

**First find out if people who stay silent in a poll will privately request a recap. Then see whether a second organisation will act on a result it can check for itself.** The first test is ready in a local KithMoot branch. The second needs two willing decision-makers and can start with two chapters of a co-operative. Neither requires new cryptography.

The strongest reason to use Veil is a specific tension. Someone needs to count distinct eligible voices, those people have a reason to avoid public attribution, and a reader needs to check the result without taking the organiser's word for it. When a familiar private poll or a signed record already satisfies everyone, use it.

| Start here | What to look for |
| --- | --- |
| [Offline explorer](../../release/roadmap-20261211/nostr-veil-roadmap.html) | Download the 11 December snapshot and open it in a browser. Keep the repository layout for source links. |
| [The next decisions](#delivery-sequence) | Which pilots to run, what depends on them and when to stop |
| [75 supported profiles](./use-case-delivery-register.md) | One next decision, delivery task and failure test per worked page |
| [81 applications and open questions](./use-case-opportunities.md) | New products, neglected contexts, harder protocols and deliberate exclusions |
| [Engineering backlog](#engineering-backlog) | What each host needs to build, which libraries to use and when to share code |
| [Research and exclusions](#research-and-exclusions) | Which guarantees need different methods and which uses to decline |
| [13 underlying patterns](./use-case-catalogue.md#patterns) | How subjects, metrics, scopes, rosters and distribution combine |
| [Application trials](./application-trials.md) | Eight synthetic tests, proof sizes, companion libraries and their limits |
| [Evidence and milestones](#milestone-ledger) | Which results are already backed by records, and where evidence ends |
| [Promotion gates](#promotion-gates) | What an implementation has to demonstrate before a public claim |

The two registers overlap in mechanism. For example, the recap, airplay and field proposals can all use the same statement profile. The stages below are proposed priorities, with no assumed partners, delivery dates or commitments to run services.

| Register | Test | Compare | Partner | Research | Hold | Avoid | Entries |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| [Supported profiles](./use-case-delivery-register.md) | 8 | 25 | 23 | 0 | 19 | 0 | 75 |
| [Applications and open questions](./use-case-opportunities.md) | 5 | 28 | 19 | 10 | 11 | 8 | 81 |

Of the five application tests, start with the two that need only local software and willing participants. Use the other three to learn whether a promoter, a press pool or a field coordinator would act on the result. The eight profile tests support those experiments or exercise existing integrations.

## Delivery sequence

| Order | Decision and lead | First deliverable | Dependency and exit |
| --- | --- | --- | --- |
| 1 · Now | KithMoot facilitator and web maintainer decide whether a collective request helps. | Two opt-in comparisons using the existing local web pilot, a normal poll and a direct request. | Start with synthetic keys. Continue only if participants understand the disclosure and someone finds the request easier. No mobile milestone dependency. |
| 2 · Next | Two chapter secretaries decide whether to schedule one shared workshop. | A local verifier showing the result for each chapter, with a deliberate missing-chapter fixture. | Agree rosters, publishers and thresholds. If two signed letters suffice, keep the example and stop the product work. |
| 3 · Next if a recipient wants it | A curator and a promoter decide whether to use a DJ airplay receipt. | A portable, time-bounded result for one recording and an independent offline check. | Confirm the promoter's decision criteria before collecting anything. Require a reason to prefer it to existing station logs. |
| 4 · In parallel with a willing host | A membership operator and a publisher test private admission to a press preview. | A local admission and revocation exercise with two synthetic editions. | Use an independent operator and a disposable audience. Try ordinary access links first. Do not ship content access until the handoff and rotation tests pass. |
| 5 · After reconciliation works | A maintainer and an independent coordinator assess one hardware and build combination. | A complete run register plus a separate aggregate of matching passes. | Reconcile missing and negative outcomes. Keep the maintainer's release gate independent. Defer physical work until a real test owner is available. |
| Ongoing | Veil maintainers improve existing integrations. | Exercise release, list and provider decisions against changed inputs. Maintain the admission and credential references. | Prefer gaps exposed by real consumers. Keep changes compatible and requalify the affected paths. |

**If working alone**, prepare the first comparison and run the [chapter demonstration](../../examples/workshop/README.md) with synthetic keys. The next build depends on a recipient willing to use the result. The order favours reversible decisions with a clear test and an alternative. A DJ receipt tests a different audience and a longer lifecycle. A press room adds a key-distribution dependency. Field acceptance is last because one omitted failure can reverse the decision.

### What each stage means

| Register stage | What to do | What moves it forward |
| --- | --- | --- |
| Test | Run one bounded comparison or integration check from this plan. | A repeatable result and a user who can explain the decision and limits. |
| Compare | Show the same decision using the simplest alternative first. | A recipient needs independent verification or a member would otherwise decline to participate. |
| Partner | Specify who controls eligibility, the external evidence and the response. | A willing custodian can run a private trial and handle disputes or withdrawal. |
| Hold | Keep live data and affected people out of the experiment. | An independent review resolves the disclosure, coercion, consent or accountability concern. |
| Research | State the missing property and a way to refute it using fixtures. | A separate design, review and implementation demonstrate that property. |
| Avoid | Route the job to a more appropriate system. | Reconsider only if the required decision or assumptions change. |

## Pilot briefs

### 1. Ask for a written recap without being first

**Decision.** Would the chair get requests they would otherwise miss, without mistaking a count for permission to record? Use the [collective action brief](./collective-action.md#local-kithmoot-pilot). In the local web pilot, three of eight enrolled keys within five minutes unlock a verified prompt. The keeper can be one of the three. There is no running total. The chair may decline or open a draft. Nothing is sent automatically.

**Do next.** Use two comparable opt-in rehearsals, reversing the order of the poll and the conditional request. Explain who sees a single request before signing. Ask privately whether participants would have used the other route, and whether the roster and key-file handling deterred them. Record only the comparison, drop-outs, any misunderstanding and the chair's resulting action. Never connect answers to key images. Leave direct requests available throughout.

**Stop** if anyone believes a first request is hidden from the operator, if the chair infers consent to recording, or if nobody prefers the feature. If the friction is key handling, fix that before adding more kinds of motion. If participants want it, try the same threshold with one proposed agenda item. The chair agrees to hear the item and leaves approval to a separate decision.

### 2. Require agreement from named groups

**Decision.** Two co-operatives will run a joint session only if at least three eligible keys in each back the same proposal. If six West members support the session and East supplies no result, show “West met its threshold. East still missing.” A combined total of six is misleading.

**Local demonstration.** The [joint workshop](../../examples/workshop/README.md) signs the session terms and deadline, pins each publisher to its own roster and checks the two results independently. Try its five samples under both rules, then check the downloaded events in a separate process. The screen hides partial counts and treats a missing result as unknown. The [tests](../../test/examples/joint-workshop.test.ts) also cover a missing signature, swapped publishers, an altered agenda and an expired proposal.

**Do next.** Use the [two-reader exercise and invitation](../../examples/workshop/trial.md) to ask two willing chairs to compare the verified decision with two signed chair reports. Establish how they would agree the plan independently, resolve omissions and handle a changed roster. Keep the trials synthetic until both accept the disclosures. The offline replay checks the software. Whether two organisations would act on the result remains open.

**Acceptance examples.** Decide in advance whether the rule concerns representation or a total. For representation, verify two unscoped statement proofs independently. Pin the event ID, chapter roster, assigned publisher, three distinct signers and unit contributions for each. A reader of a proof can see how many signatures it contains even when the interface hides the number.

| Submitted evidence for one workshop | Both chapters represented by at least three | At least six distinct keys as well |
| --- | --- | --- |
| West supplies six and East supplies nothing | Waiting for East | Waiting for East |
| West supplies four and East supplies two | East below threshold | East below threshold even with six distinct keys |
| Each supplies three with default per-circle key images | Yes | Cannot deduplicate across these results |
| Each supplies three under one agreed scope, one shared key | Yes, if the chapter rules permit overlap | No, five distinct keys |
| Each supplies three under one agreed scope, all distinct | Yes | Yes |

The shared-scope rows use a separately agreed federation policy. Never accept a switch between the two modes during a round.

**Only if a distinct total matters**, use the [coalition example](../../examples/use-cases/coalition-head-counts.ts) with agreed shared scope and purpose-specific keys. Six signatures with one key in both groups give five distinct keys. Reject a six-key rule. A person with two keys can still be counted twice. Stop if revealing overlap is unacceptable or if two named chair reports make the same decision equally credible.

### 3. Give a promoter a verifiable airplay receipt

**Decision.** Would a promoter shortlist an artist on evidence of independent reports without obtaining a list of DJs? Use the [music brief](./music-trust.md) and ask this before organising a trial. A verified count can also be a reason to seek corroboration.

**Build.** One cleared master, one week, eight eligible DJs, one dedicated key per eligible operator. Record exclusions and the master digest in a signed brief. Keep accepting until close, even after three responses. Define the collection window separately from the period in which the final result can be read. Export the signed brief, roster commitment, publisher-signed result and policy for the promoter's verifier. Deliver privately. The promoter must pin the organiser and policy key independently.

**Try to disprove it.** Swap the mix, shift the week, resend an acknowledgement, omit a known contribution and verify the result on a clean machine after close. The first two must fail, retry must leave the count unchanged and omission must either be detected or keep the claim at “at least”. An expired policy must fail. Report enrolled keys attesting to play, never streams, audience, royalty entitlement or an independently observed performance. Keep named logs if they answer the question.

### 4. Give reviewers access to a private preview

**Decision.** Can a label release material to members selected by an independent press pool without acquiring a contact list? The pool curates an eight-key roster. The admission operator sees the roster keys, sessions and network metadata. The label may still recognise people from contextual details. Agree those roles before testing.

**Build.** Use [private admission](../../src/profiles/anonymous-admission.ts) for one audience and period. Have the host bind an admitted session to a content recipient key with proof of possession. Test a separate content-key provider such as Dominion with two dummy editions. Persist the grant, quota and withdrawal decision. Deliver only the correct edition key to a currently authorised session. No master contact directory or new ForgeSworn server is required.

**Try to disprove it.** Race two sessions from one enrolment, change the recipient after approval, restart after granting, then revoke before edition two. The wrong recipient and withdrawn session must receive no new key. Earlier copies remain readable. Test one-use links as the baseline. If the label requires named recipients or recall of existing copies, this design fails the brief.

### 5. Report field coverage without hiding failures

**Decision.** Can a maintainer see which exact combinations have evidence without publishing a volunteer device list? Start with [one Heartwood revision](./field-verification.md#a-pilot-that-can-fail). Compare the same process with named checklists. Use sixteen synthetic enrolments and a proposed four-pass floor, then consider one opt-in physical rehearsal.

**Build.** Pin the image, board class, procedure and run. A second coordinator records each expected receipt as passed, failed, incomplete or missing. Match the exact set of passing key images with the signed proof. A complete register is only complete relative to the scheduled runs. Disclose which coordinator can link a receipt to a person. Delete the mapping after the review.

**Try to disprove it.** Substitute another pass with the same total, omit a known failure and change one digest. All three hold the decision. Show “4 matching keys, 1 failure under review, rollout held”. Never add results from three board revisions and call them unique testers. The proof cannot demonstrate physical execution. Reuse the exercise for Gamestr, Bothy or Wildbloom only where a second party needs to check it.

## Engineering backlog

Build each experiment in its consuming application or as a local example. The proof, admission and presentation APIs already cover much of the work. Keep eligibility records, moderation policy, deadlines, retries, escalation and deletion with the operator who can actually enforce them.

| Work item | Owner and dependency | Deliverable | First rejection test |
| --- | --- | --- | --- |
| 1. State the decision | Product owner before implementation | One-page brief naming the user, exact question, alternative, eligibility unit, audience, closing rule, decision, appeal and deletion date | A reader cannot say what changes if the proof passes. Stop here. |
| 2. Define the circle | Enrolment operator after 1 | Purpose-specific keys, one per agreed unit, issuer policy, conflicts, replacement procedure, manifest and withdrawal policy | Replace a key halfway through. Never silently give one member a second contribution. |
| 3. Freeze the subject | Application maintainer after 1 and 2 | Signed statement or motion with nonce, revision, audience, clock window, agreed scope, evidence references and threshold | Change one field with the old signatures. Refuse them. |
| 4. Collect and recover | Host maintainer after 3 | Separate state machines for threshold, timed intake and full reconciliation. Exercise delayed cancellation, retry, process death and cleanup | Lose the reply after a committed write. Reconcile the same request without another action. |
| 5. Verify independently | Veil example maintainer after 3 | Local verifier for a fixed input set, expected policy, decision reasons, missing evidence and expiry. Start with the chapter example | A correct signature with the wrong meaning, publisher assignment or roster fails. |
| 6. Review disclosure | Facilitator and independent reviewer before any real participation | Walkthrough of what the organiser, collector, reader, network operator and other members can see. Include refusal and recovery | If timing, tiny groups or pressure to show keys makes the protection meaningless, do not collect. |
| 7. Check the delivery path | Integrator after 4–6 | Target-device timing, payload and memory limits, offline behaviour, publication readback where applicable, expiry and retention drill | Outsize or incomplete proof, unavailable relay or unsupported signer yields a clear undecided state. |
| 8. Decide whether to extract code | Veil maintainer after two applications use the same contract | Two compatible examples, a written API boundary, old-consumer fixtures and a rejection suite | If the apps disagree on closing, deletion or who is trusted, keep those parts separate. |

### What can be reused

Start with the smallest part a second team could reuse. A healthy outcome could be several recipes and no new library. Each trial should settle a specific design choice for the next application.

| Trial | If it works, try next | What has to stay different |
| --- | --- | --- |
| Recap request | Member-led agenda or Girnel overdue-task review | A meeting expires in minutes. A task can change owner or close during collection. Check the live revision before acting. |
| Joint workshop | Two editorial panels approving a translation, or a shared venue booking | A chapter can speak for itself. An editorial panel needs a correction route. A booking needs actual reservations. |
| DJ airplay | Independent stations confirming a broadcast, or downstream developers reporting a migration | Define the reporting unit and the exact item separately. Explain how enrolment deals with several outlets under one owner. |
| Press preview | A one-question allowance or an equipment booking | A withdrawn key can lose future access. Redeeming a scarce appointment also needs a single durable allocation and a cancellation rule. |
| Field confirmation | Gamestr cabinet checks or Bothy archive restores | Each product needs its own acceptance procedure and an independent way to report failures. Keep the original run record. |

| Decision | Start from | Missing work and extraction trigger |
| --- | --- | --- |
| Verify a threshold on one exact brief | [Co-signed statements](../../examples/use-cases/co-signed-advisories-statements.ts), [trial collector](../../test/experiments/support-round.ts) | Try a pure verifier taking expected brief, roster, exact scope policy, publisher, bounds and time. Share only after two callers agree. The trial collector is in memory. |
| Verify named panels or shards | [Coalitions](../../examples/use-cases/coalition-head-counts.ts), [rolling rosters](../../examples/use-cases/rolling-rosters.ts), [shards](../../examples/use-cases/sharded-counts.ts) | Generalise the publisher-to-circle check only after testing two assignments. A flat allowlist permits the wrong publisher to speak for the right group. |
| Ask a yes/no question | [Motion and ballot API](../../src/profiles/voting.ts) | Supply the atomic store, delivery receipts, clock and organiser interface. Keep majority, turnout, support and consent distinct. |
| Admit a session or limit use | [SQLite admission](../../examples/anonymous-admission-community.ts), [Wok integration](../../examples/anonymous-admission-wok.ts) | Trial one-use questions before multi-operator benefits. A shared allowance needs one authoritative spend decision and an outage policy. |
| Check a credential | [Direct credential recipe](../use-case-pages/anonymous-credential-attestation-cosigning.md) | Agree the issuer, schema, status source, audience and holder disclosure. Require fresh state before acting. |
| Read private flags | [Local room example](../../examples/in-room-flags.ts) | Bound the input set and verification work, enforce the exact scope, report rejected inputs and handle inconsistent views. Room key holders can see individual flags. |
| Ground a review in external evidence | [Production recipes](../../examples/production-recipes.ts), [collector fixtures](../companion-evidence-checks.json) | Separate observed facts from the panel judgement. Record which checks are missing, stale, failed or unevaluated. Never turn missing evidence into a pass. |

**Companion library choices.** Keep direct support, experiments and proposals distinct. Veil uses `@forgesworn/ring-sig`. A local trial used `nostr-attestations` for a named endorsement. The [library comparison](./application-trials.md#how-the-libraries-divide-the-work) gives source references for other combinations.

- **Eligibility and key separation.** Evaluate Signet for a specific issuer check and nsec-tree for separate personas. Do not assume signatures from different domains interoperate. Prefer disposable enrolment keys when later re-derivation would be a liability.
- **Audience and access.** Evaluate Dominion for future content keys. Wok can enforce relay access. A separate private delivery path still needs metadata and retention checks. Canary-kit could support a voluntary check during enrolment. Keep distress information out of shared proofs.
- **Evidence and recovery.** Use the appropriate platform verifier for artefacts, including nostr-release-kit for its supported APK checks. Keep authority with nostr-succession or epoch-seal for their respective workflows. A check-in count cannot authorise recovery.
- **Protected choices.** Evaluate nostr-anon-vote or range-proof only against explicit confidentiality requirements. An encrypted vote, a commitment in range and a receipt-free election are three different properties. Neither a key split nor access control proves a hidden threshold was reached.

### Work already worth doing on supported paths

Evidence filenames in this section and the ledger refer to local verification records under `docs/record/`. These records stay outside Git. Links lead to the examples, tests and reports included in the repository.

| Path | Existing evidence | Next small change and decision rule |
| --- | --- | --- |
| Package, release and maintainer reputation | [Asset binding](../../examples/github-release-asset-evidence.ts), [build provenance](../../examples/npm-build-provenance.ts), [release attestation](../../examples/anvil-release-attestation.ts) and signed 0.70.1 pins (`releases/v0.70.1/nip-va-pins.json`) | Extend the reviewed/manual example with explicit **warn** and **block** outcomes. Try reviewed for matching current evidence, manual for missing evidence, warn for an advisory-only supersession and block for a confirmed digest mismatch. Keep the reasons visible. |
| NIP-05, domain and service-provider trust | [Provider recipe](../use-case-pages/nip05-domain-service-provider-trust.md) and [evidence resolvers](../../src/profiles/evidence.ts) | Bind each observation to the same canonical endpoint and expiry. Test reassignment and missing observations. Add LNURLp and upload-service examples only for a requesting client. |
| List, labeler and moderation-list reputation | [List recipe](../use-case-pages/list-labeler-moderation-list-reputation.md) | Demonstrate the distinction between author, mutable list address and external service. Recheck the exact reviewed revision, sample and correction channel. A changed list returns to preview. |
| Credential or attestation co-signing | [Presentation tests](../../test/profiles/credential-presentation.test.ts) | Rehearse two relying parties, issuer unavailability and withdrawal between presentation and decision. Show precisely which holder fields both parties can correlate. |
| Relay or community admission | [Admission tests](../../test/profiles/anonymous-admission.test.ts) and the deployment evidence below | Have a second operator repeat enrolment, restart and withdrawal on its own stack. Keep a named-account vouch separate from a private roster session. |

## Milestone ledger

Each entry describes the recorded scope. A later example, device, deployment or product needs its own evidence.

| Milestone | Demonstrated | Still open |
| --- | --- | --- |
| Supported expansion hardening | The consumer check for the published 0.70.1 package (`releases/v0.70.1/consumer-verification.json`) imported four entry points and verified 79 atlas proofs at a work budget of 48. The later atlas deployment record (`quality-delivery/STATUS.md`) covers 75 examples and seven recipes. | Do not turn a tested work budget into a universal default. The atlas update did not publish a new package. |
| Public assertion delivery | [6 December relay run](../use-case-relay-checks.json) recorded 75 passing cases and 79 events on the specified relay. | Long-term retention, other relays and private application workflows require separate checks. |
| Verifier and issuer legitimacy | The [worked profile](../use-case-pages/verifier-issuer-legitimacy.md) scores an issuer for a particular method. | A relying party must check each actual credential and approve the issuer for the intended method. |
| Anonymous credential or attestation co-signing | [Direct NIP-VA support](../../src/profiles/credential.ts) binds a credential, holder request and current issuer record to a one-use challenge. | The verifier sees the holder key and presented fields. No selective disclosure or holder anonymity is established. |
| Relay or community admission | Wok Linux rehearsal (`wok-private-admission-linux-lab.json`) and Wi-Fi check (`wok-private-admission-lan-field-check.json`) exercised the reference, with Android carrying traffic in the latter. Separately the KithMoot remote rehearsal (`quality-delivery/distributed-room-20261209.json`) used an Android emulator, public DNS and trusted TLS for enrolment, restart, chat and withdrawal. | A physical network path, an emulator UI and a sustained deployment are different checks. The remote admission evidence does not cover the recap pilot. |
| Anonymous advisory voting | The [binary workflow](../../test/profiles/advisory-voting.test.ts) covers a signed motion, one ballot per key, window and quorum. | Choices are readable by proof recipients. Completeness, coercion resistance and binding elections remain outside the workflow. |
| KithMoot collective request | [Local web pilot](./collective-action.md#local-kithmoot-pilot) on a separate worktree based on `774985a37c56`. Three Chromium clients with synthetic media, duplicate and restart tests, keyboard and narrow-screen checks. | No participant comparison, native M1 implementation, production deployment or independent privacy review. |
| Music and field evidence | [Synthetic trials](./application-trials.md#results-from-local-trials) exercised subject changes, counts, omission and overlap. | No real DJ reports, external booking decisions or physical board acceptance in these trials. |

## Research and exclusions

| Missing property | Why it matters | Smallest credible next step |
| --- | --- | --- |
| Stronger checks on the intended scope | A roster ID excludes scope. Accepting a different election can change which repeated keys count. | Compare two examples that must enforce the same explicit scope or its absence. Test exact matches, a second scope tag and unscoped substitution before proposing a verifier option. |
| Complete inclusion | An appointed publisher can omit a valid contribution. A verified count alone is a lower bound. | Compare private receipt reconciliation with two independently collected views. Demonstrate withheld and substituted entries, disagreement handling and the correlation cost of receipts. |
| Large or hidden rosters | Each LSAG signature grows with the ring. Every proof reader can see the ring. Shards repeat it. | Measure bytes, work and disclosure separately. Evaluate a separate membership scheme before targeting mass participation or groups whose membership must be secret. |
| Limited use across different subjects | The same key can support several different proposals. Numbered slots do not enforce a budget across arbitrary subjects. | Test a session quota first. Study limited-use linkability only when session correlation itself is disallowed. |
| Hidden values and valid choices | A reader can see individual values. Bounds on each field cannot validate a whole ranking or shared budget. | Specify the ballot validity rule, proof of inclusion, aggregate check and who can decrypt. Use synthetic inputs and independently review the design. |
| External signing | The asynchronous API needs a signer capable of LSAG and the correct domain. | Test a supported signer with explicit purpose, roster and choice display, cancellation and wrong-key rejection. Do not ask people to paste their primary Nostr key. |
| Coercion and future identification | Key possession can reveal participation. The proof does not offer controlled identity opening. | Exclude binding secret ballots, compulsory performance ratings and cases requiring later unmasking. A new protocol would need a separate threat model and review. |

**Clinical peer review remains on hold.** The original FPPE proposal asked whether feedback came from several reviewers. Key enrolment, independence, response rights, disclosure duties and the need for individual follow-up have no agreed model here. Do not treat a count as evidence of clinical merit or suitability. There is no validated customer commitment in this roadmap.

## Promotion gates

Promote the smallest useful artefact. A new setting for an existing profile may need just a recipe. A durable collector belongs in the host. A new profile needs demonstrably different subject, metric or verification semantics. A requirement to hide signers from a coercive party, hide the roster, or hide inputs is a separate research problem.

1. **Decision and alternative.** Identify the decision-maker, the individual who benefits from privacy, the simpler baseline and a concrete observation that would abandon the project. Record consent, responsibilities, appeal and deletion arrangements.
2. **Subject and compatibility.** Pick the exact pubkey (30382), event (30383), address plus reviewed revision (30384), or canonical identifier (30385). Use a signed event for an immutable brief. Run `validateUseCaseProfileDefinition()` and strict NIP-85 checks. Keep proof v1 readable for old records. Require v2 for new decision paths. Never relabel an amount or a multi-option ballot as a score to fit a field.
3. **Meaning and authority.** Pin the expected subject, kind, accepted circle IDs, authorised assertion publishers, aggregate and time. Pin trusted policy signers separately. Require the intended metric from each contributor and bound each input separately from the published aggregate. For unit counts require exactly one per signer. A strict `rank` total must fit 0–100. Reject an in-ring subject when self-influence is unacceptable. Subtracting one from a count does not remove their value.
4. **Delivery and omission.** Record who can see roster keys, values, key images, timing and network metadata. Freeze the intended scope and publisher-to-circle mapping. Require the actual named circles and minimum per group where applicable. Show missing evidence and refused inputs. Keep individual recourse independent of turnout.
5. **Recovery and performance.** Prove duplicate handling, clock boundaries, failed writes, replay, revocation, interrupted collection and cleanup after restart. Measure the whole event on the intended transport and receiver. Bound bytes, tags, ring size, signature work and total events. The Pixel worker record (`quality-delivery/pixel-verify-worker.json`) measured 65,791 bytes and about 4.4 seconds for 25 of 25. That event exceeds a 65,536-byte budget. Measure each real case.
6. **Implementation evidence.** Provide an executable example, representative negative cases, a user-visible decision and a production recipe for consequential deployment. Keep external evidence checks separate. A deployment reader should use the top-level decision and structured issues from the [production report](../../src/profiles/report.ts). Show what is unverified.
7. **Release evidence.** Recheck the consuming version, package and deployment route. Run the relay harness only with appropriate public fixtures when a public claim needs it. Rehearse private traffic privately. Require a real operator or participant comparison before claiming adoption. A profile can remain supported while a product trial stops.

### How to review progress

Keep a short entry per trial with the date, code revisions, who controls enrolment and collection, question, baseline, expected outcome, failure cases tried, measured cost, evidence location, what the reader did differently and the decision to continue, change or stop. Store no participant names, keys or raw submissions in a roadmap entry. An independent review is a separate milestone.

For a local check with dependencies installed, run the following at the repository root.

```sh
npm test -- test/docs/internal-roadmap.test.ts test/experiments/applications.test.ts
npm run test:use-cases
npm run test:production-recipes
npm run test:companion-evidence
```

The last command uses fixture data. These checks neither publish to relays nor establish field acceptance. Keep this plan and its registers out of the README, public atlas, generated pages and public assistant indexes until there is a deliberate decision to publish.
