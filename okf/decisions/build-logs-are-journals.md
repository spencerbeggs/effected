---
type: Decision
title: Build logs are two append-only journals at the workspace root, derived from a cached per-package issues.json
description: "Every package build appends to .cache/effected/build.jsonl and .cache/effected/issues.jsonl, written with @effected/jsonl and keyed by package, so a watcher has one guessable path; dist/prod/issues.json stays the artifact turbo caches, because turbo cannot restore a shared root file on a cache hit. The build journal also records each build's sizes and each action build, which is where a report's size change comes from."
status: stable
tags:
  - observability
  - dx
sources:
  - id: spec
    resource: ../../docs/superpowers/specs/2026-11-06-bundler-research.md
    title: "The bundler research report and the owner's rulings"
  - id: plan
    resource: ../../docs/superpowers/plans/2026-11-06-bundler-branch.md
    title: "Decisions this plan takes, item 4"
  - id: journal
    resource: ../../packages/bundler/src/journal/BuildJournal.ts
    title: "The build and action events, record, recordAction and previous"
  - id: action-run
    resource: ../../packages/engine/src/build/ActionRun.ts
    title: "The action line, and the journal failure an action build drops"
  - id: owner-sizes
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2026-12-03T00:00:00Z
generated:
  by: "okfit/claude-code"
  at: 2026-12-05T23:09:08Z
x-okfit-integrity:
  generated:
    body: f89af8eaa8503672
  verified:
    by: human:spencer
    at: 2026-12-10T01:35:52Z
    content: 6b25a69df31e98d0
verified:
  - by: human:spencer
    at: 2026-11-08T18:25:54Z
  - by: human:spencer
    at: 2026-12-10T01:35:52Z
---

# Build logs are two append-only journals at the workspace root, derived from a cached per-package issues.json

## Context

`dist/prod/issues.json` is load-bearing: the silk plugin's `tsdoc-diagnostics` monitor, the `tsdoctor` agent, the gate-count convention and the constructs generator all read it, with `buildOk` checked first and freshness judged by time. It has to be written on every terminal path, by atomic rename, and declared as a turbo output, so that a cache replay restores it alongside `dist`.[^spec] The owner ruled that logs live at `<root>/.cache/effected/<log-type>.*`, one location every package reads and writes, so that an agentic watcher has a guessable path.[^spec]

Those two facts pull apart. Turbo caches per package and cannot restore a root file on a cache hit, and parallel package builds share that file.[^plan]

## Decision

- **Two append-only journals under the workspace root:** `.cache/effected/build.jsonl` and `.cache/effected/issues.jsonl`, written with [`@effected/jsonl`](../modules/jsonl.md) and keyed by package.
- **A per-package `dist/prod/issues.json` remains the cached artifact,** and the journal is derived from it. The journal is a view for watchers. The package artifact is what a reader trusts for one package's result, and a cache replay restores it where a [clean log alone would prove nothing](../gotchas/turbo-cache-hit-replays-clean-log.md).
- **The build journal is also the record of sizes.** A `build` line carries an optional `sizes` field, each target group's bytes and gzip, and a build's report prints its size change against the package's last successful line. `issues.json` cannot answer that: it holds one build, and the build that replaces it is the one asking.[^journal]
- **An action build appends an `action` line to the same journal,** with its verdict and each entry's size. This reverses the earlier rule that the journals record package builds only. The owner ruled that size changes come from the journal and that an action build writes one line to it: an action has no `issues.json` and no other record of its last build, so without a line its report could never show a change.[^owner-sizes] An `action build --check` reads the journal through `BuildJournal.layerReadAt`, which creates neither the file nor its directory, and appends nothing, because a check must write nothing.
- **An action's line is best-effort and a package's is not.** A package build that cannot append fails its run, since the journal is the watcher's view of that build. An action's line only feeds a size comparison, so a journal that cannot be read or written is dropped with a debug log and the build's verdict stands.[^action-run]
- **No initialisation step.** `**/.cache` is already gitignored, and each journal's `layerAt` creates its directory and file, since `Journal.append` refuses a missing file and `Journal` creates neither on its own. The pnpm plugin has nothing to set up. A reader that must create nothing opens the build journal with `layerReadAt` instead.

## Alternatives rejected

- **A root JSONC log.** A machine-written summary gains nothing from comments, and one rewritten root document is the worst shape for parallel writers. A journal is append-only and schema-validated.
- **Per-package logs only.** Turbo would be satisfied, but a watcher would have to discover one path per package, which is what the owner's ruling exists to avoid.
- **Moving `issues.json` out of `dist` to the root.** A file outside turbo's outputs reads as "not built" after a cache hit, and its readers would have to move with it.

## Related

- [`@effected/bundler`](../modules/bundler.md) owns both journals, and [`@effected/engine`](../modules/engine.md) records to them after a build and reads the previous sizes back.
- [The build artifacts](../interfaces/build-artifacts.md) state their shape and their readers.
- [Build through turbo](../conventions/build-through-turbo-only.md) and [the cache-hit gotcha](../gotchas/turbo-cache-hit-replays-clean-log.md) state how `issues.json` is read.
- [The single build target](one-build-target-from-source-links.md) keeps `dist/prod/issues.json` in place.

[^spec]: `docs/superpowers/specs/2026-11-06-bundler-research.md`, sections 5 and 12.
[^plan]: `docs/superpowers/plans/2026-11-06-bundler-branch.md`, the section "Decisions this plan takes".
[^journal]: `packages/bundler/src/journal/BuildJournal.ts`: the `build` event's `sizes`, the `action` event, and `previous`.
[^action-run]: `packages/engine/src/build/ActionRun.ts`: the `action` line and the dropped journal failure.
[^owner-sizes]: Conversation with the repository owner, 2026-12-03: size deltas come from the journal, and `action build` writes an `action` event to it.
