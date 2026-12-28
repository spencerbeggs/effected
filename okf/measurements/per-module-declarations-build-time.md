---
type: Measurement
title: Per-module declarations and pure marks cut the kit's forced full build from about 107 s to 70 s, with no package slower
description: "Measured 2026-12-27 on one 14-core Mac: with every package but two publishing one .d.ts per source module and pure-call marks, three forced full builds took 68.9 to 70.7 s against 106.8 to 109.5 s, no package's build task was slower beyond the spread of three runs, declarations grew 1.9% in bytes and from 109 to 891 files, and minified rolldown consumer bundles grew mostly by the size of the retained pure comments."
status: draft
stale_after: 2027-03-27T00:00:00Z
tags:
  - performance
  - bundle
  - ci
sources:
  - id: local-runs
    resource: local forced turbo builds, size counts and consumer bundles of the kit before and after the switch, one machine
    last_modified: 2026-12-27T00:00:00Z
  - id: ci-runs
    resource: GitHub Actions runs of the Silk and release workflows in effected-dev/effected, before the switch
    last_modified: 2026-12-27T00:00:00Z
  - id: kit-config
    resource: ../../effected.toml
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T00:04:01Z
x-okfit-integrity:
  generated:
    body: 44d996b88b58d2e1
---

# Per-module declarations and pure marks cut the kit's forced full build from about 107 s to 70 s, with no package slower

## Inputs

The kit's build defaults changed in the root `effected.toml`: `declarations = "modules"`, which publishes one `.d.ts` per source module where the build before published a rolled-up one per entry, and `pureCalls = true`, the pass that marks calls as pure for tree-shaking.[^kit-config] `@effected/plugin` and `@effected/pnpm-plugin-effected` are exceptions and still build rolled-up declarations without the marks. The two settings switched together, so nothing here separates the effect of one from the other.

Both sides were measured on 2026-12-27.[^local-runs]

| | Before | After |
| --- | --- | --- |
| Commit on the branch that made the switch | `1cdd7c647` | `1ef551290` |

Between the two commits no package's `src/` changed except `@effected/testing`, which gained a module. The later commit also carries a merge of `main` that changed CI and test scripts, and drops self-name declaration externals from ten packages' `effected.toml`. Those other changes are not separated from the two settings either.

The machine was a Mac16,11 (Apple M4 Pro, 14 cores, 10 performance and 4 efficiency, 64 GiB), macOS 27.3.1, Node 26.15.0, pnpm 12.31.0, turbo 2.11.17. A desktop session with editors, agent sessions and idle language servers was running, and no other build or test run was seen. A turbo remote cache was configured on both sides: `--force` skips cache reads, but a run may still upload its outputs, so wall times can include upload time.

## Method

Three forced full builds, one after another, from the workspace root:

```sh
CI=true pnpm exec turbo run build --filter='!docs' --force --summarize
```

Then one package at a time, for `files`, `github-actions`, `cli-kit` and `git`:

```sh
CI=true pnpm exec turbo run build --filter=@effected/files --force --summarize
```

Wall time is the whole command, timed outside it. A build task's duration is `execution.endTime - execution.startTime` of that task in the run's `.turbo/runs/*.json` summary. The 1-minute load average was read with `uptime` before each run. The first full run of each side started on a settled machine; the second and third started on the load the run before had left.

Declaration size is the bytes and count of every `.d.ts` under `packages/*/dist/prod/npm/pkg`, 60 packages, after the forced builds.

A consumer bundle is a two-line module, `import { X } from "<package>/dist/prod/npm/pkg/index.js"; console.log(X);`, with `X` being `AtomicFile` from `files`, `Git` from `git` and `ActionOutputs` from `github-actions`, bundled to one ESM chunk for Node with every bare import external. rolldown 1.6.0 took `platform: "node"` and `codeSplitting: false`; esbuild 0.28.2 took `bundle: true`, `platform: "node"`, `format: "esm"` and `packages: "external"`. Each ran with `minify` off and on.

## Results

### Full builds

Every run on both sides had 122 successful tasks (61 builds, 60 `types:check:src`, 1 schema build) and none cached.

