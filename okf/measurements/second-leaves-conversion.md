---
type: Measurement
title: Converting five more leaf packages took the kit from 23 converted packages to 28 and kept two light consumers light without their own entries
description: "Measured 2026-12-31 from base 49a603436 on shell, schema-org, lsp, runtimes and env: converted packages went from 23 to 28, the kit's span count stayed at 673, 14 budget entries were added, and after schema-org and runtimes retired three lowercase entries a document consumer holds no vocabulary table and a distribution consumer no resolver, under rolldown and esbuild."
status: draft
stale_after: 2027-06-30T00:00:00Z
tags:
  - architecture
  - bundle
sources:
  - id: bundle-budgets
    resource: ../../lib/scripts/bundle-budgets.ts
  - id: budgets
    resource: ../../lib/configs/bundle-budgets.json
  - id: codemod
    resource: ../../lib/scripts/convert-imports.ts
  - id: ledger
    resource: ../../plugin/skills/upgrade/references/ledger
generated:
  by: okfit/claude-code
  at: 2027-01-01T05:02:18Z
x-okfit-integrity:
  generated:
    body: d3a2a6ed4b0f11dd
---

# Converting five more leaf packages took the kit from 23 converted packages to 28 and kept two light consumers light without their own entries

## Inputs

`shell`, `schema-org`, `lsp`, `runtimes` and `env` were converted to [the module shape](../conventions/module-shape.md) by [the runbook](../runbooks/convert-a-package.md). "Before" is commit `49a603436` and "after" is the branch head after the fix wave. The sizes before and the codemod counts were recorded by the conversions as they ran and were not measured again.

Three lowercase entries retired on the way: `./validate` of `schema-org`, and `./checksum` and `./distribution` of `runtimes`. The `GitHub.ts` of `runtimes` became two modules.

## Method

- **Source files and lines**: `git ls-tree -r --name-only 49a603436 packages/<pkg>/src` with `git show` of each file through `wc -l` before, and `git ls-files packages/<pkg>/src` with `wc -l` after. Comments are included.
- **Modules**: the `export * as` lines of `src/index.ts`, by `grep -c`. Modules behind a special entry are not counted.
- **Converted packages**: the manifests under `packages/` whose `exports` has `"./*"`, read with `git show` at both commits.
- **Importer files**: `git grep -lE '(from|import\()[[:space:]]*\(?"@effected/<pkg>("|/)' 49a603436 -- packages __test__ lib ':!*.md' ':!packages/<pkg>'`. The pattern also finds a specifier in a comment or a string.
- **Codemod counts**: what `pnpm convert:imports --table <table>` printed, recorded as each conversion ran.[^codemod] It ran without `--write` for all but `env`.
- **Spans**: the rows of the first table of the package's generated span page, its attribute table left out, at both commits. `pnpm spans:check` prints the kit's total.
- **Sizes after**: `pnpm bundle:budgets`, run on the branch head after the fix wave. It bundles a consumer of one member from the built package with `effect` external and prints minified bytes, not compressed.[^bundle-budgets]
- **Sizes before**: recorded during each conversion and not measured again here.
- **Budget entries**: the length of `lib/configs/bundle-budgets.json` at both commits, by `jq length`.[^budgets]

## Results

### Packages

| Package | Source files, before and after | Source lines, before and after | Modules in the index | Importer files | Spans, before and after |
| --- | --- | --- | --- | --- | --- |
| `shell` | 23, 35 | 7,733, 7,895 | 14 | 1 | 1, 1 |
| `schema-org` | 14, 13 | 6,179, 6,218 | 11 | 0 | 3, 3 |
| `lsp` | 17, 19 | 2,639, 2,710 | 8 | 1 | 5, 5 |
| `runtimes` | 28, 30 | 5,074, 4,979 | 11 | 0 | 8, 8 |
| `env` | 25, 25 | 3,548, 3,602 | 9 | 67 | 2, 2 |

`shell`'s importer is the benchmark worker, which loads the root with `import()` and stays on it. `lsp`'s is a TSDoc example in `kit`. Of `env`'s 67 files, 59 are in `cli-kit`, 5 in `cli` and 3 in `bundler`, and one of `bundler`'s holds the specifier as test data.

