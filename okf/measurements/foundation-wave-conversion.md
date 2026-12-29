---
type: Measurement
title: Converting five foundation packages moved no span, gave both bundlers a similar bundle from a module subpath, and needed a fix round in four of them
description: "Measured 2026-12-28 on manifest, facts, telemetry, source and memfs: a subpath import ships about the same under rolldown and esbuild while an esbuild root import ships the whole namespace, up to 9,886 bytes against 185; the span count stayed at 672, codemods rewrote 242, about 56 and 275 files, and reviews found nine Important defects over five fix rounds. Sizes before conversion exist for manifest alone."
status: draft
stale_after: 2027-06-28T00:00:00Z
tags:
  - architecture
  - bundle
sources:
  - id: wave-records
    resource: the conversion and review records of the five packages, kept beside the plan and not committed, 2026-12-28
    last_modified: 2026-12-28T00:00:00Z
  - id: bundle-budgets
    resource: ../../lib/scripts/bundle-budgets.ts
  - id: budgets
    resource: ../../lib/configs/bundle-budgets.json
generated:
  by: okfit/claude-code
  at: 2026-12-29T04:41:04Z
x-okfit-integrity:
  generated:
    body: 7229fad3e62ae280
---

# Converting five foundation packages moved no span, gave both bundlers a similar bundle from a module subpath, and needed a fix round in four of them

## Inputs

Five packages with no kit dependency, converted one after another to [the module shape](../conventions/module-shape.md) by the steps of [the runbook](../runbooks/convert-a-package.md) as the pilot had left it. Each was converted by one agent and reviewed by another.[^wave-records]

| Package | Base | Conversion | Fixes after review |
| --- | --- | --- | --- |
| `manifest` | `810ef1aaf` | `7b8cf587c` | none |
| `facts` | `91cab9f08` | `6d3c82b20` | `37e45a5ed`, `f2cefa9b3` |
| `telemetry` | `f2cefa9b3` | `1e0bfd152`, `eb509d790`, `fdbeffba6` | `0baf5afe2` |
| `source` | `fdbeffba6` | `55a4a2923` | `0587bd5be`, `0e9eb2aeb` |
| `memfs` | `3d71d7a8a` | `b3a732bb6` | `72c802db3`, `8213d4b0e` |

Each base is the parent of the conversion's first commit. The span scanner learned the new spelling in `1b6e1de1c`, before `telemetry` converted.

## Method

- **Sizes** are minified bytes of a consumer of one member, bundled from the built package with `effect` external, as `pnpm bundle:budgets` measures them.[^bundle-budgets] Members with no committed budget were measured by the same functions from a script outside the repository.
- **Spans** are the count `pnpm spans:check` prints.
- **Files rewritten** are what each codemod printed when it ran. The codemods parsed with the TypeScript 6.0.3 compiler API and were not committed.
- **Unchanged code** was checked by the reviewers, who compared files token by token, or declarations by syntax tree, before and after.
- **Findings** are those of the first review of each conversion. A fix round is one set of corrections and its re-review.

All of it ran on one machine, under load from other work.

## Results

### Modules and importers

| Package | Modules | Behind `./node` | Rewritten by a codemod | By hand |
| --- | --- | --- | --- | --- |
| `manifest` | 2 | none | none | 9 importer files and one export list, all in `bundler` |
| `facts` | 1 | none | none | none: no kit package imports it |
| `telemetry` | 5 | none | 242 of 263 files listed, 21 with no import statement, 0 refused; also 6 of its own tests | 4 files with comments, 14 tests holding specifier lists, the span scanner and its test |
| `source` | 12 | none | about 56 files in 16 packages | the refused `restore` calls, one dynamic import, 4 tests holding specifier lists |
| `memfs` | 1 | 2 | 275 of 800 files listed, 525 untouched, 0 refused: 366 import statements, 255 type uses, 1 comment | 2 files |

`facts` had two modules in its first commit and one after review. The `memfs` count includes the package's own tests. Two counts do not agree across the records: the review of `telemetry` speaks of 243 old importers where the codemod rewrote 242, and the plan had counted 248 for `telemetry` and 257 for `memfs` before the work. The records do not say how many files the `source` codemod refused.

Token comparison found 243 of 279 changed TypeScript files identical after renaming in `telemetry`, and the other 36 were read. In `memfs` 285 of 286 were identical outside their `memfs` imports, and the last was the intended change of a specifier string.

The span count was 672 before and after every conversion. None of `manifest`, `facts`, `source` and `memfs` records a span.

### Sizes before and after

Only `manifest` was measured on both sides.

| Consumer of `manifest` | rolldown | esbuild |
| --- | --- | --- |
| Before, `decodeBundleManifest` from the root | 1,751 | 1,242 |
| After, `BundleManifest.decode` from the root | 1,773 | 1,929 |
| After, `decode` from `./BundleManifest` | 1,773 | 1,274 |