| | Run 1 | Run 2 | Run 3 |
| --- | --- | --- | --- |
| Wall before, s | 109.5 | 106.8 | 107.3 |
| Load before the run | 2.92 | 10.13 | 12.13 |
| Wall after, s | 70.7 | 69.8 | 68.9 |
| Load before the run | 3.72 | 17.33 | 17.72 |
| Summed build task time before, s | 800.2 | 768.4 | 768.9 |
| Summed build task time after, s | 475.9 | 474.5 | 465.0 |
| Summed `types:check:src` time before, s | 51.0 | 50.4 | 50.0 |
| Summed `types:check:src` time after, s | 51.0 | 52.1 | 49.1 |

The spread of the three wall times is 2.7 s before and 1.8 s after. The median moved from 107.3 s to 69.8 s, 35% less. The typecheck tasks, which the switch does not touch, took about the same summed time on both sides: 50.0 to 51.0 s before and 49.1 to 52.1 s after. The load the runs left behind was higher after the switch (16 to 18 against 10 to 13), so the second and third runs after it started on a busier machine than their counterparts; why was not examined.

### Single packages

The build task is the package's own. The wall time also covers pnpm and turbo startup and the typecheck of the package and its workspace dependencies. One run each.

| Package | Build task before, s | after, s | Wall before, s | after, s | Load before, before / after |
| --- | --- | --- | --- | --- | --- |
| `files` | 4.7 | 2.7 | 6.8 | 4.9 | 3.91 / 4.60 |
| `github-actions` | 9.8 | 6.0 | 15.4 | 11.5 | 3.70 / 3.94 |
| `cli-kit` | 12.1 | 6.4 | 18.9 | 12.6 | 3.51 / 3.94 |
| `git` | 8.5 | 5.1 | 11.2 | 7.8 | 3.42 / 3.91 |

### Is any package slower

The gate was that no package builds slower than before beyond the measured variance. The rule used: take the three durations of a package's build task on each side, and call it slower only if its fastest run after is slower than its slowest run before.

**No package is slower.** 59 of the 61 build tasks are faster beyond the spread (their slowest run after beats their fastest run before). The other two overlap:

| Package | Before, s | After, s |
| --- | --- | --- |
| `@effected/plugin` | 8.4 / 8.4 / 8.6 | 8.5 / 8.5 / 8.5 |
| `@effected/ai-plugins` | 3.4 / 3.8 / 4.3 | 3.4 / 3.5 / 3.7 |

The five medians that shrank most:

| Package | Before, s | After, s | Median change, s |
| --- | --- | --- | --- |
| `@effected/workspaces` | 37.2 / 35.2 / 33.6 | 19.7 / 19.1 / 19.2 | -15.9 |
| `@effected/cli` | 28.2 / 28.7 / 27.6 | 14.9 / 15.4 / 15.0 | -13.1 |
| `@effected/markdown-lint` | 24.2 / 25.9 / 25.2 | 13.0 / 13.9 / 13.0 | -12.3 |
| `@effected/markdown` | 27.0 / 24.1 / 24.6 | 13.4 / 13.0 / 11.9 | -11.6 |
| `@effected/config-file` | 21.5 / 20.7 / 19.4 | 10.0 / 10.2 / 10.0 | -10.7 |

Only `@effected/plugin`'s median grew, by 0.1 s. The five that grew most are therefore that one and the four that shrank least:

| Package | Before, s | After, s | Median change, s |
| --- | --- | --- | --- |
| `@effected/plugin` | 8.4 / 8.4 / 8.6 | 8.5 / 8.5 / 8.5 | +0.1 |
| `@effected/ai-plugins` | 3.4 / 3.8 / 4.3 | 3.4 / 3.5 / 3.7 | -0.3 |
| `@effected/pnpm-plugin-effected` | 7.1 / 6.9 / 7.3 | 6.4 / 6.0 / 5.9 | -1.2 |
| `@effected/testing` | 4.6 / 4.5 / 4.7 | 3.2 / 3.4 / 3.2 | -1.3 |
| `@effected/crypto` | 7.4 / 6.6 / 8.0 | 5.7 / 5.8 / 4.8 | -1.7 |

Task durations are measured while other tasks run beside them, so part of a package's gain can be less contention. `@effected/pnpm-plugin-effected` still builds rolled-up declarations and its median fell 1.2 s all the same.

### Declarations