The kit's span count was 673 before and after. The wave wrote upgrade-ledger entries `0241` to `0250`: 7 that the compiler shows and 3 that only a run does, one for each error class `lsp` renamed.[^ledger]

### Codemod

| Package | Listed | Rewritten | Untouched | Refused |
| --- | --- | --- | --- | --- |
| `shell` | 1, its own fixture | 0 | not recorded | 0 |
| `schema-org` | 1, its own fixture | 0 | 15 | 1 |
| `lsp` | 3, its own fixtures | 0 | 16 | 0 |
| `runtimes` | 1, its own fixture | 0 | 11 | 1 |
| `env` | 66 | 66 | 13 | 0 |

Each fixture was already in the converted form. The two refused ones import a new module that has the name of no old export, `Thing` and `JsRuntime`.

### Sizes

Each cell is rolldown, then esbuild.

| Member | Before | After, root | After, subpath |
| --- | --- | --- | --- |
| `shell` `ShellCommand.fromSegment` | not measured | 16,390 / 19,460 | 16,400 / 15,482 |
| `shell` `ShellWord.literalWith` | not measured | 988 / 4,277 | 988 / 997 |
| `schema-org` `JsonLdDocument.buildResult` | 6,130 / 5,292 | 4,959 / 5,197 | 4,959 / 4,154 |
| `lsp` `LspFrame.encode` | 4,740 / 4,512 | 509 / 4,629 | 509 / 472 |
| `runtimes` `RuntimeDistribution.nodeResult` | 13,209 / 12,598 | 10,287 / 13,348 | 10,287 / 9,940 |
| `runtimes` `RuntimeChecksum.sha256` | not measured | 14,490 / 14,944 | 14,490 / 14,714 |
| `env` `Sgr.paint` | 514 / 535 | 420 / 636 | 420 / 440 |

"Before" is a root import, except for `RuntimeDistribution.nodeResult`, where it is the whole `RuntimeDistribution` class from the `./distribution` entry.

Two more figures were recorded during the conversions and not measured again. `schema-org`'s `Conformance.check`, which needs the vocabulary table, is 54,687 / 65,144 bytes from the root. Every member of `shell`'s `ShellScript` bundles about 68.9 KB under rolldown, its constants included, against 69.5 KB before.

### Budgets

The budgets went from 53 entries to 67: four each for `shell` and `runtimes` and two for each of the others.[^budgets]

## What it rules in or out

- **A retired entry is not needed to keep a consumer light.** The budgets of `schema-org`'s `buildResult` list strings of the vocabulary table as absent, those of `runtimes`' `nodeResult` and `sha256` the span names of the resolvers and a codename of the Node schedule, and all hold under both bundlers, from the root and by subpath. This is true of a bundled consumer alone: an unbundled import of the root loads every module.
- **esbuild pays for a namespace at the root and not by subpath**, as in [the earlier waves](small-leaves-conversion.md). `lsp`'s `encode` is 4,629 bytes from the root and 472 by subpath.
- **Rolldown gains at the root with no change of import path.** `lsp`'s `encode` fell from 4,740 to 509 bytes.
- **The shape does not help where one member reaches the engine.** Every bundle of a member of `shell`'s `ShellSyntax` or `ShellScript` holds nearly the whole package under rolldown, so nothing can be listed as absent and no budget bounds `ShellSyntax.parse`.

Not measured: `shell`'s budgeted members and `RuntimeChecksum.sha256` before the conversion, build time, the size of the published packages, any consumer outside this repository and bundlers other than rolldown and esbuild.

[^bundle-budgets]: `lib/scripts/bundle-budgets.ts`: its header, `measure`.
[^budgets]: `lib/configs/bundle-budgets.json`: the entries at `49a603436` and after.
[^codemod]: `lib/scripts/convert-imports.ts`: its header and what the command prints.
[^ledger]: `plugin/skills/upgrade/references/ledger`: the files `0241` to `0250`.
