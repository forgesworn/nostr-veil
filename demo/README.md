# Nostr Veil website

From the repository root, run `npm ci`, `npm --prefix demo ci` and
`npm run demo` to start Vite. The demo uses the local library source.

## Try a proof

1. Vote on the meetup. A worker generates six fresh test keys and an
   organiser key, then simulates a round with three signed votes.
2. Choose **Inspect proof** and **Change tally**. The organiser signs the
   changed total too. The verifier rejects it because the votes disagree.
3. Open **Verify it yourself** to download the current proof and run the
   included Node example in a separate project with the published package.
   Restore the tally and repeat to compare both outcomes.

The two simulated votes are always one yes and one no. Sharing the original
total reveals the visitor’s answer. This exercise demonstrates signature
checks. A real group must agree on eligibility, the roster, the organiser
and the motion independently. The enrolment exercise at `?join` shows how
a roster changes and why a reader must decide which one to accept.

## Veil in action

Open `#requests` to try the [KithMoot collective requests pilot](https://github.com/forgesworn/kithmoot/releases/tag/veil-collective-requests-v0.1.1).
The browser generates eight disposable member keys, a keeper key and an
operator key. Request a written recap twice with the same key. Then add
two more keys. The host panel shows a prompt once three distinct keys
support the same request. A break or follow-up needs three too. Asking
for a secret ballot needs five and never starts a vote.

Switch choices to compare independent counts. Try a completed proof
against another choice and after expiry. The worker checks both cases
alongside the original result. **View signed evidence** exports only
the signed proposal and its signed Veil result. The [request format](https://github.com/forgesworn/kithmoot/blob/c5c8284a3247ad0f5e3811b8b14f2524031fcd4e/docs/collective-requests.md#request-format-and-lifetime)
defines the subject for each choice. The exercise uses a paused clock
and simulated room and ticket identifiers. **New round** discards the
worker and all four results.

The pilot is off by default and limited to synthetic rehearsals. In the
pilot the room sees no interim count. The operator can see even a lone
request and could link it to connection details. A ticket holder sees
the roster and can keep completed proofs. The website simulates all roles
locally and never contacts a KithMoot node.

Search includes the pilot, the joint workshop, the newsroom, joining a
ring and the lab. Their links appear separately from the 75 supported
profiles. For example, search for `recap` to compare the KithMoot
workflow with the joint statement proof it uses.

## Research lab

Use Node 24 for the development dependencies. Open `?research` to compare
a signed NIP-85 rating with its Veil proof. Try `?research=inclusion`,
`?research=blind`, `?research=hidden`, `?research=roster`, `?research=confidential`
or `?research=scale` to run one of the six research prototypes.
A worker generates test keys or checks saved synthetic evidence. A failed check or worker
load must show no result and allow a fresh run. See the [research roadmap](../docs/research/README.md)
for the trust assumptions and the tests required before real use.

## Build and check the offline edition

Run `npm --prefix demo run build`. The production site in `demo/dist/`
includes a download link to `demo/dist/use-cases/veil.html`. Copy that one
file to another machine and open it in a browser. It includes the practice
vote, collective requests, enrolment, all working examples, the research lab, fonts and workers. Links to guides,
source, the original newsroom demo, video and workshop go online. The
workshop also has its own separate offline downloads.

Vite loads each example on demand. For the portable file,
`build-portable.mjs` bundles the same recipes into a worker and runs only
the selected recipe. When adding an example, update `src/site/catalogue.ts`
and check both editions.

Run `VEIL_DEMO_BROWSER_CHANNEL=chrome npm run test:demo -- --workers=2`
with Chrome installed. Playwright builds and serves the site, downloads
the portable file and opens it with networking disabled. Both editions
must verify each example and reject a changed result.