| | Before | After |
| --- | --- | --- |
| `.d.ts` bytes, 60 packages | 5,951,337 | 6,063,927 (+1.9%) |
| `.d.ts` files | 109 | 891 |
| `files` | 142,785 B in 1 | 146,857 B in 10 |
| `git` | 521,186 B in 4 | 527,146 B in 18 |
| `github-actions` | 507,524 B in 1 | 521,916 B in 39 |
| `cli-kit` | 413,303 B in 5 | 426,017 B in 54 |

Most packages grew, most of them by a few percent. `commands`, `mcp`, `memfs`, `oauth`, `schema-org`, `walker` and `workspaces` shrank: `workspaces` by the most bytes (379,282 to 347,914) and `schema-org` by the largest share (80,677 to 56,749). The two exceptions' declarations are the same size as before. `@effected/testing`'s figure includes its new module.

### Consumer bundles

Bytes, before then after.

| Import | rolldown | rolldown minified | esbuild | esbuild minified |
| --- | --- | --- | --- | --- |
| `AtomicFile` from `files` | 136,313 / 134,693 | 31,838 / 32,734 | 118,163 / 115,562 | 33,373 / 33,373 |
| `Git` from `git` | 588,868 / 590,302 | 191,055 / 194,701 | 492,036 / 492,598 | 193,039 / 193,039 |
| `ActionOutputs` from `github-actions` | 33,178 / 33,353 | 7,694 / 8,324 | 28,292 / 28,140 | 7,900 / 7,900 |

rolldown's minified output keeps the `/* @__PURE__ */` comments, and there are more of them after the switch (15 to 70 in the `files` bundle, 65 to 284 in `git`, 1 to 39 in `github-actions`). Taking those comments and the space after each out of both sides leaves 31,598 / 31,614, 190,015 / 190,157 and 7,678 / 7,700 bytes. esbuild drops the comments when minifying, and its minified sizes are unchanged to the byte.

These count only each package's own code, since its dependencies are external.

## CI before the switch

CI after the switch is not yet measured: the branch had no pull request when this was written. Measure it on that pull request's runs, comparing turbo's `Cached:` line first, because the rows differ in remote-cache hit rate. These are the rows to compare against, all on `ubuntu-latest` on 2026-12-27.[^ci-runs] The build step includes the plugin check that follows the turbo build. Six more rows from before the repository moved to `effected-dev`, three publishes and three release-PR validations, are left out because they ran under the old release workflow with another remote-cache arrangement and do not compare with these.

| Run | What | Build step, s | turbo time, s | Cached |
| --- | --- | --- | --- | --- |
| 52144235618 | release build | 567.1 | 560.9 | 0 of 122 |
| 52138194858 | release dry run, PR 1855 | 377.9 | 373.3 | 20 of 122 |
| 52141415980 | release dry run, PR 1855 | 457.8 | 450.6 | 62 of 122 |
| 52138194945 | build, PR 1855 | 423.5 | 417.9 | 29 of 122 |
| 52141416200 | build, PR 1855 | 411.7 | 404.8 | 66 of 122 |
| 52138995482 | build, PR 1856 | 439.0 | 432.0 | 61 of 122 |
| 52149813322 | build, PR 1857 | 333.8 | 326.1 | 71 of 122 |
| 52155157528 | build, PR 1858 | 313.8 | 307.2 | 30 of 122 |

## What it rules in or out

- **It rules in that the switch does not slow the kit's build as the packages are shaped today.** The full build and the four single packages are all faster, and no package's build task is slower beyond the spread.
- **It does not show that a build stays fast with every module an entry.** No kit package has been converted to one-file-per-module namespaces, so each has the entries it had before. The gate has to be measured again once one has.
- **It does not show a smaller consumer install or bundle.** Declarations are slightly larger in far more files. Unminified bundles move by under 2.5% either way, and the one consistent change under minification is rolldown keeping the added comments.
- The consumer figures measure today's package shapes. Two limits of the marks are known and were not measured here: they do not let esbuild, or rolldown with `minify: false`, drop a `Schema.Class` whose fields read `Schema.X`; and an esbuild consumer gets their benefit from subpath imports, not from a root index of `export * as X`.
- It says nothing about CI until the runs above have an after to stand beside.

[^kit-config]: `effected.toml`, the workspace root's `[package.build]` table.
[^local-runs]: Local forced builds, size counts and consumer bundles on one machine, 2026-12-27; the commands are in Method.
[^ci-runs]: GitHub Actions runs in `effected-dev/effected`, 2026-12-27; the run ids are in the table.
