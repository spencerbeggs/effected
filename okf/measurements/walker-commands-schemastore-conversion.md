---
type: Measurement
title: Converting walker, commands and schemastore took the kit from 28 converted packages to 31 and cut their one-member bundles by 38 to 54 percent under rolldown
description: "Measured 2027-01-01 from base ab4e48eb7 on walker, commands and schemastore: converted packages went from 28 to 31, the kit's span count stayed at 673, 7 budget entries were added, and a root import of one member fell by 38 to 54 percent under rolldown, while under esbuild only OutputVeil fell and the others grew by up to 5 percent."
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
  at: 2027-01-02T00:48:45Z
x-okfit-integrity:
  generated:
    body: e6bb995550f01649
---

# Converting walker, commands and schemastore took the kit from 28 converted packages to 31 and cut their one-member bundles by 38 to 54 percent under rolldown

## Inputs

`walker`, `commands` and `schemastore` were converted to [the module shape](../conventions/module-shape.md) by [the runbook](../runbooks/convert-a-package.md). "Before" is commit `ab4e48eb7`. "After" is commit `ec3646853`, the last of the conversions and their review fixes. It follows [the second leaves' measurement](second-leaves-conversion.md), which has an earlier base.

Two things besides the shape changed between the two commits, and the sizes include them: `commands`' `Run.exitCode` and `Run.succeeds` no longer fail on output past the cap, and three of its internal error classes were renamed. The source of the kit packages these three inline (`source`, `telemetry`, `glob` and `semver`) is the same at both.

## Method

- **Source files and lines**: `git ls-tree -r --name-only ab4e48eb7 packages/<pkg>/src` with `git show` of each file through `wc -l` before, and `git ls-files packages/<pkg>/src` with `wc -l` after. Comments are included.
- **Modules**: the `export * as` lines of `src/index.ts`, and of `src/node.ts` and `src/testing.ts` where they exist, by `grep -c`.
- **Converted packages**: the manifests under `packages/` whose `exports` has `"./*"`, read with `git show` at both commits.
- **Importer files**: `git grep -lE '(from|import\()[[:space:]]*\(?"@effected/<pkg>("|/)' ab4e48eb7 -- packages __test__ lib ':!*.md' ':!packages/<pkg>'`. The pattern also finds a specifier in a comment or a string.
- **Codemod counts**: what `pnpm convert:imports --table <table> --write` printed, recorded as each conversion ran.[^codemod] Listed is rewritten plus refused.
- **Spans**: the rows of the first table of the package's generated span page at both commits. `pnpm spans:check` prints the kit's total, and was run at both.
- **Sizes after**: `pnpm bundle:budgets`. It bundles a consumer of one member from the built package with `effect` external and prints minified bytes, not compressed.[^bundle-budgets]
- **Sizes before**: the base was checked out in a temporary worktree, installed with `pnpm install --frozen-lockfile` and built with `pnpm build --filter "@effected/<pkg>..."` for the three, which turbo answered from its cache for that source. A script then called `measure(budget, root)` of the same `lib/scripts/bundle-budgets.ts` with that checkout as `root`, the entry `.` and the member's name, which was the same at both commits. Run on the branch too, it gave the numbers `pnpm bundle:budgets` prints, and the root size of `OutputVeil.veil`, which has no root budget. The packages had no budget at the base.
- **Budget entries**: the length of `lib/configs/bundle-budgets.json` at both commits, by `jq length`.[^budgets]

## Results

### Packages

| Package | Source files, before and after | Source lines, before and after | Modules | Importer files | Spans, before and after |
| --- | --- | --- | --- | --- | --- |
| `walker` | 19, 20 | 5,030, 4,991 | 8, and 1 behind `./node` | 21 | 7, 7 |
| `commands` | 30, 40 | 8,169, 8,371 | 13, 4 behind `./node` and 1 behind `./testing` | 52 | 18, 18 |
| `schemastore` | 22, 23 | 5,638, 5,682 | 18 | 34 | 6, 6 |

`walker` and `commands` each retired a `./node-sync` entry for `./node`. `commands` keeps `./node-bounded`, [by decision](../decisions/commands-node-bounded-entry.md). Of `schemastore`'s 34 files, 19 are in `engine`.

The kit's span count was 673 before and after. The upgrade ledger gained entries `0251` to `0263`: 9 that the compiler shows and 4 that only a run does, one for the output cap and one for each renamed error class.[^ledger]

### Codemod

| Package | Listed | Rewritten | Untouched | Refused |
| --- | --- | --- | --- | --- |
| `walker` | 21 | 20 | 26 | 1 |
| `commands` | 46 | 45 | 59 | 1 |
| `schemastore` | 31 | 28 | 25 | 3 |

The refused file of `walker` and that of `commands` each hold a dynamic `import()`. Two of `schemastore`'s three are `@effected/plugin`'s re-exports, and the third is a test in `engine`. All five were converted by hand.

### Sizes

Each cell is rolldown, then esbuild.

| Member | Before, root | After, root | After, subpath |
| --- | --- | --- | --- |
| `walker` `PosixPath.relative` | 4,353 / 4,367 | 2,548 / 4,380 | 2,548 / 2,552 |
| `commands` `Run.text` | 22,688 / 22,844 | 14,151 / 23,070 | 14,151 / 14,719 |
| `commands` `OutputVeil.veil` | 7,447 / 7,391 | 3,434 / 3,522 | 3,434 / 3,151 |
| `schemastore` `CanonicalJson.serializeResult` | 3,091 / 3,036 | 1,679 / 3,181 | 1,679 / 1,658 |

No "before" exists for a subpath, because none of the three published one for a module.

### Budgets

The budgets went from 67 entries to 74: two each for `walker` and `schemastore` and three for `commands`.[^budgets]

## What it rules in or out

- **Rolldown gains at the root with no change of import path**, as in the earlier waves: between 38 percent (`Run.text`) and 54 percent (`OutputVeil.veil`).
- **An esbuild consumer gains by changing to the subpath.** From the root, three of the four members are slightly larger than before, by up to 5 percent, because esbuild ships the whole namespace. By subpath all four are smaller than before, by 36 to 57 percent.
- **A module of free functions helps most where it held a class of statics.** All four members were statics of such a class.

Not measured: the published packages' sizes, the carrier `@effected/plugin`'s size, build time, any consumer outside this repository and bundlers other than rolldown and esbuild.

[^bundle-budgets]: `lib/scripts/bundle-budgets.ts`: its header, `measure`.
[^budgets]: `lib/configs/bundle-budgets.json`: the entries at `ab4e48eb7` and after.
[^codemod]: `lib/scripts/convert-imports.ts`: its header and what the command prints.
[^ledger]: `plugin/skills/upgrade/references/ledger`: the files `0251` to `0263`.
