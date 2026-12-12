# Would two groups act on the evidence?

This is a ten-minute comparison for two people who can each decide
whether to commit their own group's time to a joint activity. It tests
whether checking member support adds enough value to justify its costs.
A software rehearsal alone cannot answer that question.

## Invitation to send separately

> **Would you try a short exercise about planning a joint workshop?**
>
> Imagine two cycling groups deciding whether to run a repair session.
> Would a signed note from each organiser be enough? Would seeing
> evidence of support from each group change your decision?
>
> I'm looking for one person from each of two groups who helps decide
> which activities to take on. It takes about ten minutes. You can
> try a fictional example offline or ask for a walkthrough. No account,
> member list, personal keys or real booking is involved. You can skip
> any question. Nothing is submitted automatically.
>
> If you're interested, could you tell me whether you help make those
> decisions or pass this to someone who does? A simple no is useful too.

Ask permission before sending the file. Never imply another group has
agreed. If one organisation declines, leave the comparison open. Offer
a private walkthrough on separate occasions if either reader would
prefer to avoid opening a file.

## Set up

1. Ask each reader privately how they confirmed support for their last
   joint activity and whether any uncertainty changed what they did.
   A general answer is enough. Avoid collecting names or accounts of
   disputes. Explain that the exercise compares two ways of checking
   the same decision and that participation is voluntary.
2. Choose **Download the two-reader trial** below the
   [workshop](https://veil.forgesworn.dev/?workshop) or build it locally.
   Give both readers copies of **the same file**. Reader A sees the signed reports
   first. Reader B sees the member proofs first. Let each reader work
   alone. Neither needs to know the other reader's choice.
3. Explain that the three proposals are fictional. The file replays
   the checks at one minute into each signed window. Both methods
   use the same approved plan for a case. Each chapter needs three
   supporting keys. This exercise makes no combined head-count claim.
   It tests how recipients interpret evidence. It skips the real work
   of enrolling people, collecting signatures and agreeing the plan.
4. Keep the answers below out of the introduction. Let the readers
   finish independently. The final screen asks what they would actually
   use before revealing their comparison. They can share as little as
   they like. **Clear and exit** removes the in-memory answers.

## Facilitator's checks

| Case | What each method should establish | Ask afterwards |
| --- | --- | --- |
| 1 | West met the threshold. East supplied nothing. | What would you request from East? Would you interpret silence as a refusal? |
| 2 | Both chapters met their thresholds. | Could you commit your group's time now? Who else would need to agree? |
| 3 | East reported less than the required support. | What would you do if someone said their contribution had been left out? |

A signed report establishes what the designated chair stated. The member
proof checks contributions against an approved roster. The chair can
still omit evidence. A proof reader sees the roster and signature count.
Neither route establishes one key per person. Ask each reader to describe
those limits in their own words. Stop if either person expects a secret
roster or assumes every contribution must be included.

Ask what they would do if an enrolment key changed, how they would
confirm the plan independently and who would resolve a disputed result.
Ask for one concrete decision where the extra evidence would matter,
then whether they would actually schedule another **synthetic** rehearsal.
A preference alone is weak evidence of willingness to use it.

## Decide whether to continue

Keep a single joint note only with both readers' permission. Record
whether both completed, whether both understood the limits, whether
the evidence changed any decision, the principal obstacle and whether
both want another rehearsal. Omit identities, quotes, individual choices,
screenshots and keys. A two-person comparison can be recognisable even
without names. Delete the note once the next step is decided.

- **Continue with a second rehearsal** if both groups can name a useful
  decision, accept the disclosures and want to try agreeing their own
  plan with synthetic keys. Agree the roster source, publishers, appeal
  route and deletion point first.
- **Keep signed reports** if they already support the same decision
  with less work. Record that outcome as useful evidence.
- **Leave the question open** if a second group is missing, people are
  unsure, or either group needs different privacy guarantees. Repeated
  cases can be remembered. Two people cannot establish general demand.

## Rebuild locally

From a checkout with root and demo dependencies installed, run
`npm run build` followed by `npm --prefix demo run build:trial`.
Open `demo/dist/use-cases/workshop-trial.html`. Each build generates
a fresh set of test keys. Compare the proposal IDs
under **Which proposal did I check?** if the copies might differ.
The [regular demo](./README.md) uses the current clock. The comparison
uses the [replay reader](./compare.ts) and never issues a live approval.
