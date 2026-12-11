# Use-case catalogue

Internal planning note. This maps everything nostr-veil could plausibly be used
for and sorts it by how close each use is to working. It is deliberately wider
than the public atlas, and most entries are candidates, not promises. Do not
link it from the README, the public use-case atlas, or generated demo pages.
Promotion to a public page still goes through the gates in the
[future use-case delivery roadmap](./future-use-case-delivery-roadmap.md).

Use the [delivery register](./use-case-delivery-register.md) and
[opportunities](./use-case-opportunities.md) for the decisions proposed on
11 December 2026. This catalogue explains the underlying patterns. Its
original measurements are historical. The private admission and advisory
voting references, payload guidance and links reflect the later 0.70.1 review.

First checked on 2026-11-23 against nostr-veil 0.34.1 and `@forgesworn/ring-sig`
3.0.4. The [appendix](#appendix-what-was-run) lists what was run. Limits 4, 5
and 9 were revised on 2026-11-24, after the aggregate pin, the contribution
bounds and NIP-73 types in profile definitions were added in response to them.

## How to read it

The catalogue is generated from the primitive, not from a list of sectors.
[The settings](#the-settings) lists everything the proof layer lets you choose:
the subject route, what the aggregate means, what the key image is scoped to,
who the circle is, and where the proof travels. Each
[pattern](#patterns) is one useful combination of those settings. The patterns
are meant to cover every useful combination. The applications listed under each
pattern are examples, and there will be more. An
[index by sector](#index-by-sector) is at the end.

Every application has a tier:

| Tier | Meaning |
| --- | --- |
| Atlas | Has a public worked page, with profile, example and relay evidence. |
| Ready | Uses the shipped API and passes strict NIP-85 validation. It needs a subject convention, and the atlas apparatus before it can be public. Marked Ready only when it has the same shape as an atlas example or was run for this note. |
| Loose | `verifyProof` accepts it, but it uses a metric name outside the strict NIP-85 list, so `validateAssertionStrict` and the profile verifiers reject it. |
| Companion | The proof works. A protocol around it does not exist yet: a handshake, a case format, a way to issue the ring, or a transport. |
| Extension | Needs a change to nostr-veil, using cryptography `ring-sig` already has. |
| Research | Needs cryptography neither library has. |
| Avoid | The wrong tool, or the harm outweighs the use. |

Every application also names its binding constraint, the one limit most likely
to stop it. The words used are:

| Word | Meaning | Limit |
| --- | --- | --- |
| roster | The member list is visible to every verifier. | 1 |
| values | Each contributed value is public. | 2 |
| size | Ring size times signer count must fit a relay event and a verifier's patience. | 3 |
| bounds | One member can skew `sum`, `mean`, `min` or `max` unless each contribution is bounded. | 4 |
| omission | Any publisher chooses which contributions to publish. | 5 |
| coercion | A key holder can prove, or be made to prove, what they signed. | 6 |
| raw key | Members need the private key in the signing process. | 8 |
| metric | Strict NIP-85 metric names, and `rank` from 0 to 100. | 9 |
| bearer | The proof is not tied to whoever presents it. | 11 |
| one-per-subject | Nothing limits a member across subjects. | 12 |
| curation | The roster is only as good as whoever admits members. | README threat model |
| transport | Collecting contributions leaks timing and network metadata. | README threat model |
| legal | Naming a person or organisation in a public event exposes the publisher to defamation and data-protection claims. | none |

## The fit test

Seven questions. A strong fit answers yes to all of them.

1. **Is there a roster?** A finite list of keys with standing to speak: a team,
   a panel, a membership, a set of credential holders. No roster, no ring.
2. **Is contributing the risky part?** Either the contributor could face
   retaliation, or the act itself gives something away: that they are a
   customer, a patient, a member of staff, at a place, or holding funds
   somewhere.
3. **Does the number of distinct contributors matter?** Duplicate detection is
   what LSAG adds. If one voice is enough, pattern P6 still applies. If nobody
   needs to count or to check membership, an ordinary anonymous post is simpler.
4. **Can each value be public?** Who said it is hidden. What was said is not.
5. **Can verifiers see the roster?** Either the roster can be public, or the
   proof stays inside the group, or members enrol per-circle keys.
6. **Can nobody demand keys or alibis, and will nobody need to unmask a
   contributor later?**
7. **Does it fit?** Measure the full event with the expected number of
   signers against the transport budget and the slowest reader. Even 25
   members signing can exceed 64 KiB (limit 3).

## The settings

### Subject route

| Route | Kind | Subject | Note |
| --- | --- | --- | --- |
| Pubkey | 30382 | A Nostr key: a person, agent, service or organisation. | The only route where the subject can sit in its own ring. Read `independentSigners`. |
| Event | 30383 | One immutable event: a claim, a post, a motion, a submission. | The route for statements and decisions. |
| Address | 30384 | A replaceable record: an article, list, listing, community or release. | The record can change after it is scored, so pin a revision in policy. |
| Identifier | 30385 | Anything else, as a NIP-73 identifier or an agreed string. | Carries the period, slot or case id for the per-period patterns. NIP-73 already has `web`, `doi`, `isbn`, `geo`, `iso3166`, and blockchain transactions and addresses. |

### What the aggregate means

| Setting | Reads as | Who can move it |
| --- | --- | --- |
| `median` (default) | The circle's consensus score. | Half the signers. |
| `mean` | An average. | Any one signer, by the size of their value. |
| `sum` | A tally, if every ballot is 0 or 1. | Any one signer, unless each ballot is bounded (limit 4). |
| `min` | A veto or weakest link: one low value wins. | Any one signer, by design. |
| `max` | An alarm: one high value wins. | Any one signer, by design. |
| Custom function | A trimmed mean and the like. | Depends on the function. The verifier must be given the same one. |
| Ignore the metric and read `distinctSigners` | A head-count: a quorum, a petition, a co-signature. | Nobody. It is the count of distinct key images. Under a profile, at least the threshold of them must still sign its first-listed metric. |
| One signer | "A member of this ring stands behind this." | Not applicable. |

The publisher picks the function, not the circle. A verifier has to pin it
(limit 5).

### Key-image scope

| Scope | How | One contribution per member per |
| --- | --- | --- |
| Circle and subject (default) | Nothing to set. | Subject, within one exact roster. Unlinkable across subjects and across rosters. |
| Shared scope and subject | `createTrustCircle(members, { scope })` | Subject, across every circle that shares the scope. Overlap between those circles becomes visible. |
| Period in the subject | An identifier such as `pulse:team.example:2026-W47` | Period. Each period gives a fresh, unlinkable key image. |
| Slot in the subject | `access:example.com:2026-11-23:slot-3` | Slot, so k per period by numbering k slots. Same mechanism as the row above. |
| Not available | | Scope alone, whatever the subject. The election id always contains the subject (limit 12). |

Under proof v2 the kind and the subject tag are part of the election id too, so
the same subject string under another kind gives another key image.

### Who the circle is

| Circle | Typical size | What it adds | Watch for |
| --- | --- | --- | --- |
| Curated panel: moderators, reviewers, a board | 5 to 25 | A named curator and clear standing. | A small anonymity set. |
| Whole roster: staff, members, a cohort, a DAO | 10 to a few hundred | Everyone with standing can speak. | Size (limit 3). The roster may be sensitive. |
| Credential holders: verified people, licensed professionals, ticket holders, buyers with a completed order | Grows over time | Standing comes from an issuer. | Needs someone to issue the ring, and a rolling roster (P10). |
| Ad-hoc ring chosen by the signer | Any | No setup and no consent. Any set of x-only secp256k1 keys works. | It puts people who did nothing into the suspect pool. Raw key (limit 8). |
| Per-circle keys | Any | The roster does not show main identities. `nsec-tree` derives such keys. | Outsiders must take the curator's word for who is behind each key. |
| Organisations, one key each | 5 to 100 | Consortium signals: "N distinct firms". | Who inside the organisation holds its key. |
| Machines: an agent fleet, oracle nodes, probes, vehicles | Any | Hides which instance acted. | Keys are free, so a human must curate the roster. |

### Where the proof travels

| Path | Roster visible to | Use when |
| --- | --- | --- |
| Public relay | Everyone | The signal should be portable and the roster can be public. |
| Inside a group's own encryption | Members only | The roster is private and the verifiers are the members (P12). |
| Handed to one verifier | That verifier | Passes and gates (P9). |
| Offline or mesh | Whoever holds the event | Verification needs no lookup. The ring travels in the event. |

## Hard limits

These add to the threat model in the README. Each one changes which tier an
application lands in. "Run" means the behaviour was reproduced for this note.

1. **The roster is visible to every verifier.** The `veil-ring` tag lists every
   member key. A circle of clinic patients, abuse survivors or the members of a
   private community is exposed by its own proof. The options are to keep the
   event inside the group (P12), to enrol per-circle keys so the roster shows
   only those, or to pad the ring with a wider population, which weakens what
   membership means.

2. **Each contributed value is public.** Every contribution's signed message is
   in its `veil-sig` tag, so anyone can read every value. Run: `[90, 90, 20, 20]`
   read back from a published event. In a small ring a distinctive value, or two
   metrics in one contribution, can identify the contributor. Contribute one
   coarse value per subject.

3. **Size and time grow with ring size times signer count.** Each signature
   carries one response per ring member.

   | Ring | Signers | Event size | Verify time |
   | ---: | ---: | ---: | ---: |
   | 5 | 3 | 3.7 KiB | 0.07 s |
   | 10 | 7 | 10.1 KiB | 0.3 s |
   | 12 | 12 | 18.3 KiB | 0.7 s |
   | 20 | 20 | 41.0 KiB | 1.8 s |
   | 50 | 10 | 43.6 KiB | 2.2 s |
   | 50 | 25 | 103.3 KiB | 5.4 s |
   | 100 | 1 | 14.4 KiB | 0.4 s |
   | 100 | 5 | 43.8 KiB | 2.2 s |
   | 100 | 10 | 80.5 KiB | 4.3 s |
   | 100 | 50 | 374.6 KiB | 21.8 s |
   | 250 | 5 | 104.1 KiB | 5.5 s |
   | 1000 | 1 | 133.9 KiB | 4.5 s |
   | 1000 | 3 | 269.9 KiB | 13.3 s |

   The figures fit `bytes = signers × (69 × ring + 630) + 67 × ring + 500` and
   `seconds = 0.0044 × ring × signers`, for one metric and a short subject on an
   Apple M4 Max. Signing one contribution costs the same as verifying one.
   Treat these as estimates for that run. A later Pixel 10 Pro XL worker
   test (local record `docs/record/quality-delivery/pixel-verify-worker.json`) recorded
   27,676 bytes for 10 of 25 and 65,791 bytes for 25 of 25. The latter took
   4,382 to 4,426 ms per round trip and exceeded a 65,536-byte event budget.

   The original survey used 64 KiB as a planning budget. The advertised
   WebSocket frame size alone does not tell you what a relay accepts.
   Measure the final signed event on the intended path. The [verifier
   defaults](../../src/proof/limits.ts) allow rings of up to 1,000 keys.
   Set `maxSignatureWork` explicitly to bound ring size times signature count.
   Also limit the number of events and bytes processed in total.

   So nostr-veil is a small-circle tool today. A verifier should check the
   circle id and the publisher against its accept-list before running ring
   verification, because a 64 KiB event costs seconds of CPU and anyone can post
   one. Sharding (P10) eases the event size, not the total verification cost.

4. **One member controls `sum`, `mean`, `min` and `max` unless contributions
   are bounded.** Key images stop a member signing twice. They do not stop a
   member signing one large value. Run: five ballots `[1, 0, 0, 0, 3]` summed
   to a `rank` of 4 with 5 distinct signers, and passed a bare `verifyProof`,
   strict validation, and a deployment policy bounding `rank` to 0 to 5,
   because `metricPolicies` bound the published aggregate, not each
   contribution.

   `contributionBounds` now closes this. `verifyProof` and aggregation reject a
   contribution outside per-metric bounds, and the tally profile bounds each
   ballot to 0 or 1. Two gaps remain: a bare `verifyProof` call checks nothing
   of the kind, and a signed bundle issued before the bounds existed does not
   carry them. `median` needs half the signers to move it, which is why it is
   the default.

5. **Any publisher chooses what to include, how to aggregate it and how to
   date it.** The `veil-agg` tag, the choice of signatures and the event's
   `created_at` are the publisher's. The circle signs none of them, and the
   signatures are public. So anyone, member or not, can take a published event
   and republish a subset of its signatures, the same set under another
   function, or the whole proof under a new timestamp, with their own key.
   - Run: scores `[20, 20, 95]` read as 20 under `median` and 95 under `max`.
     The `max` event passed a deployment policy requiring a `rank` of at least
     70, which the honest event failed.
   - Run: four contributions `[90, 90, 20, 20]` gave a median of 55. Publishing
     only the first two gave 90, with a valid proof and an honest
     `veil-threshold` of 2 of 5.
   - Run: a proof dated a year back failed a one-hour freshness window. The
     same signatures, signed again as a Nostr event by an outside key with
     today's `created_at`, passed it. The ring signatures carry no time, so
     `maxAgeSeconds` reads whatever the publisher wrote.

   Every built-in profile now pins its aggregate (`requireAggregate` in
   `verifyProof`), which closes the first. A deployment policy can name the
   keys that may publish (`acceptedPublishers`), which closes the second and
   third against a third party: an event signed by any other key is rejected.
   Two things remain. A named publisher can still leave signatures out. A
   dropped contributor can see their key image is missing, and can give the
   same contribution to another publisher or publish it alone (P10), but a
   reader of one event cannot tell. And where nobody can be named, as when
   members publish for themselves under throwaway keys, nothing in the proof
   says when it was signed unless the subject carries the period (P9, P11).
   Verifiers that care should require a turnout that matters, name the
   circle's designated publisher where there is one, put the period in the
   subject where the route allows it, or count across several publishers under
   a shared scope.

6. **Whoever holds a member's key can find that member's contributions.** The
   key image depends only on the private key and the election id. Run:
   `computeKeyImage` reproduced a signer's key image from a published event, and
   a non-signer's did not appear. Three things follow.
   - A key seized or leaked later exposes every past contribution made with it.
   - A member can prove what they signed, so a vote can be sold. A non-signer
     can prove they did not sign, so an employer can ask the whole roster for
     alibis and find the one person who cannot give one.
   - A member who scores the same subject again is linkable across versions,
     because the key image is the same.

   The mitigations are partial: per-circle keys destroyed after use, short-lived
   circles, and staying away from settings where someone can compel keys. This
   rules out binding ballots and weakens every whistleblowing entry below.

7. **No opening and no retraction.** Nobody can unmask a contributor, the
   circle's curator included. A contribution cannot be withdrawn, except by the
   publisher aggregating again without it. Settings that need due process
   against a named accuser need something else.

8. **Signing needs the raw private key, or a signer that does LSAG.**
   `contributeAssertion` takes the key as a hex string. The `*Async` helpers
   need an external signer that can produce the required LSAG signature.
   Check that operation on the intended device. Being able to sign a Nostr
   event does not establish it. Where it is unavailable, enrol dedicated
   keys with explicit storage, replacement and withdrawal arrangements.
   Never ask members to paste a main account secret.

9. **Strict NIP-85 allows few metric names, and `rank` runs from 0 to 100.**
   Kind 30385 accepts `rank`, `comment_cnt` and `reaction_cnt` only. Any other
   name verifies at the proof layer and passes loose validation, but fails
   strict validation and the profile verifiers. The original example used
   `day_rate_pence`. A `sum` over `rank` stops at 100. Other permitted
   metrics have their own meanings and bounds. Use count metrics only
   for the thing they count. A price or a different unit needs a suitable
   schema before a strict profile can carry it.

   The `k` tag had a narrower version of the same gap. A NIP-73 typed
   identifier (`doi`, `geo`, `web`, a blockchain address) passed strict
   validation, `verifyProof` and `verifyUseCaseProfile` (run), but
   `validateUseCaseProfileDefinition` rejected a kind 30385 profile whose
   `subjectTagValue` was not decimal, and every atlas page has to pass that
   check. The definition check now accepts a NIP-73 type, so a row below that
   names one can become an atlas page as it stands.

10. **One live event per publisher, kind and subject.** Assertions are
    addressable, so a publisher's new event for a subject replaces the old one
    on relays. History and second rounds need archiving, or a round suffix in
    the subject. Shards of one count need different publisher keys.

11. **The proof is not bound to whoever presents it.** The outer Nostr signature
    is the publisher's, and the circle does not sign it. Run: the same proof
    tags signed again by a different key verified. A proof used as a pass is a
    bearer token unless a separate check binds the presenter. In named
    admission, `verifyAdmissionRequest` checks a presentation by the
    applicant key. In [private admission](../../src/profiles/anonymous-admission.ts),
    `createAnonymousAdmissionGate` binds a fresh challenge and a separate
    session key to roster membership for an audience and period. The host
    must persist challenge consumption and grants. Actions in a session
    remain linkable.

12. **One contribution per member per subject, never per scope alone.** A member
    can contribute to as many subjects as they like, and those contributions
    have different key images. Veil assertions alone cannot cap a member's
    vouches across unrelated subjects or enforce one choice across separate
    proposals. A host can apply a quota to a session granted under P9.

## Patterns

The seventy-five atlas pages use these patterns.

| Pattern | Atlas pages |
| --- | --- |
| P1 | User reputation and abuse reporting, source corroboration, event and claim verification, article and research review, relay and service reputation, vendor and marketplace signals, release and package reputation, NIP-05 and domain trust, verifier and issuer legitimacy, list and labeler reputation, grant and proposal review, ecash mint reliability, Lightning service providers and wallet back ends, DVMs and paid APIs, client apps and NIP-89 handlers, MCP servers, agent tools and skills, reproducible-build confirmations (built as a count), vulnerability confirmation before disclosure, model weights, data sets and firmware images, classifieds and single listings, clients who post jobs and bounties, moderated communities, wiki entries and competing forks, protocol proposals, community moderators and admins, employers, letting agents, landlord businesses and contractors, courses and teachers, events and talks, exchanges, custodians and trading platforms, hardware, hosting and VPN providers, investors, funders and grant programmes, venues and places, research papers, competition and hackathon entries, blind marking and peer assessment |
| P2 | Privacy-preserving onboarding, AI agent trust, relay or community admission, reference checks |
| P3 | Concerns about a maintainer or a key, misconduct reports, scam payee flags, hazard and near-miss reports, counterfeit and product-safety reports, censorship and outage sightings, threat-intelligence sightings, emergency pause calls |
| P4 | Anonymous group decisions |
| P6 | Leak authentication, multi-source confirmation, referee reports with a proven reviewer pool, anonymous entries claimable later |
| P7 | Anonymous credential or attestation co-signing, release and merge sign-off quorums, petitions and open letters, co-signed advisories and statements, field confirmations of an incident |
| P8 | Morale, safety-culture and satisfaction pulses, forecasting and Delphi panels, estimation rounds, peer bonus scores |
| P9 | Member surveys, private roster-based community admission |
| P10 | Federated moderation, coalition head-counts, sharded counts, rolling rosters |
| P11 | Threshold warrant canaries, dead-man quorums, circle liveness, confidence renewals |
| P13 | Relay reachability probe committees, evaluator panels for model outputs, agent fleet flags, road hazard reports from vehicles and sensors |

### P1. Consensus score on a subject

A panel scores one thing and the median is published. Settings: any route,
`median` or `mean`, circle scope, a curated panel or a whole roster. The rows
below reuse the atlas shapes with a new subject convention, so they are Ready
unless marked. Each still needs its own controls, as the atlas pages do.

Nostr-native subjects:

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| Ecash mint reliability | Users or auditors of the mint | The mint URL as a `web` identifier, or its NIP-87 announcement (kinds 38172, 38173) by address | A signed review shows where you keep funds | Atlas: Cashu mints, as `service:cashu-mint:<url>` under `k` 38172 | curation: who counts as a user |
| Lightning service providers and wallet back ends | Customers, node operators | A `web` identifier | It shows which provider you depend on | Atlas: `service:<class>:<host>` under `k` 13194 | curation |
| Client apps and NIP-89 handlers | Security reviewers | The handler record (kind 31990) by address | Pressure from app authors | Atlas | curation |
| DVMs and paid APIs | Paying customers | The service pubkey, or a service identifier | It shows what you buy | Atlas: the service pubkey. A URL-only API is a relay and service subject | curation |
| Single listings and classifieds | Buyers, market moderators | The listing by address (kinds 30018, 30402) | It shows what you bought | Atlas: scored by market moderators rather than one listing's buyers, with the reviewed revision's event id recorded beside the score | legal |
| Job posts, bounties and clients | A freelancers' guild | The post by address, or the client pubkey | Fear of losing future work | Atlas: the client pubkey on kind 30382, scored in coarse steps. A job post can be a NIP-99 listing, which the listing page covers | legal; the client knows whom it hired |
| Communities and groups | Members and former members | The community definition (kind 34550) by address | The moderators can remove you | Atlas: NIP-72 communities, with per-circle member keys and the reviewed revision's event id recorded. NIP-29 groups list their admins in a separate relay-signed event (kind 39001) and are not covered | roster |
| Wiki entries and competing forks | Subject experts | The entry by address (kind 30818) | Keeps disputes about the text | Atlas: one assertion per fork, with the reviewed revision's event id recorded | curation |
| Protocol proposals | Client and relay developers | The draft by address, or an agreed identifier | Honest implementer sentiment without public politics | Atlas: the id of the NIP-34 patch, pull request or pull request update that carries the revision, on kind 30383, as a stance in coarse steps. The NIPs as checked (upstream to 2026-03-25) have no kind for a draft protocol spec | curation |
| Score providers and other circles | Auditors | The provider pubkey, or a `circle:<id>` identifier | Retaliation from the provider | Ready | curation |

Software, security and infrastructure:

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| MCP servers, agent tools and skills | Security reviewers | A package identifier from the canonical helpers | As for package review | Atlas: npm, digest, git or service subjects under `k` 40000, apart from release review | curation; companion evidence still applies |
| Model weights, data sets and firmware images | Reviewers | The NIP-94 file metadata event (kind 1063) whose `x` tag is the file's SHA-256, by event id | As for package review | Atlas | curation |
| Reproducible-build confirmations | Independent rebuilders, each signing only if their hash matched | A package digest identifier. The atlas page counts confirmations: `sum`, with each contribution bounded to exactly 1, so the count equals `distinctSigners` | Little. Rebuilders usually sign in the open | Atlas | curation |
| Vulnerability confirmation before disclosure | Vetted researchers | The id of an advisory event kept private until disclosure | Named researchers attract legal threats | Atlas | legal |
| Exchanges, custodians and trading platforms | A traders' guild | A `web` identifier | It shows where you trade | Atlas: a `domain:` subject under `k` 40006, from one ring for the whole guild so that membership does not show where a member trades. `web` was not free, and no kind in the NIPs registry names an exchange or a custodian (38383 is one peer-to-peer order) | legal; the platform knows its customers |
| Hardware, hosting and VPN providers | Security reviewers | A `web` identifier | Vendor pressure | Atlas: a `domain:` subject under `k` 40007, against a checklist the panel publishes for each class of product, each class from a ring of its own and under a publisher key of its own, as the proof does not name the checklist, one ring that scores a domain twice repeats each member's key image, and one publisher's score of a domain replaces its last one | legal; the provider knows its customers |

People in roles:

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| Moderators and admins, rated by their community | Community members | The moderator pubkey | The moderator can ban you | Atlas: the moderator's key on kind 30382, with moderators kept out of the circle. Where the ring holds members' own keys and the moderator's is among them, the profile sets one signature aside, so the ring needs at least three members more than the threshold | roster; the moderator knows whose cases it handled |
| Peer review inside a team | The team | A teammate's pubkey | You work with them tomorrow | Atlas, as peer bonus scores (P8): the teammate's fresh round key on kind 30382, in the ring that scores them, so the profile sets one signature aside | The subject is in the ring, so read `independentSigners` or use a ring without the subject (run). Very small rings |
| Employers and managers | Verified staff | A `web` identifier, or a pubkey | Retaliation | Atlas, for employers only: a `domain:` subject under `k` 40004, from a ring formed for the employer's staff. `web` was not free: the counterfeit profile holds it for every format. Managers are not covered: few publish a key for the role, and a ring of one manager's team is a ring of the few the manager knows best | roster, values, legal |
| Landlords, agents and contractors | A tenants' association | An agreed identifier | Retaliation, eviction | Atlas, for businesses only: a `domain:` subject under `k` 40005, from a ring formed for the business's tenants. A private landlord is a person whose only identifiers are a name and addresses, so is not covered | legal |
| Courses, teachers and supervisors | The enrolled cohort | The course record by address | Marks and references are in their hands | Atlas, for course runs: a NIP-52 calendar (kind 31924) published for one run, by address, scored once marks are final. The NIPs as checked (a local checkout whose last commit is dated 2026-04-12) have no kind for a course. Supervisors of one or a few students are not covered | roster |
| Investors, funders and grant programmes | Past applicants | A `web` identifier | Fear of being blacklisted | Atlas: a `domain:` subject under `k` 40008, scored once an application is decided, from one ring for a whole association of applicants. A score of a domain covers every programme run from it; a programme is scored alone only on a host of its own | curation; the funder knows who applied |
| Event organisers and speakers | Ticket holders | The event record by address | Small scenes, long memories | Atlas: a NIP-52 calendar event (kind 31922 or 31923) by address, the organiser's for an event and the speaker's own for a talk, never the organiser's record of a session | legal |
| Ride-hailing and delivery counterparties | People who completed a trip or order with them | The counterparty pubkey | A rating proves you took that trip | Companion | Someone must issue the ring from completed jobs and keep it rolling (P10) |
| Verified-purchase reviews in general | Buyers added after settlement | The vendor or listing | It shows what you bought | Companion | As above |
| Clinician peer rating | Credentialled peers | | | Research | See the roadmap. Due process may require opening (limit 7) |

Places and works:

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| Venues and places: safety, accessibility | A local community group | A `geo` identifier, or the venue URL | A review shows where you go | Atlas, rescoped to one checklist per score: kind 30385 has one score metric, so safety and access are scored apart, each from a ring of its own and under a publisher key of its own. The subject is the NIP-73 geohash, at precision 8, of the cell that holds the entrance, from a list the circle publishes, under `k` `geo`; two venues precision 9 does not separate are not scored. A venue URL or domain is not taken, as `geo` names a geohash. NIP-73 added `osm` types on 2026-11-16, which name a mapped venue rather than a cell, but anyone can edit, merge or delete one and many venues have none, so the profile keeps the cell from the circle's published list | curation; a score shows the members know the place |
| Papers and data sets | Society members, an editorial board | A `doi` identifier | Junior researchers criticising senior ones | Atlas, for papers only: one version by a DOI that names it, under `k` `doi`. Data sets stay with the model, data set and firmware page, which binds a score to the file's hash; a DOI names a registration record, not bytes | curation; the authors can know who in their field read it |
| Competition and hackathon entries | Judges | The entry event | Lobbying of judges | Atlas: the id of the event the organiser publishes for an entry when a round's judging opens, naming the entry and holding a value drawn at random, on kind 30383, the median of scores in steps of 25, under a threshold the page raises to five. The profile pins the median. It depends on the middle scores after sorting, which one judge can change. A trimmed mean requires a custom function for every verifier | Very small rings; an entrant who knows the panel can match a value to a judge |
| Blind double-marking and peer assessment | Markers | The submission event | Marker independence | Atlas, rescoped to at least three markers for each submission, as two is below the threshold and each of two markers can read the other's mark: the id of the event the school publishes for a submission under a candidate number when a round of marking opens, on kind 30383, the median of bands in steps of 25. A cohort is split into groups, each marking only other groups' work | Very small rings; a mark is personal data about the student |

### P2. Vouch for a key

A circle stands behind a key. The count of vouchers matters more than the value.
Settings: pubkey route, circle scope.

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| Skill and trade endorsement | Guild masters | The apprentice's pubkey | Small guilds, awkward refusals | Ready | curation |
| Reference checks | Referees the candidate nominated | The candidate's pubkey | Honest references | Atlas: the candidate's key on kind 30382, outside a ring formed for the check from fresh keys the employer took from each referee, the median of answers in steps of 50, from at least five referees under a threshold the page raises to four | Very small rings; values: the candidate knows every referee in the ring |
| Contributor access | Maintainers | The contributor's pubkey | Nobody becomes "the one who let them in" | Ready | curation |
| Seller or merchant onboarding | Existing sellers | The seller's pubkey | Commercial rivalry | Ready | curation |
| Savings groups and peer lending | Group members | The borrower's pubkey | Social pressure on guarantors | Ready | legal |
| Personhood by social vouching | Verified people | The newcomer's pubkey | Pressure to vouch | Ready as a signal. Research for Sybil resistance | one-per-subject: no cap on vouches per member |
| A member vouches for their own throwaway key | Any circle, one signer | The throwaway pubkey | The member stays hidden | Ready, but it proves little | one-per-subject: unlimited pseudonyms per member. One per member is an Extension |
| Key succession: "the new key is the same person" | Contacts | The new pubkey | Little. A named attestation is worth more here | Avoid | |

### P3. Flags and warnings that surface at a threshold

Members flag a subject. The collector holds the flags until K distinct members
agree, then publishes, and the count is the message. Settings: any route, read
`distinctSigners` or use `max`, circle scope. The collector sees early flags,
though not who sent them. Removing that trust is Research.

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| Misconduct reports that surface only at K distinct reporters | A community, conference or project roster | A pubkey, or an agreed identifier | Retaliation, and nobody wants to be first | Atlas: the pubkey, each report exactly 1 under `sum` | legal: it names a person; transport |
| Hazard and near-miss reports | The staff roster | An identifier for the place, machine or procedure | Blame culture | Atlas: `hazard:<site>:<entry>:<YYYY-MM>` under `k` 1984, the median of coarse severities | transport |
| Redemption or withdrawal failures at a mint or custodian | Users | The mint or custodian identifier | It shows where you hold funds | Ready | curation. A false alarm can start a run |
| Censorship and outage sightings from hostile networks | Vetted volunteers | An identifier with the target and date | Personal safety | Atlas, for relays: `unreachable:<date>:<network>:<relay>` under `k` 30166 | transport is the whole risk; roster |
| Scam payee flags | Member firms or traders | A `web` URL, or a blockchain address identifier | Admitting you were targeted | Atlas, for Lightning addresses: `lnurlp:` subjects under `k` 9734. Not for on-chain addresses | legal; needs an appeal route |
| Threat-intelligence sightings | Member organisations, one key each | An indicator hash as an identifier | Admitting a compromise | Atlas, for files: `sighting:<UTC date>:sha256:<digest>` under `k` 1063, each sighting exactly 1 under `sum`. Domains, addresses and URLs are left out, as one can belong to a victim, and so is a file that names or singles out one organisation | curation; a published sighting tells the attacker its file was found |
| Concerns about a maintainer or a key | Maintainers | The key's pubkey, on kind 30382. A forge account (`maintainer:` subject) is still scored by the release and package page | Confronting a colleague | Atlas, for Nostr keys | legal |
| Emergency pause calls | A security council | An identifier for the system | Responders become targets | Atlas: `pause:<system id>:<YYYYMMDDTHHMMZ>` under `k` 40015, the minute the call opens, announced by the member who opens it, each call exactly 1 under `sum` in `reaction_cnt`. The pause guard reads `d`, checks its system and the minute against its window and that the minute is written as the minute it names, refuses a call it has acted on, keeping that record through restarts, and only then pins the subject; the deployment sets the threshold between the members who could err together and those who can be reached | curation; the cover holds only among members who could have signed when the call opened |
| Counterfeit and product-safety reports | Professionals such as pharmacists or inspectors | A product identifier | Supplier retaliation | Atlas: the batch's GS1 Digital Link URI under `k` `web` | curation |
| Media-hash takedown quorums for media servers | Trusted flaggers | A blob hash as an identifier | Flagger safety | Ready mechanically | Never on public relays: a public list of flagged hashes is an index of the material. legal |

### P4. Tally a decision

Settings: event or identifier route, `sum` or `distinctSigners`, circle scope.
Every `sum` row needs the ballot bounds from limit 4, which the tally profile
sets. For an election that needs ballots encrypted
until the close, use a dedicated protocol such as `nostr-anon-vote` instead of
stretching NIP-85.

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| Binary advisory votes by boards, committees and maintainers | The body | The signed motion event | Pressure on individual members | Atlas: [anonymous advisory voting](../use-case-pages/anonymous-group-decisions.md) checks the approved roster, voting window and quorum | coercion and trusted collection |
| Jury and arbitration verdicts: market disputes, moderation appeals, anti-cheat review, mutual-aid claims | A panel | A case identifier | Retaliation from the losing side | Companion | Needs a case format, a deadline and a quorum rule. coercion: a juror can prove their vote |
| Temperature checks, retrospectives and pulse polls | A team or community | An identifier with the period | Candour | Atlas, for a team's monthly pulse, as the P8 pulses row. Retrospectives and one-off polls stay Ready, as a `median` of 0 to 100 | Very small rings |
| Approval voting among candidates | The electorate | One subject per candidate | Pressure | Ready | one-per-subject: "at most one candidate" cannot be enforced |
| Plurality, ranked and score ballots | The electorate | One event with a metric per option | Pressure | Loose | metric. Bounds can hold each option to 0 or 1, but not the ballot to one option |
| Weighted votes | One circle per weight class | The motion | Pressure | Companion | It reveals each ballot's weight class. The verifier applies the weights |
| Budget allocation and quadratic voting | | | | Research | one-per-subject |
| Statutory or binding secret ballots | | | | Avoid | coercion |

### P5. Veto and objection

One anonymous objection is enough. Settings: any route, `min` or a one-signer
refusal read as `distinctSigners` of at least 1, circle scope. `epoch-seal`
already does this for key-recovery requests, with ring-signed refusals from
`nostr-anon-vote`.

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| Blackball admission: "does anyone object?" | Members | The candidate's pubkey, or a case id | Objecting to a friend of a friend | Ready | Very small rings |
| Consent rounds | A team | The proposal event | Dissent under hierarchy | Ready | Very small rings |
| Stop-the-line on a release or deployment | Engineers | A release identifier | Blame | Ready | curation |
| Recovery refusal windows | Custodians | A request id | Someone may be standing over the owner | Ready here. Shipped in `epoch-seal` | coercion |
| Unanimity checks | The body | The motion | Pressure | Ready: require full turnout and a `min` of 1 | size |

### P6. Authenticate an anonymous statement

The original use of a ring signature. One member stands behind a message, and
readers learn only that it came from inside the ring. Here the message is a
Nostr event and the proof is a one-signer assertion about its id. Settings:
event route, one or two signers, circle scope, often an ad-hoc ring. Profile
validation warns below three signers, and that warning is deliberate. Built-in
profiles carry no warnings, so the P6 atlas pages ask for three signers, and a
deployment that accepts one or two lowers `minDistinctSigners` in its policy.
Limits 6 and 8 bite hardest here.

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| Leak authentication: "someone inside wrote this" | An ad-hoc ring of insiders' keys | The statement event | Career, liberty | Atlas, asking for three signers. A lone source needs a policy that lowers the threshold to one | raw key; coercion by alibi; the other ring members did not consent |
| Two-source confirmation | The insider ring | The claim event, with `distinctSigners` of at least 2 | As above | Atlas as multi-source confirmation, asking for three. Two needs a policy that lowers the threshold | As above |
| Verified-profession posts: "a registered nurse wrote this" | Credential holders | The post event | Professional sanction | Companion | Someone must issue the ring from a register |
| Referee reports with a proven reviewer pool | A programme committee | The report event | Author retaliation | Atlas: the report's event id on kind 30383, from a ring of the round's whole reviewer pool, each signature exactly 1 under `sum`. A report written alone verifies under a deployment that lowers the threshold to one | Very small rings; the chair knows who wrote each report |
| Staff questions to leadership | The staff roster | The question event | Candour | Ready per question. Extension to cap questions per person | one-per-subject |
| Insider-only tip inbox | The staff roster | The tip event, sent privately | Source protection | Ready | transport. Pair it with a private carrier such as `nostr-deaddrop` |
| Anonymous now, claimable later: contest entries, blind auditions, bounty reports | Entrants or members | The submission event | Being judged on the work | Atlas: the submission's event id on kind 30383, each entrant key exactly 1 under `sum`, from a circle formed with a scope of the contest's own. A claim is a second signature on the same subject with the same ring key, from a circle of that key and the claimant's key under the same scope, published by the claimant, whose key image matches the entry's (run). A solo entry verifies under a deployment that lowers the threshold to one | coercion: a claim can be compelled, and an entrant who did not sign can prove it; a lost ring key can never claim |

### P7. Count distinct supporters

The metric is ignored and `distinctSigners` is the message: N distinct members
put their names to this, without the names. Under a profile, at least the
threshold of them must still sign its first-listed metric, so have each
supporter give it. Settings: any route, count, circle or shared scope.

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| Petitions and open letters | Staff, members, a faculty | The letter event | Signing is the risk | Atlas within the size limit. Shards beyond it (P10). Research for thousands | size |
| Co-signed advisories and statements | Maintainers, a board | The statement event | Individual targeting | Atlas | curation |
| Anonymous credential co-signing | Approved attestors | An immutable NIP-VA credential id | Reviewer exposure | Atlas for direct credentials, with a private holder presentation and current issuer record | issuer trust and fresh revocation state |
| Release and merge sign-off quorums | Maintainers | The commit, as a git subject with its full commit id | "Who approved it" pressure | Atlas | curation |
| Attendance, delivery and witness confirmations | Ticket holders, recipients | An event or order identifier | Attendance is private | Ready | curation |
| Field confirmations of an incident | A press club, monitors | An incident identifier | Safety | Atlas, with the incident report event as the subject | transport |
| Milestone acceptance that triggers a payout | Reviewers | A milestone identifier | Applicant pressure | Companion | Something must turn a verified proof into a payment |

### P8. Anonymous measurement

Members report a number and the median is published. Settings: identifier route
with the period in the subject, `median`, circle scope. Ready when the number
fits `rank` from 0 to 100, and Loose otherwise (limit 9). Limit 2 always
applies: every reported value can be read.

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| Morale, safety-culture and satisfaction pulses | A team | An identifier with the period | Candour | Atlas: `pulse:<team id>:<statement id>:<YYYY-MM>` under `k` 1068, NIP-88's poll kind, one subject per statement as values signed together are linked, the median of agreement in three steps, from a ring of fresh keys formed for each month without the team's lead | Very small rings; the lead knows the team |
| Forecasting and Delphi panels | Experts | A question id with the round | Delphi depends on experts not knowing whose estimate is whose | Atlas: `forecast:<panel id>:<question id>:r<round>` under `k` 40009, a probability in steps of 10, with a subject and a ring of fresh keys for each round. No kind in the NIPs registry names a forecast | curation; a value that moves between rounds can point to whoever is known to have changed their view |
| Estimation rounds | A team | An item id | Anchoring on the first number | Atlas: `estimate:<team id>:<item id>:r<round>` under `k` 1621, NIP-34's issue kind, on a fixed deck of points, a new subject for each round, from a ring of fresh keys for each session | Very small rings; holding estimates back until a round closes is the collector's promise |
| Pay and day-rate benchmarks | A guild or staff roster | An identifier with the period | Pay secrecy | Loose | metric; values: a distinctive figure identifies its owner |
| Street exchange rates and local prices | Vetted traders | A currency pair and date | Reporting can be illegal | Loose | metric; transport; roster |
| Rents, medical bills and bribes paid | Tenants, patients, residents | An identifier with the area and period | Retaliation | Loose | metric; curation |
| Parallel vote tabulation | Accredited observers with per-circle keys | The election and polling station | Observer safety | Loose | metric; roster; transport |
| Incident counts from field monitors | Monitors | An incident identifier | Safety | Loose | metric; transport |
| Peer bonus scores | A team | A teammate's pubkey | Office politics | Atlas, as a score per peer: the teammate's fresh round key on kind 30382, a member of the ring that scores them, so one signature is set aside and a score needs four signers from a ring of at least six. A self-score from a modified client stays in the median. Research for a fixed budget split across peers | one-per-subject: nothing limits how a member spreads scores across teammates |
| Sealed bids and private pay data | | | | Research | values |

### P9. Per-period limits, passes and lotteries

Putting a period in the subject gives one key image per member for that
subject. The private community gate uses a separate LSAG membership proof.
The signed message binds a fresh session and nonce while an audience-and-period
election id gives one repeat-use handle across challenges. The grant store
consumes a challenge and enforces one grant for that handle.

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| One response per member per survey or period | The roster | The survey id | Candour | Atlas, as member surveys: `survey:<roster id>:<survey id>:<question id>` under `k` 40010, as NIP-88's poll kind is the pulse profile's and its poll response kind names a response, one subject per question, so the key image keeps one response per member to each question rather than across the survey, and the collector keeps the first response for each key image, as a contribution signs no time and a later arrival can be an earlier response sent again | Very small rings; measure the event at full turnout (limit 3) |
| One session per period for community writes | Approved enrolment keys | A verifier-issued challenge bound to a session key | The gatekeeper verifies membership without learning the enrolment key | Atlas, with a fixed roster and private handshake | roster size, linkability within a period and transport metadata |
| k passes per period | As above | Numbered slots | Slots cannot be linked to each other | Companion | bearer |
| Age or eligibility gates: "one of these verified adults" | Credential holders with per-circle keys | The verifier and period | The site learns nothing else | Companion | A trusted issuer must enrol members. Passes can be lent. Measure ring and session costs. |
| Ticket check-in with double-entry detection | Ticket holders | The event id | Attendance is private | Companion | size: time at the door for a large ring |
| Seat licensing: "one of 50 seats, each active once per period" | Licensed keys | The product and period | The vendor cannot profile use per seat | Companion | bearer |
| Subscriber-private reading and listening | Paid subscribers | The publisher and period | The publisher cannot tie what was read to a subscriber | Companion | bearer |
| One claim per member: faucets, vouchers | Members | A claim id and period | Privacy of the claimant | Companion as a bearer claim. Extension to bind the claim to a payout key | bearer |
| One pseudonym per member per community | Members | Community and period | Limit duplicate accounts | Companion for one session per period | A permanent pseudonym needs continuity, withdrawal and recovery rules |
| Rate-limited anonymous posting | Members | Community and period | Candour without spam | Companion with a session quota | The host links posts in a session. A budget across unlinkable posts needs another design. |
| Lottery and sortition: order members by the hash of their key image | The roster | A draw id that nobody in the ring chose, for example one derived from a public random value | Jurors or winners stay anonymous until they act | Companion | Not analysed formally. Needs a convention and a small check outside the library |

### P10. Federation, shards and rolling rosters

A shared `scope` keeps a member's key image the same across circles. Settings:
any route, any aggregate, shared scope. The price is always the same: anyone can
see that one contributor signed in several circles.

| Application | Circle | Tier | Binding constraint |
| --- | --- | --- | --- |
| Cross-community moderation | Several moderator teams | Atlas | Overlap is visible |
| Coalition head-counts | The rosters of several organisations | Atlas: scoped count of keys confirming participation in a signed roll call, with required rosters, a minimum per circle, and dedicated publishers | Overlap is visible and small roster intersections can identify signers |
| Chapters or regions voting on one motion | One circle per chapter | Ready | bounds |
| Cross-faction agreement: a threshold from each of two or more circles that usually disagree | One circle per viewpoint | Ready. Verify each circle's event alone, then require all of them. No shared scope is needed unless overlap matters | curation: who defines the factions |
| Rolling rosters: members join and the one-per-member rule survives | Successive rosters under one scope | Atlas: [rolling rosters](../use-case-pages/rolling-rosters.md) requires both approved snapshots and their assigned publishers | Old and new rosters are both public |
| Sharded counts: several events, each under the relay limit | One scoped circle with several publishers | Atlas: [sharded counts](../use-case-pages/sharded-counts.md) checks the whole publisher set and counts distinct keys across events from the same full ring | size: verification still reads every signature and every assertion repeats the full ring |
| Self-published contributions: each member publishes a one-signer event and there is no aggregator | One scoped circle | Ready for counting (run). Extension to combine the values | Each event repeats the ring, so the total size grows. Nobody chooses what to include, which removes that part of limit 5; anyone can still republish an event under a new timestamp |

### P11. Periodic liveness and canaries

Settings: identifier route with the period in the subject, count, per-period
scope. Each period's key images cannot be linked to the last, so nobody can see
whether the same people signed.

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| Threshold warrant canary: K of N staff attest each period | Staff who would know | `canary:<org>:<period>` | Someone served with an order can stay silent without being singled out | Atlas: `canary:<organisation id>:<YYYY-MM>:<opening value>` under `k` 40011, each attestation exactly 1 under `sum`, with the deployment's threshold set to the size of the month's ring, so any one member's silence trips it and an absence does too, and each month's ring and threshold recorded from the run's schedule, so that any change to them, a new run included, is a trip to ask about. Budget for full turnout on the actual path (limit 3). The opening value, published only once the month opens, stops a member signing a later month ahead of time (run: a count signed in May for June's subject verified once dated in June) | coercion: whoever served the order can ask who signed, or make them sign; curation |
| Dead-man quorum: "K of N trustees are still reachable" | Trustees | An identifier with the period | No log of who checked in | Atlas: `deadman:<arrangement id>:<YYYY-Www>:<opening value>` under `k` 40012, each check-in exactly 1 under `sum`, with the deployment's threshold set to one more than the number of trustees the arrangement needs to act, so that it trips while those still reachable can act as long as no more than one trustee is lost between two counts (higher for warning of more), and below the number it has | coercion: whoever holds a trustee can make them check in, or stop them; a script holding a key checks in for its trustee; curation |
| Renewing confidence votes | A board | An identifier with the period | Pressure | Atlas, rescoped to confidence renewals: `confidence:<body id>:<mandate id>:<YYYY-Qn>:<opening value>` under `k` 40014, renewals only, each exactly 1 under `sum`, so withdrawal and absence read the same and confidence lapses unless the count meets the body's rule. For an advisory motion with ayes and noes, use the P4 voting workflow | Very small rings; whoever holds the mandate may sit on the body, so it is left out of the ring |
| Circle liveness: how many members are still active | The roster | An identifier with the period | No activity log per member | Atlas: `liveness:<roster id>:<YYYY-MM>:<opening value>` under `k` 40013, each check-in exactly 1 under `sum`, from a ring formed for liveness only, so it says nothing about keys held in other circles | curation; a low count narrows who could have signed the roster's other proofs that month |

### P12. Inside a private group

A way of deploying the other patterns more than a pattern of its own. Any row
above can run with the proof kept inside the group's own encryption. The roster
is the group and the verifiers are the members. Every room key holder who
receives the proof can read the enrolled keys and individual values. A relay
can still observe traffic and omit messages.

[`examples/in-room-flags.ts`](../../examples/in-room-flags.ts) exercises
the first row locally. Each flag is a one-signer event sealed to the room key
and posted under a throwaway key. Members count distinct key images of
verified flags. With no single aggregator choosing a subset, two clients can
still see different sets. Check the exact election scope for the message
as well as the roster. A circle id leaves out scope. The same ring under
another scope can yield a different key image for the same member.

A host still needs a delivery path and a review policy for these flags.
The [local KithMoot pilot](./collective-action.md#local-kithmoot-pilot)
tests a different workflow. A keeper receives private requests and the
chair sees a prompt once the threshold is reached. For a binary poll,
start with the [advisory voting workflow](../../src/profiles/voting.ts).

When a proof never leaves the group, the NIP-85 event shape adds little. A host
app can call `ring-sig` directly, signing the same message and election id that
nostr-veil's v2 contributions use, and carry only the signature. Such a
signature is still a valid nostr-veil contribution (run), so a publishable
assertion could be built later. Obtain explicit agreement about the
audience before collecting. Veil is useful even for a private result when
another reader needs its policy checks or a portable assertion.

Two things a host app has to settle first. Its members' keys may sit behind a
signer that cannot ring-sign,
which leaves a separate ring key per member, published by the member, as the
only route that treats every member alike. And a ring holds only the members
who have published one, so the app must show the ring's size, not the roster's.

| Application | Tier | Binding constraint |
| --- | --- | --- |
| Anonymous flags to moderators in a private community | Companion | The host app must carry and verify the event. Very small rings |
| Workspace polls, retrospectives and feedback | Companion | As above |
| Anonymous objections in a family or a few friends | Avoid | The ring is too small to hide anyone |

An app that already gives each member a per-circle key also removes limit 8,
because the app holds that key.

### P13. Machines as members

Settings: any route, any aggregate, circle scope, a roster of machines. Keys are
free, so a named human or organisation must curate the roster. An agent-only
circle proves nothing.

| Application | Circle | Subject | Why hide the contributor | Tier | Binding constraint |
| --- | --- | --- | --- | --- | --- |
| Fleet anonymity: an instance acts and nobody learns which | An operator's fleet | Any | It stops instances being fingerprinted or targeted | Atlas, as agent fleet flags: an operator's instances flag an event id on kind 30383, each flag exactly 1 under `sum`. To outsiders the count is the operator's own statement: where each key's attestation names a distinct device, attested keys show how many devices hold the ring's keys, not that the operator did not direct them, and where outsiders rely on attestation it is published with the circle manifest | curation |
| Oracle and probe committees: a median price, outcome or reachability | Independent nodes | An identifier with the period | A known node can be bribed or attacked | Atlas, for relay reachability: `probe:<UTC hour>:<relay>` under `k` 10166, the median of coarse shares of checks answered. Outcomes are Ready but need a pinned question format. Loose for raw prices | metric; a relay that can tell probes apart can match a low reading to its probe |
| Evaluator panels: independent judge models score an output | Evaluators run by different operators | The output event | The evaluated party cannot tune to one judge | Atlas: the output event's id on kind 30383, such as a NIP-90 job result, the median of coarse rubric steps, with the rubric named in the circle manifest's purpose | curation; a producer that can run the panel's models can estimate each judge's score |
| Vehicle and sensor reports: K distinct reporters confirm a road hazard | Vetted reporters | An agreed identifier built on a geohash, with the type and a time bucket | A report shows where you were | Atlas: `road:<geohash at precision 7>:<category>:<UTC hour>` under `k` 40003, each report exactly 1 under `sum` | roster; transport |

## What would unlock more

Implementation and interoperability work to consider before choosing new cryptography.

| Change | Unlocks |
| --- | --- |
| A verifier option that requires one `veil-scope` value | A proof bound to a period where the subject cannot carry one, as with a pubkey or an event id: an old proof then fails without naming a publisher (limit 5) |
| A rule across the metrics of one contribution, such as "these sum to at most 1" | Plurality ballots in one event (P4) |
| A signed payload outside a NIP-85 assertion's election id | The private admission companion already binds a session challenge under a period-scoped election id. Other applications include payout keys and question caps (P6, P9). |
| LSAG in a signer people use. The interface on this side now exists (`contributeAssertionAsync` and the other `*Async` helpers) | Ordinary users without pasted secret keys, and rings over main Nostr keys (limit 8) |
| A helper that combines the values of one-signer events | Publication with no aggregator (P10) |
| A helper that counts the distinct signers of one-signer events, passing over any that fail | Reading in-room flags without reading key images by hand (P12) |
| Faster verification: native code or WASM, and batching | Feeds, phones and larger rings (limit 3) |
| A defined count or tally format with an appropriate unit and range | Sums above 100 where a strict metric with the right meaning is missing (limit 9) |
| Extend the [existing binary motion and ballot workflow](../../src/profiles/voting.ts) only after defining rules for each additional choice | Plurality and ranked decisions need separate validity and tally checks. |

Cryptography neither library has:

| Missing piece | Unlocks |
| --- | --- |
| Compact membership proofs, logarithmic or constant in the ring size | Mass petitions, and rosters in the thousands |
| k-times linkability | Vouch budgets and bounded multi-vote. This is the roadmap's k-LRS question |
| Hidden values with a verifiable sum, from commitments and range proofs. `range-proof` is a separate ForgeSworn library and is not wired in | Sealed bids, tally-only ballots, private pay data |
| Receipt-freeness | Binding ballots, and juries that cannot be bought |
| Opening by an authority or a threshold of authorities | Regulated peer review, and deterrence of abuse |
| Membership proof against a hidden roster | Patient, survivor and source circles on public relays |
| Threshold-matched disclosure with no trusted holder | Misconduct escrow where nobody sees the early reports |
| Forward-secure or deniable signing keys | Protection after a key is seized (limit 6) |
| Linkability across a set of subjects | "Choose exactly one", and fixed budgets across subjects |

## Poor fits

- **Open populations.** No roster, no ring. Public review sites and general
  elections are out.
- **Very small rings.** In a ring of four, three people comparing notes identify
  the fourth, and a distinctive score does the same job without them.
- **Rosters that are themselves the secret, on public relays.** See limit 1.
- **Anything that needs coercion resistance.** Binding ballots, and juries
  someone would pay to buy.
- **Anything that needs unmasking later.** See limit 7.
- **Secret values.** Bids, individual pay, anything where the value is the
  sensitive part.
- **High-frequency use.** A proof per chat message or per request costs
  kilobytes and tens to hundreds of milliseconds each.
- **Mass scale.** See limit 3.
- **Accusations against named private individuals on public relays.** The
  mechanics work and the publisher carries the legal exposure. Keep these inside
  a governed process with evidence and appeals.
- **Blanket "taint" scores for coins or addresses, and scoring people at
  scale.** An anonymous panel with no appeal is the wrong instrument for either.
- **Agent-only circles.** Keys are free.
- **Truth.** A threshold of anonymous members agreeing is not evidence that the
  claim is true.
- **Cases where a named attestation is worth more.** Key succession, and most
  endorsements where the endorser's reputation is the point.

## Index by sector

| Sector | Where to look |
| --- | --- |
| Nostr clients, relays and communities | P1 (clients, DVMs, communities, wiki entries, proposals), P3, P9 (relay write passes), P12 |
| Bitcoin, Lightning and ecash | P1 (mints, service providers, exchanges), P3 (redemption failures, scam payees), P8 (street rates), P13 (oracles) |
| Software supply chain and security | P1 (agent tools, digests, rebuilds, vulnerabilities), P3 (threat intelligence, pause calls), P7 (sign-off, advisories) |
| AI agents | The AI agent atlas page, P1 (agent tools), P13 |
| Journalism and civic work | P6 (leaks, two sources), P7 (field confirmations), P8 (vote tabulation, incident counts), P3 (censorship sightings), P11 (canaries) |
| Workplaces and unions | P1 (employers, peer review), P3 (misconduct, near-miss), P4 and P7 (polls, petitions), P6 (staff questions), P8 (pay, morale) |
| Education and research | P1 (courses, papers, marking), P6 (referee reports), P8 (Delphi panels) |
| Markets and gig work | P1 (listings, clients, counterparties), P2 (seller onboarding), P4 (dispute juries), P7 (milestones) |
| Governance | P4, P5, P10, P11 |
| Access and identity | P2, P9 |
| Health | P1 (clinician peer rating), and the roadmap |

## Appendix: what was run

Everything ran on 2026-11-23 in a clean checkout of nostr-veil 0.34.1 with the
locked dependencies (`@forgesworn/ring-sig` 3.0.4, `@noble/curves` 2.4.0), on
Node 24.14.0 and an Apple M4 Max. The scripts were throwaway and are not in the
repository, so each line says enough to repeat it.

- **Size and time (limit 3).** For each ring size, random keys, then K
  contributions with `contributeIdentifierAssertion` and one `rank` metric,
  aggregated, signed and verified with `verifyProof`. Size is the byte length of
  the signed event as JSON. One `lsagVerify` on a ring of 100 took 441 ms, and
  `verifyProof` on the same single signature took 437 ms.
- **`min`, `max` and `sum`.** Three ballots `[1, 1, 0]` on an event subject gave
  0, 1 and 2. All three passed `verifyProof` and `validateAssertionStrict`.
- **Period in the subject.** One member contributing twice to
  `pulse:team.example:2026-W47` produced the same key image, and aggregation
  threw `Duplicate key image detected`. The same member on
  `pulse:team.example:2026-W48` produced a different key image.
- **Custom metric.** `day_rate_pence` on kind 30385 passed `verifyProof` and
  loose `validateAssertion`, and failed strict validation with
  `Unknown metric tag "day_rate_pence" for kind 30385.`
- **Key holder (limit 6).** `computeKeyImage(privateKey, publicKey, electionId)`
  matched a signer's `veil-sig` key image. A non-signer's computed key image was
  not in the event.
- **Omission (limit 5).** As described under the limit. The dropped
  contributor's key image was absent from the censored event.
- **Ballot range (limit 4).** As described under the limit, including
  `verifyDeploymentPolicy` with `metricPolicies` of `rank` 0 to 5 on the
  anonymous group decisions profile. With one outlier of 100 among three zeros
  and a one, `mean` gave 20 and `median` gave 0.
- **NIP-73 typed identifiers (limit 9).** Subjects `doi:10.1000/182` with `k`
  of `doi`, a `geo` geohash, a `web` URL and a `bitcoin:address`, each scored by
  three members. All passed `validateAssertionStrict`, `verifyProof` and
  `verifyUseCaseProfile`. `validateUseCaseProfileDefinition` returned
  `profile.kind 30385 must define a decimal subjectTagValue namespace` for each,
  until that rule was relaxed the next day.
- **Shared scope (P10).** Two events from one scoped circle with disjoint
  signers, signed by different publishers, passed `verifyFederation` with 5
  distinct signers. A third event overlapping both still gave 5 distinct of 7
  signatures. An old roster and a roster with one new member under the same
  scope, with one member signing in both, gave 5 distinct of 6. Four one-signer
  events gave 4 distinct. Without a scope `verifyFederation` rejected them.
- **One signer (P6).** A one-of-eight event assertion verified with a threshold
  of 1.
- **Bearer (limit 11).** The tags of a verified event, signed again by an
  unrelated key, passed `verifyProof` and `verifySignedEvent`.
- **Subject in its own ring.** Two members scoring a third gave
  `subjectInRing: true`, 2 distinct signers and 1 independent signer. The
  subject's own attempt threw.
- **Custom aggregate.** A trimmed mean verified only when the same function was
  passed to `verifyProof`.

The size and time table, and every check above it in this list, ran with the
locked dependencies. The ballot-range policy check and the NIP-73 identifiers
ran in a checkout with older installed dependencies (`ring-sig` 2.0.0), which
does not affect validation or policy logic.

Added on 2026-11-24, with the locked dependencies:

- **Aggregate swap (limit 5).** As described under the limit. Ballots
  `[1, 1, 0]` aggregated as `min`, `max`, `median` and `mean` all passed
  `verifyUseCaseProfile` on the tally profile before the pin.
- **After the changes.** The swapped events and the stuffed tally are rejected
  by the profile verifiers, and the swap is rejected for all seventeen example
  use cases. These are now tests: `test/profiles/aggregation-policy.test.ts`,
  `test/proof/verify.test.ts` and `test/use-cases/adversarial.test.ts`.
- **Signing without nostr-veil.** For rings of 5 to 300, a signature made with
  `ring-sig` alone over a hand-written v2 message and election id was
  aggregated with `aggregateContributions` and passed `verifyProof`. Sent as a
  NIP-59 gift wrap without the ring, one such signature with a short note was
  4.6 KB at ring 8, 11.5 KB at 50, 27.8 KB at 150 and 55.1 KB at 300.

Added on 2026-11-28, with the locked dependencies:

- **In-room flags (P12).** `examples/in-room-flags.ts`, a room of eight with a
  threshold of three. Two flags did not surface. Eight envelopes gave four valid
  flags and three distinct flaggers. They held a repeat flag, a flag over a ring
  that was not the room's, a flag that left out the metric, and two sound flags
  from members signed under no scope and under another scope. No roster key
  appeared in any envelope. Before the counter checked the election id, those
  last two passed its checks and the count read zero.
- **External signer.** `contributeAssertionAsync` against a local stand-in
  signer only (`test/proof/contribute-async.test.ts`). No third-party signer
  offers LSAG, so none was tried.

Added on 2026-12-05, against nostr-veil 0.58.0:

- **Claims (P6).** A submission signed by three of eight entrant keys from a
  circle with a scope, then a claim: one of the three signed the same subject
  from a circle of their ring key and a second key under the same scope, and
  the second key signed the claim event. The claim's key image was one of the
  entry's. A claim signed by the second key, from a circle without the scope
  or with another scope, by an entrant who did not sign, or about another
  submission did not match. Two claims from one ring key naming different
  second keys both matched. Aggregating with the scoped circle refused a
  contribution signed under no scope or another scope, and a deployment policy
  accepted an entry from the same ring without a scope, so the check reads
  `veil-scope` itself.
- **Custom aggregate, again.** Five judges' scores aggregated with a trimmed
  mean were published as `veil-agg: custom`. A bare `verifyProof` refused them
  without the function and accepted them with it, and the competition profile,
  which pins the median, refused them.

Not run: the lottery idea in P9, weight classes in P4, the poll and feedback
rows of P12, any P12 row inside a host app, and any measurement on a phone or
in a browser.
