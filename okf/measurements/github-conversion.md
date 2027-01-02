---
type: Measurement
title: Converting github cut its token client bundle by 4,651 bytes under rolldown and 2,455 under esbuild
description: "Measured 2027-01-02 from base 7fa663f6d on github: a root import of GitHubClient.layerFromToken went from 43,764 to 39,113 minified bytes under rolldown and from 44,879 to 42,424 under esbuild, moving the test clients behind ./testing alone took about 2,300 bytes under each, a subpath import is 40,387 under esbuild, the kit's converted packages went from 31 to 32 and no span moved."
status: stable
stale_after: "2027-07-02T00:00:00Z"
tags:
  - architecture
  - bundle
sources:
  - id: wave-records
    resource: the controller's ledger and the implementers' reports of the conversion, kept beside the plan and not committed, 2027-01-02
    last_modified: "2027-01-02T00:00:00Z"
  - id: plan
    resource: the conversion's plan, not committed, 2027-01-02
    last_modified: "2027-01-02T00:00:00Z"
  - id: bundle-budgets
    resource: ../../lib/scripts/bundle-budgets.ts
  - id: budgets
    resource: ../../lib/configs/bundle-budgets.json
  - id: built-package-test
    resource: ../../packages/github/__test__/integration/built-package.int.test.ts
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T11:39:34Z
x-okfit-integrity:
  generated:
    body: 5c8b94b2e0e7c122
---

# Converting github cut its token client bundle by 4,651 bytes under rolldown and 2,455 under esbuild

## Inputs

`@effected/github` was converted to [the module shape](../conventions/module-shape.md) by [the runbook](../runbooks/convert-a-package.md), from commit `7fa663f6d`.[^wave-records] It became the 32nd converted package, counted by the manifests that declare `"./*"`. The conversion made 39 modules, put the two test clients behind `./testing`, and added four modules: `RetryPolicy`, `PageOptions`, `BotIdentity` and `RepositoryPatch`. It also carried API changes of its own, so the sizes below are of the whole branch and not of the change of shape alone.

## Method

- **Sizes** are minified bytes, not compressed, of a consumer of one member bundled from the built package with `effect` external, as `measure` of `lib/scripts/bundle-budgets.ts` does.[^bundle-budgets] Each cell is rolldown, then esbuild.
- **Before** is the root import measured on the same `packages/github` tree as the base, as the plan records it.[^plan] **The steps between** are the figures each task's report printed with `pnpm bundle:budgets`.[^wave-records] **After** was printed again by `pnpm bundle:budgets` on 2027-01-02.
- **The root and subpath difference** was taken from esbuild's metafile of the two one-member consumers, over the built packages.
- **Build time** is one forced run of `pnpm build --filter @effected/github --force` on 2027-01-02, on a Mac, reading what the builder and turbo printed.
- **Spans** are the rows of the first table of the generated span page, and the total `pnpm spans:check` prints.

## Results

### Sizes

| Member | Before | After | Limit before | Limit after |
| --- | --- | --- | --- | --- |
| `GitHubClient.layerFromToken`, root | 43,764 / 44,879 | 39,113 / 42,424 | 44,500 / 45,500 | 40,000 / 43,000 |
| `layerFromToken`, `./GitHubClient` | none | 39,113 / 40,387 | none | 40,000 / 41,000 |
| `none`, `./RetryPolicy` | none | 1,202 / 1,134 | none | 2,000 / 2,000 |

"None" means the subpath or the budget line did not exist. The limits are those of `lib/configs/bundle-budgets.json`.[^budgets]

### The root member, step by step

| After | rolldown | esbuild |
| --- | --- | --- |
| Base | 43,764 | 44,879 |
| A document built in one typed call | 43,996 | 45,182 |
| Its review fix | 44,012 | 45,203 |
| New value modules and declarations moved to `internal/` | 44,022 | 45,364 |
| The error, GraphQL, route and grammar modules converted | 43,339 | 44,695 |
| The test clients moved behind `./testing` | 41,024 | 42,387 |
| The client converted and the manifest flipped | 39,113 | 42,424 |

The 45,364 left 136 bytes under the esbuild limit of the time. The module conversions between the fifth row and the sixth did not move either figure.

### Root against subpath

Under rolldown the two imports are equal. Under esbuild the root one is 2,037 bytes larger:

- The built `GitHubClient.js` contributes 1,081 bytes through the root and 293 by subpath, because esbuild keeps every export of a namespace reached through `export * as`, `makeTest` and `layerTest` included.
- That keeps `internal/clientDouble.js` (886 bytes) and `internal/unstubbed.js` (152 bytes), which the subpath consumer drops.
- The remaining 211 bytes are small differences in other files and in the bundle's own import lines.

### Modules, spans, tests and build

| What | Value |
| --- | --- |
| Public modules, and special entry modules | 39, and 2 behind `./testing` |
| Converted packages in the kit | 31 before, 32 after |
| `github` spans, before and after | 135, 135 |
| Kit span total | 671 through the branch |
| Importer files rewritten by the codemod | 11, all in `github-actions` |
| Upgrade-ledger entries written | `0289` to `0295` |
| `github` test cases, hostile file apart | 1,431 in 84 files at the end; 1,260 after the first task |
| Build of `github`, forced | 4.1 s in the builder, 8.6 s for turbo's 8 tasks |

The built package is held by a test of six cases: the published `exports`, both files of every export, what `GitHubClient.js` does not reach, one instance across entries, a consumer's run and a consumer's typecheck.[^built-package-test]

## What it rules in or out

- **Moving test code off the main entry is the largest single saving.** The move alone took 2,315 bytes under rolldown and 2,308 under esbuild from a consumer that uses only a token.
- **A subpath import still matters under esbuild after the conversion**, by 2,037 bytes here.
- **The light split is real.** `RetryPolicy.none` is about 1.2 KB, and its budget line holds that it reaches neither the client nor the signer.
- **Converting modules moved the two bundlers differently.** Converting the error, GraphQL, route and grammar modules took 683 bytes under rolldown and 669 under esbuild. Converting the client and flipping the manifest took 1,911 under rolldown and added 37 under esbuild.
- **The three steps before any conversion grew the member** by 258 bytes under rolldown and 485 under esbuild. They were an API change, its review fix, and new value modules with declarations moved to `internal/`.

Not measured: the build time before the conversion, any size compressed, a consumer outside this repository, and bundlers other than rolldown and esbuild.

[^wave-records]: The ledger and reports of the conversion, 2027-01-02.
[^plan]: The plan of the conversion, its budget task: the root line as it measured when the plan was written.
[^bundle-budgets]: `lib/scripts/bundle-budgets.ts`: its header and `measure`.
[^budgets]: `lib/configs/bundle-budgets.json`: the three `@effected/github` entries.
[^built-package-test]: `packages/github/__test__/integration/built-package.int.test.ts`.