### Sizes after conversion

| Member | Root, rolldown | Root, esbuild | Subpath, rolldown | Subpath, esbuild |
| --- | --- | --- | --- | --- |
| `facts` `FactGraph.make` | 9,759 | 9,876 | 9,759 | 9,595 |
| `facts` `FactGraph.label` | 160 | 9,877 | 160 | 231 |
| `facts` `FactGraph.FactCycleError` | 203 | 9,886 | 203 | 185 |
| `telemetry` `SpanSeal.seal` | 770 | 860 | 770 | 738 |
| `telemetry` `SpanVeil.veil` | 726 | 1,020 | 726 | 700 |
| `telemetry` `SpawnMetrics.observeSpawn` | 322 | 1,167 | 322 | 366 |
| `telemetry` `CauseMessage.fromUnknown` | 430 | 589 | 430 | 453 |
| `telemetry` `ErrorType.fromCause` | 359 | 491 | 359 | 359 |
| `source` `ByteOrderMark.strip` | 82 | 604 | 82 | 103 |
| `source` `LineDiff.unified` | 362 | 2,571 | 362 | 357 |
| `source` `TerminalText.jsonEscape` | 204 | 921 | 204 | 205 |
| `source` `LineIndex.make` | 2,031 | 2,170 | 2,031 | 2,032 |
| `memfs` `MemoryFileSystem.layer` | 46,484 | 59,424 | 46,484 | 51,464 |

The `facts` rows are those after its first fix round, which removed the module that held only the error. That moved the root size of `FactCycleError` under esbuild from 487 to 9,886 bytes, because the error now shares a namespace with the graph. The `source` rows for `LineIndex.make` predate the change of its constructor. Of these, `FactCycleError`, `seal`, `observeSpawn`, `unified` and `layer` have committed budgets.[^budgets]

### A special entry under esbuild

| Consumer of `./node` in `memfs` | rolldown | esbuild |
| --- | --- | --- |
| `NodeSyncFileSystem.layer` | 3,693 | 4,135 |
| `NodeDirectorySeed.read` | 4,124 | 4,267 |

The reviewer repeated the esbuild measurement separately and got 4,132 bytes for `NodeSyncFileSystem` alone, 4,264 for `NodeDirectorySeed` alone and 8,342 for both. The records do not explain the 3-byte difference. The bundle of the first holds none of the second's code.

### Review findings

| Package | Critical | Important | Minor | Fix rounds |
| --- | --- | --- | --- | --- |
| `manifest` | 0 | 0 | 6 | 0 |
| `facts` | 0 | 5 | not recorded | 2 |
| `telemetry` | 0 | 1 | 5 | 1 |
| `source` | 0 | 2 | 5 | 1 |
| `memfs` | 0 | 1 | 4 | 1 |

The Important ones:

- `facts`: three names against the ruleset (`getOrThrow`, `FactGraph.Options`, a module of errors only), a budget member that left no unused code to look for, and no ledger entry for two changed error tags.
- `telemetry`: a skill page named `ErrorText`'s member by telemetry's new name.
- `source`: an error message lost its `EditDistance.` prefix, and the package had no bundle budget.
- `memfs`: a skill page still documented the retired `node-sync` subpath.

The Minor counts of `manifest` and `telemetry` are counted from the list of findings, not stated in a review. The re-review of the `memfs` fixes closed with nothing open.

## What it rules in or out

- A module subpath gives both bundlers nearly the same bundle: the two differ by at most 71 bytes in every row but `manifest`'s, `facts`' `make` and `memfs`' `layer`. From the root, rolldown does as well and esbuild ships the whole namespace. This confirms [the pilot](files-pilot-conversion.md) on five more packages.
- A `./node` entry is no worse than the root for an esbuild consumer. esbuild drops a namespace of the entry that the consumer does not use, so the entry does not ship all its modules.
- The numbers do not say how much the conversion saved, except in `manifest`, where it saved nothing: its root consumer grew by 22 bytes under rolldown and 687 under esbuild.
- The defects that reached a review were names, prose, one string and missing records. None was in the logic of a function, so a conversion's review should read those first.

Not measured: sizes before conversion for `facts`, `telemetry`, `source` and `memfs`; build time; the size of the published package; any consumer outside this repository; bundlers other than rolldown and esbuild; and the time a conversion took.

[^wave-records]: The implementer's and reviewer's records of the five conversions, 2026-12-28.
[^bundle-budgets]: `lib/scripts/bundle-budgets.ts`: its header, `measure`.
[^budgets]: `lib/configs/bundle-budgets.json`: the entries of the five packages.
