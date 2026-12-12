# Can the workshop go ahead?

West and East each need three enrolled keys to support the same bicycle
repair workshop. The chairs want to check both results for themselves.
Six supporters in West alone would leave East's position unknown.

To compare this with two ordinary signed chair reports, use the
[two-reader trial guide and invitation](./trial.md). The comparison
replays the same signed cases for both readers, in opposite method orders.

## Try the workshop

Open the [live workshop](https://veil.forgesworn.dev/?workshop).
The download links below the simulation save the workshop and the
two-reader trial as separate HTML files. Each works offline.

## Build it locally

From the repository root, install the dependencies once and build the
demo and both standalone files.

```sh
npm ci
npm --prefix demo ci
npm --prefix demo run build
```

Open `demo/dist/use-cases/workshop.html` directly. Keep a copy of
`demo/dist/use-cases/workshop-trial.html` outside the build directory if a trial
is in progress. Each build generates fresh proposals.
For development, run `npm run demo` and choose **Try cross-group agreement**.

Start with **One shared signer**. Switch between **Chapter thresholds**
and **Six distinct keys**. Both chapters can pass even when one key
signed twice. Requiring six different keys changes the decision.

| Sample | Synthetic inputs | Chapter thresholds | Six distinct keys |
| --- | --- | --- | --- |
| West only | Six in West, no event from East | Waiting for East | Waiting for East |
| Uneven support | Four in West, two in East | East below threshold | East below threshold |
| Separate signers | Three in each, no repeat | Approved | Approved with six |
| One shared signer | Three in each, one repeat | Approved | Five distinct keys, declined |
| Swapped publishers | Each publisher signed the other roster's result | Invalid | Invalid |

Each change starts a new five-minute proposal with fresh keys and a fresh
nonce. The simulation creates all parties on this device. It sends no
requests to relays, uses no account and stores no keys for reuse. Anyone
can generate a successful example. It demonstrates how to check a
decision, without implying that a real group voted.

## Verify the result in another process

Under **Check the evidence**, save both JSON files. Run the following from
the repository root, substituting their paths. The check uses the current
clock. Start a fresh round if the signed window has ended.

```sh
npx tsx examples/workshop/check.ts workshop-plan.json workshop-events.json
```

Exit code 0 means approved. Code 1 means the supplied material does not
authorise the workshop. Code 2 means the command could not read the files
or its arguments. The file limit is 1 MiB each. A missing event is an
unknown position. Resubmit a complete set before the deadline if another
chapter's result arrives.

**Trust the plan separately.** The two example downloads come from the
same simulation. In practice each chair must already know the agreed plan
through an independent channel. Accepting both files from a stranger
would let that person choose every key. Check who issued the enrolment
keys, which roster each chapter approved and who may publish for it.

## Use the verifier in another application

[verify.ts](./verify.ts) is an example module. It needs no private keys.
Keep the [synthetic signers](./simulate.ts) out of the receiving application.

```ts
import { verifyWorkshop, type WorkshopPlan } from './examples/workshop/verify.js'

function canHoldWorkshop(agreed: WorkshopPlan, submitted: unknown): boolean {
  const result = verifyWorkshop(agreed, submitted, Math.floor(Date.now() / 1000))
  return result.decision === 'approved'
}
```

1. Both chairs agree on the agenda, opening time in Unix seconds, nonce,
   rule, organiser key, two circle IDs and each circle's appointed
   publisher. Use `workshopProposal(plan)` to reconstruct the exact
   kind 1 template. The organiser signs it. A changed agenda, roster
   or rule needs a fresh proposal and new signatures.
2. Each chapter checks those terms and signs positive units for the
   proposal event ID. Its publisher aggregates the v2 contributions with
   `sum` and signs the resulting kind 30383 event. The evidence object
   has a signed `proposal` and up to one event each in `west` and `east`.
3. Each reader separately checks the appointments, circles, proposal,
   time window and co-signed statement proofs. Each signature must carry
   exactly one unit. The example accepts rings of up to 32 keys. Only
   `approved` permits action. Recheck against the current clock when acting.
4. Under `chapters`, each chapter uses its own circle with no scope tag.
   The result omits a combined count. Under `six-keys`, both use
   `workshopScope(plan)` and the verifier additionally applies the
   coalition profile with both circles required and a six-key minimum.
   The same key signing in both chapters counts once across the pair.

## What the chairs still need to decide

The screen suppresses partial counts. A reader of the files can see
rosters, signature counts, values and key images. A shared public key
already reveals overlapping enrolment. The shared scope additionally
exposes repeat signing for this proposal. If only one key appears on
both rosters, a repeat can identify that signer. Use separate enrolment
keys and the chapter rule when cross-group matching is unwanted.

Keys measure participation by enrolled keys. A person may hold more
than one. Publishers can omit contributions. A valid result says nothing
about turnout, consent from everyone or complete collection. The
example has no intake service, automatic booking, appeals or persistent
decision log. A new local round cannot revoke a file already copied.

For a trial, compare this with two named chair reports. Agree who can
see the files, how to contest omissions, when to replace a proposal and
when to delete copies. If the reports are equally useful or the group
cannot accept the disclosures, keep the simpler process.
