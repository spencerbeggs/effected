---
type: Decision
title: Library tiers are retired in favour of three gates
description: "The pure, boundary and integrated classification of @effected libraries is dropped; three tests now check what a package reaches at run time and which direction its edges point."
status: draft
tags:
  - architecture
  - testing
sources:
  - id: main-entry
    resource: ../../__test__/main-entry-runtime.test.ts
  - id: index-reach
    resource: ../../__test__/index-reach.test.ts
  - id: layers
    resource: ../../lib/configs/layers.json
  - id: layering-test
    resource: ../../packages/workspaces/__test__/integration/layering.int.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T19:00:34Z
x-okfit-integrity:
  generated:
    body: ae04a097274f09c2
---

# Library tiers are retired in favour of three gates

## Context

Each library carried a tier: pure, boundary or integrated. A pure package
imported `effect` and `@effected/*` only and did no IO. A boundary package
did IO through core contracts required in `R`. An integrated package took a
runtime dependency outside `effect`.

The tiers were meant to tell a consumer what an edge on a package costs, and
to stop a heavy dependency from reaching packages that did not ask for it.
The label was a judgement recorded by hand in a table and in package notes.
No test could check it, so it drifted. It also folded two separate facts,
whether a package does IO and whether it brings an external dependency, into
one word.

## Decision

Retire the tiers. State each rule by the check that holds it. The first two
checks are root tests, run by `pnpm vitest run --project effected`. The third
is an integration test of `@effected/workspaces`, which that command does not
run.

- A library's main entry, `src/index.ts`, reaches no Node-only or Bun-only
  module or platform package.[^main-entry] `__test__/main-entry-runtime.test.ts`
  holds it. Its `EXEMPT` map lists entries allowed to, each with a reason.
  Its `KNOWN` map lists five packages that break the rule today: `app`,
  `changesets`, `sbom`, `store` and `workspaces`.
- A package's index reaches no optional peer and no heavy dependency, which is
  `typescript`.[^index-reach] `__test__/index-reach.test.ts` holds it. Its
  `KNOWN` map lists three packages that break the rule today: `bundler`,
  `cli` and `plugin`.
- Every dependency edge between kit packages sits in its layer.[^layers]
  `lib/configs/layers.json` states the layers and `LayerPolicy` reads it.
  `packages/workspaces/__test__/integration/layering.int.test.ts` checks the
  workspace against it.[^layering-test]

The `KNOWN` entries are cleared as each package is converted to per-module
exports. No entry is ever added.

The [dependency policy](../conventions/dependency-policy.md) stays. It now
says in plain words that an external runtime dependency is a recorded
decision.

## Alternatives rejected

- **Keep the tiers and add the gates.** Two statements of one rule, and only
  one of them checked.
- **Derive the tier label from the manifests.** A label says nothing the
  manifest does not, and it says nothing about what an entry reaches.

## Consequences

No gate checks that a library takes no external runtime dependency. Review
holds that rule, through the dependency policy. No gate checks that a package
does no IO; a package's own documentation states it, and its own tests hold
it where it matters.

Older decisions use the tier words. They are records of their time and keep
them.

[^main-entry]: `__test__/main-entry-runtime.test.ts`, its header, `EXEMPT` and `KNOWN`.
[^index-reach]: `__test__/index-reach.test.ts`, its header and `KNOWN`.
[^layers]: `lib/configs/layers.json`.
[^layering-test]: `packages/workspaces/__test__/integration/layering.int.test.ts`.
