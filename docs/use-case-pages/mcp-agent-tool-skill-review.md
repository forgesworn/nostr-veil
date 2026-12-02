# MCP servers, agent tools, and skills

Use this when security reviewers want to publish a threshold score for a tool
an AI agent can be given, such as an MCP server, an agent tool package, or a
skill, without the tool's authors learning which reviewer gave which score.

## Fit

- Status: supported today.
- NIP-85 kind: 30385 identifier assertion.
- Subject examples: `npm:@example/mcp-server-files@1.4.2`,
  `package-digest:npm:@example/mcp-server-files@1.4.2:sha256:<hex>`,
  `git:https://github.com/example/agent-skills@<commit>`,
  `service:mcp:https://mcp.example.com/mcp`.
- Canonical helpers: `canonicalNpmPackageSubject`,
  `canonicalPackageDigestSubject`, `canonicalGitRepositorySubject`,
  `canonicalGithubRepositorySubject`, and `canonicalServiceSubject`.
- Helpers: `contributeIdentifierAssertion`,
  `aggregateIdentifierContributions`.
- Proof version: v2.
- Useful metrics: `rank`.

The `k` value is `40000`, a nostr-veil profile namespace with no meaning
outside this profile. NIP-73 has no type for packages or tools. The namespace
keeps tool reviews apart from release reviews of the same package, which use
`0`. Proof v2 binds `k`, so neither verifies as the other, and a reviewer who
signs both gives a different key image in each.

This is not [release, package, and maintainer reputation](./release-package-maintainer-reputation.md),
which asks whether a release is sound. This profile asks what a tool does once
an agent can call it: what its descriptions tell the model, what it reads,
writes, and sends, and which credentials it needs. Nor is it
[AI agent trust and vouching](./ai-agent-trust.md), which scores an agent's key,
not the tools the agent runs.

## Subject design

- Use kind 30385: packages, artefacts, repositories, and endpoints are external
  identifiers.
- Score an exact version, digest, or commit. A tool's descriptions and code can
  change in its next release.
- For an MCP server installed from npm, use `canonicalNpmPackageSubject`, or
  `canonicalPackageDigestSubject` when the exact tarball matters.
- For a skill or tool installed from a repository, use
  `canonicalGitRepositorySubject` or `canonicalGithubRepositorySubject` with a
  commit.
- For a remote MCP server, use `canonicalServiceSubject('mcp', url)`. Nothing
  pins what a remote server serves: it can change its tool list at any time,
  whether or not it sends `notifications/tools/list_changed`. Keep the reviewed
  tool list, and compare what the server returns from `tools/list` with it.
- The helpers cover npm, git, and service subjects. A tool published to another
  registry or as a container image needs a subject convention and a profile of
  its own.

## What to publish

- A kind 30385 assertion created with `aggregateIdentifierContributions`, with
  the canonical subject in `d` and `40000` in `k`.
- A `rank` whose meaning is stated before anyone scores: for example, the
  reviewers' confidence that the tool does only what its descriptions say,
  within the access it asks for.
- Proof v2 tags, the accepted circle policy, the threshold, an expiry, and a
  downgrade policy for tools found to misbehave.
- Tool reviews under a publisher key of their own. A NIP-85 assertion is
  addressed by its kind, its publisher, and its `d` tag, not by `k`, so one
  publisher's tool review and release review of the same package replace one
  another on relays.

## Implementation recipe

1. Pin the exact subject: a version, a digest, a commit, or an endpoint with
   its reviewed tool list.
2. Review what the agent would be given: tool names and descriptions, input
   schemas, what each tool reads, writes, and sends, and the credentials it
   needs. Read tool annotations such as `readOnlyHint` as the server's own
   claims. The MCP SDK documents them as hints that clients should not base
   tool-use decisions on when the server is untrusted.
3. Members contribute with `contributeIdentifierAssertion` under the `40000`
   namespace, and the assertion is aggregated with proof v2.
4. The agent host verifies the subject, namespace, circle, threshold, and
   freshness before it installs or enables the tool.
5. Keep sandboxing, least-privilege credentials, and human approval for
   high-risk tool calls whatever the score.

For a tool published to npm, the package checks from the release profile apply
as they are: require `npm-provenance`, `sbom`, and `vulnerability-feed` with
`packageReleaseCompanionEvidenceRequirements()`, and collect them with
`collectPackageReleaseCompanionEvidence()`.

## Worked example

<!-- use-case-example: mcp-agent-tool-skill-review -->

## What to verify

- Strict syntax and a valid proof v2.
- Kind 30385, with `d` equal to the exact subject the host is about to install
  or call, and `k` equal to `40000`.
- The circle is accepted for tool review, and `proof.distinctSigners` meets
  the threshold.
- For an npm subject, the companion evidence passes when the policy requires
  it.
- For a remote server, the tool list it returns now is the reviewed one.
- The aggregate is the median the profile pins, and the assertion is fresh.

## What this proves

- Distinct members of the accepted circle scored the same tool subject.
- The published `rank` matches the median of the signed contributions.
- Proof v2 binds the score to kind 30385, the subject, and the `40000`
  namespace, so a release review of the same package does not verify as a tool
  review.

## What not to claim

- Do not claim the tool is safe to give an agent, or free of malware. The
  proof carries the reviewers' consensus, not a scan or a sandbox.
- Do not claim a score covers another version, another artefact, or what a
  remote server serves after the review.
- Do not claim the score says anything about the agent that runs the tool, or
  that an agent's vouch says anything about its tools.

## Failure handling

- Reject unexpected subjects, wrong namespaces, unknown circles, and stale
  scores.
- Treat a new version, a changed digest, or a changed remote tool list as
  unreviewed, and ask a human before enabling it.
- Publish a downgrade when a tool is found to send data where it should not,
  hide instructions in its descriptions, or reach beyond the access it asked
  for.
- Show disagreement between reviewer circles to whoever approves the tool.

## Operational requirements

| Risk to handle | Required control |
| --- | --- |
| The proof does not inspect the tool. | Review descriptions, schemas, code, and network behaviour, and run malware and vulnerability checks, before scoring. |
| A score is not a sandbox. | Run tools with least-privilege credentials and sandboxing, and keep human approval for high-risk calls. |
| Tools change after review. | Score exact versions, digests, or commits, and compare a remote server's tool list with the reviewed one. |
| Release and tool reviews of one package share a relay address. | Publish tool reviews under their own publisher key. |

## Policy choices

- Is the subject a version, a digest, a commit, or a remote endpoint?
- What does `rank` measure?
- Which tool calls still need human approval?
- How long does a score last?
