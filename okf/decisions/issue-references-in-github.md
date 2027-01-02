---
type: Decision
title: The issue-reference grammar lives in @effected/github
description: "GitHub's issue-reference grammar is one module of @effected/github, IssueReferences, which imports nothing but effect; @effected/github-references is gone with no shim, and a consumer of the grammar alone installs github's five kit dependencies and @octokit/types, and bundles none of them."
status: draft
x-okfit-supersedes: github-references-extracted-for-install-weight.md
tags:
  - architecture
  - bundle
sources:
  - id: owner
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: 2027-01-02T00:00:00Z
  - id: manifest
    resource: ../../packages/github/package.json
    title: "The dependencies a consumer of the grammar installs"
  - id: reach
    resource: ../../packages/github/__test__/reachability.test.ts
    title: "The tests that IssueReferences reaches nothing but effect, and that nothing but the index reaches it"
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T10:29:44Z
x-okfit-integrity:
  generated:
    body: b036ecdf1f851299
---

# The issue-reference grammar lives in @effected/github

## Context

[The earlier decision](github-references-extracted-for-install-weight.md) made the grammar a package of its own because a consumer with no octokit would have installed the whole client tree for a few pure functions: `@octokit/core`, the paginator, the App JWT signer and a third-party sealed-box pair. That tree is gone. [`github` owns its REST transport](github-owns-its-rest-transport.md), [its sealed-box primitives are in-house copies](sealed-box-primitives-copied.md) and [`jwt`](../modules/jwt.md) signs over Effect's own core. What is left is five `@effected` packages, `crypto`, `http`, `jwt`, `semver` and `telemetry`, and `@octokit/types`, which ships types alone.[^manifest]

## Decision

The grammar is one module of [`@effected/github`](../modules/github.md#issue-references), `IssueReferences`, and `@effected/github-references` is removed with no shim.[^owner] The index exports it as one namespace, `IssueReferences`, and the module is also the subpath `@effected/github/IssueReferences` ([the module shape](../conventions/module-shape.md)); inside it, names the namespace already qualifies are shorter, such as `harvest`, `parseBareLine` and `closingKeywords`. The flat names `github` once re-exported are gone with [the compat re-export](github-compat-re-export-droppable.md).

The module imports nothing but `effect`, and no module of the client imports it. A test holds both directions.[^reach]

The cost is accepted: a consumer of the grammar alone, a commit-message rule or a changeset harvester, installs those five packages and `@octokit/types`. It bundles none of them.

What the earlier decision says of the grammar's place stands: a pure rule of GitHub's belongs in the kit, not in each consumer.

## Alternatives rejected

- **Keep the package.** The one thing it still gave was a smaller install, and it cost a manifest, a release and a catalog entry over three files, and a second name for six of its exports.
- **Keep three modules.** The list parser and the family table both read the keyword constants of the first file, and a reader of one dialect has to see the others to choose between them.
- **A shim package that re-exports `github`.** It would keep a retired name alive for consumers that must change their import anyway.

## Consequences

Breaking for every importer of `@effected/github-references`: the manifest entry and the import change, and the shortened names with it. The owner deprecates the npm name with a pointer to `@effected/github` at the release. A change to the grammar now versions the client's package.

[^owner]: conversation with the repository owner
[^manifest]: `packages/github/package.json`: `dependencies`
[^reach]: `packages/github/__test__/reachability.test.ts`: "the issue reference grammar reaches nothing but effect" and "no module but the entrypoint imports the issue reference grammar"
