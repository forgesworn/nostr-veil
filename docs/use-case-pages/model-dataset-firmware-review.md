# Model weights, data sets, and firmware images

Use this when a review circle scores a file that people will load, train on, or
flash, such as model weights, a data set, or a firmware image, and the verifier
must know the score is about the exact file it holds.

## Fit

- Status: supported today.
- NIP-85 kind: 30383 event assertion.
- Subject: the id of a NIP-94 file metadata event (kind 1063) whose `x` tag is
  the file's SHA-256.
- Canonical helper: `canonicalEventSubject`.
- Helpers: `contributeEventAssertion`, `aggregateEventContributions`.
- Proof version: v2.
- Metric: `rank` as a review score for the file, under the checklist the
  circle publishes for that class of file. The median is published.

NIP-85 has no subject route for a bare file digest, and the canonical digest
helper covers npm packages only. A kind 1063 event closes the gap: its id
commits to the SHA-256 in its `x` tag, so a score on the event id is a score on
that exact file once the verifier has hashed the file. For npm packages, use
[release, package, and maintainer reputation](./release-package-maintainer-reputation.md)
with a package digest subject.

## Subject design

- The file's publisher posts one kind 1063 event per file, with `url`, `m`, and
  `x`, and signs it. The id of that event is the subject.
- For a model or a data set made of several files, publish a manifest file
  that lists the SHA-256 of each file, describe the manifest with one kind 1063
  event, and review that. The verifier then checks every file against the
  manifest.
- A fine-tune, a quantisation, a format conversion, a new data set snapshot, or
  a patched image is a different file with another digest. Review it as a new
  subject.
- Score the file, not its publisher. If the publisher's key matters too, score
  it with a user assertion of its own.
- [Event and claim verification](./event-claim-verification.md) and
  [vulnerability confirmation before disclosure](./vulnerability-confirmation-before-disclosure.md)
  also score event ids with a median `rank`. Give this profile's circle member
  keys that no other circle uses, such as per-circle keys derived with
  nsec-tree, and name the publisher in the deployment policy's
  `acceptedPublishers`.

## What to publish

- The kind 1063 event, on the relays the circle and its verifiers use.
- A kind 30383 assertion from `aggregateEventContributions`, with `veil-agg`
  set to `median`, under a service key used for this profile only.
- The checklist reviewers complete for each class of file: for model weights,
  formats that run code when loaded, provenance, and licence; for a data set,
  personal data, licence, and signs of poisoning; for firmware, a comparison
  with the vendor's source and a check of its signature.

## Implementation recipe

1. The file's publisher posts a kind 1063 event with the file's SHA-256 in `x`.
2. Each reviewer fetches the file, checks its SHA-256 against `x`, works
   through the checklist for its class, and scores the event id with
   `contributeEventAssertion`.
3. Aggregate with the median and publish the kind 30383 assertion.
4. Before loading, training on, or flashing the file, the verifier fetches the
   kind 1063 event, recomputes its id with `computeEventId`, checks the
   publisher's signature, hashes the file, compares it with `x`, and verifies
   the assertion with `verifyUseCaseProfile`.

## Worked example

<!-- use-case-example: model-dataset-firmware-review -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30383, with `d` and `e` equal to the id of the kind 1063 event,
  recomputed with `computeEventId`.
- The kind 1063 event is signed by the publisher the policy expects, and the
  SHA-256 of the file you hold equals its `x` tag.
- `veil-agg` is `median`, the ring is a review circle accepted for this class
  of file, and `distinctSigners` meets the threshold.
- The `rank` meaning is the circle's published checklist, and the score meets
  the bar for the action.

## What this proves

- Distinct members of the review circle scored the same file metadata event,
  each counted once.
- The published median matches the signed scores.
- Proof v2 binds each score to kind 30383 and the event id, and the event id
  commits to the file's SHA-256, so with the verifier's own hash check the
  score is tied to one exact file.

## What not to claim

- Do not claim the file is safe to load or flash, has no backdoor, was lawfully
  trained or collected, or is fit for a use. The proof carries the reviewers'
  scores.
- Do not claim the score covers any other file, including another format,
  quantisation, snapshot, or patch of the same model, data set, or image.
- Do not claim the proof checked the file. Your verifier must hash it.
- Do not claim the reviewers had the expertise the class of file needs. That
  rests on the circle's admission policy.

## Failure handling

- Reject the file when its SHA-256 does not match the `x` tag, when the kind
  1063 event's id does not match the subject, or when another key signed that
  event.
- Reject assertions from unknown circles, below the threshold, or with an
  aggregate other than `median`.
- Review every new file afresh. Do not carry a score across files.
- When a reviewed file turns out to be harmful, publish a new assertion on the
  same subject with the new scores, and tell verifiers to stop using the file.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| A score can be applied to a file nobody reviewed. | Hash the file and match it to the `x` tag of the reviewed event before acting. |
| Code that runs when a model loads, poisoned or personal data, and firmware backdoors do not show in a score. | Publish the checklist for each class of file, load models in a sandbox, roll firmware out in stages, and check vendor signatures. |
| Anyone can post another kind 1063 event for the same file, with another id. | Pin the publisher's key, and accept only the event id the reviewers scored. |
| A file made of many parts can be reviewed piecemeal. | Review a manifest of every part's digest, and check each part against it. |

## Policy choices

- What must reviewers check for each class of file?
- Whose kind 1063 events does the circle review?
- What score does loading, training on, or flashing a file need?
- How are verifiers told to stop using a file found to be harmful?
