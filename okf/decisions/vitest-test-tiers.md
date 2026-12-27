---
type: Decision
title: The vitest suite splits into fast, e2e, okf, slow, hostile and full tiers
description: "EFFECTED_TEST_TIER takes fast, e2e, okf, slow, hostile and full, and no CI lane collects coverage; test:coverage alone holds the 50 per cent floor. fast (ci:test) builds nothing; e2e (ci:test:e2e) runs the e2e files and the files that read a build; okf (ci:okf) checks the knowledge bundle. These three are Silk workflow lanes, sharded by measured file time. hostile, slow and full run on the release pull request alone, or on dispatch. An unset tier runs everything but the hostile files."
status: stable
tags:
  - testing
  - ci
  - performance
sources:
  - id: vitest-config
    resource: ../../vitest.config.ts
  - id: test-tiers
    resource: ../../lib/scripts/test-tiers.ts
  - id: test-shards
    resource: ../../lib/scripts/test-shards.ts
  - id: ci-okf
    resource: ../../lib/scripts/ci-okf.ts
  - id: deep-tests-yml
    resource: ../../.github/workflows/deep-tests.yml
  - id: ci-hostile
    resource: ../../lib/scripts/ci-hostile.ts
  - id: full-test-projects
    resource: ../../lib/scripts/full-test-projects.ts
  - id: test-kinds-test
    resource: ../../__test__/test-kinds.test.ts
  - id: growth-control
    resource: ../../packages/testing/__test__/Growth.hostile.test.ts
  - id: root-package-json
    resource: ../../package.json
  - id: test-builds
    resource: ../../lib/scripts/test-builds.ts
  - id: vitest-setup
    resource: ../../vitest.setup.ts
  - id: owner-release-lanes
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: 2026-12-27T00:00:00Z
generated:
  by: "okfit/claude-code"
  at: 2026-12-27T18:34:18Z
x-okfit-integrity:
  generated:
    body: 16090175a14ec401
  verified:
    by: human:spencer
    at: 2026-12-15T20:28:51Z
    content: edd92815e23176f0
verified:
  - by: human:spencer
    at: 2026-11-21T19:47:49Z
  - by: human:spencer
    at: 2026-11-21T22:25:48Z
  - by: human:spencer
    at: 2026-11-24T06:19:30Z
  - by: human:spencer
    at: 2026-11-25T13:46:34Z
  - by: human:spencer
    at: 2026-11-25T21:38:57Z
  - by: human:spencer
    at: 2026-12-02T00:23:24Z
  - by: human:spencer
    at: 2026-12-03T02:31:25Z
  - by: human:spencer
    at: 2026-12-10T01:35:52Z
  - by: human:spencer
    at: 2026-12-15T20:28:51Z
---

# The vitest suite splits into fast, e2e, okf, slow, hostile and full tiers

## Context

The Silk workflow's Run Tests step took 21 minutes, and a handful of CPU-heavy files dominated it; see [the CI test-duration measurement](../measurements/ci-test-duration.md). Those files are property and fuzz sweeps, packed-install e2es and config-reload tests, and v8 coverage instrumentation made the sweeps two to three times slower while adding no coverage the rest of the suite lacked.

Two things then grew past that split. The step reached 38 minutes with 87% of the file time in one package's parity corpus, and the files that asserted an elapsed time failed two Slow Tests runs in four when another file shared the runner (#1387); see [the corpus-sample measurement](../measurements/corpus-sample-test-time.md). The first form of this decision placed those timing files with a second path list and a `timing` tier; a file's name now places it.

## Decision

`EFFECTED_TEST_TIER` selects a run. It takes `fast`, `e2e`, `okf`, `slow`, `hostile` and `full`; any other value is refused, the empty string too, so a workflow expression that expands to nothing never reads as a local run (#1424). `lib/scripts/test-tiers.ts` holds the rules and the named lists, and `vitest.config.ts` wires them to the projects it lists. Every test file is in exactly one of `fast`, `e2e`, `okf`, `slow` and `hostile`.[^test-tiers]

- **`fast`** — what `pnpm ci:test` runs: everything but the slow, e2e, build-reading, okf and hostile files, each left out of **collection** through the project's own `test.exclude`. It needs no workspace build. The depth-aware files run here at sample depth.
- **`e2e`** — what `pnpm ci:test:e2e` runs: every `*.e2e.test.{ts,tsx}` file and the `BUILD_READING_TESTS`, the files not named for it that read a build, less the slow ones.
- **`okf`** — the `OKF_TESTS`, the files that read this repository's `okf/`. `pnpm ci:okf` (`lib/scripts/ci-okf.ts`) runs `okfit validate` and then this tier, both whatever the first says.[^ci-okf]
- **`slow`** — what `pnpm ci:test:slow` runs. Each project includes only its `SLOW_TESTS` files, and a project with none is dropped.[^root-package-json]
- **`hostile`** — what `pnpm ci:test:hostile` runs, with `fileParallelism: false`. It includes every `*.hostile.test.ts` file, selected by suffix, and a project with none is dropped. These files bound how work grows with its input, and a growth ratio needs the runner to itself: run in parallel with the other slow files, they failed two of four Slow Tests runs, each just past its bound (#1387).
- **`full`** — what `pnpm ci:test:full` runs. Each project includes only its depth-aware files, the ones named `.parity.test.ts`, `.corpus.test.ts` or `.property.test.ts`, and gets `EFFECTED_TEST_DEPTH=full` in its test environment.
- **Unset** — every local run — runs everything **except the hostile files**, at sample depth. `pnpm test:hostile` runs the hostile tier and `pnpm test:full` the full tier.[^root-package-json] Only `pnpm test:coverage` collects coverage, and its 50 per cent thresholds are the one hard floor; no CI lane runs it.[^vitest-config]

To run one hostile file, set the tier on a direct vitest run: `EFFECTED_TEST_TIER=hostile pnpm vitest run <file>`. `pnpm test:hostile -- <file>` does not narrow the run, which goes on to run the whole hostile tier, and a plain `pnpm vitest run <file>` names a file the unset tier excludes, so it collects nothing and exits 1 with `Tests: 0/0`.

A tier drops a project that has none of its files, so `--project` naming such a package matches nothing and vitest stops with its no-projects error instead of passing a run of zero tests. `EFFECTED_TEST_DEPTH` is `sample` or `full`; unset is `sample`, and the config parses it on every run, so a mistyped depth stops a run whose files never read it.[^vitest-config]

### A file's kind is its suffix

`SLOW_TESTS` is a path list in `lib/scripts/test-tiers.ts`, beside `BUILD_READING_TESTS` and `OKF_TESTS`: nine files that are slow by nature (packed-install e2es, reload tests, bundle tests and sweeps), each admitted for taking about 20 seconds or more on a CI runner. The config refuses to load when a file in any of the three lists no longer exists, so a rename cannot silently drop a file from every tier, and when a listed file is hostile or in two lists, because it would run twice.[^test-tiers]

Every other placement comes from the file's name, and the root `__test__/test-kinds.test.ts` holds the names to what the files do: a test file that reaches `Growth` from [`@effected/testing`](../modules/testing.md) is named `.hostile.test.ts`, one that reaches `Depth` or `Corpus` carries a depth-aware suffix, and a file with either kind of suffix reaches the matching API. "Reaches" follows a file's relative imports inside its package's `__test__/`, so a rule test that reads its corpus through a shared harness is depth-aware.[^test-kinds-test] A file therefore cannot use the harness and sit in the wrong run, which is the guarantee the second path list gave. What a contributor does with the suffixes is in [the testing standards](../conventions/testing-standards.md).

### The hostile tag

`vitest.config.ts` gives every hostile file the `hostile` tag, which carries a 60-second test timeout. A growth check repeats its workload until it can be timed, which can outlast vitest's five-second default; the bound is the ratio, and the timeout only stops a reintroduced exponential from hanging the run.

The tag reaches a file only because the file says so: each hostile file carries a `// @module-tag hostile` line, and nothing tags a file by its name.[^vitest-config] Without the line every test in the file keeps the five-second default, and a check fails on a slow run for a reason that is not its ratio. `__test__/test-kinds.test.ts` holds each kind suffix (`e2e`, `int`, `hostile`, `parity`, `corpus`, `property`) to its tag line, and a tag line to its suffix. `Growth.hostile.test.ts` pins it: a test in a hostile file must have a timeout of 60,000 ms.[^growth-control]

### Where each tier runs

`ci:test`, `ci:test:e2e` and `ci:okf` are lanes of the Silk workflow, which the Savvy Web bot plans and dispatches. A lane takes a trailing `--shard=i/n`. `lib/scripts/test-sequencer.ts` replaces Vitest's split by path hash with `test-shards.ts`, which gives each file, slowest first, to the shard with the least measured time. Its `FILE_SECONDS` table only balances: a stale time costs time and never drops or repeats a file.[^test-shards]

The deep tiers run on no ordinary pull request. The Savvy Web bot runs them as lanes on the release pull request (`changeset-release/main`) alone, and `Savvy Web`, the one required check, answers for them.[^owner-release-lanes]

| Lane | Script | Shards |
| --- | --- | --- |
| Hostile Tests | `pnpm ci:test:hostile` | 2 |
| Slow Tests | `pnpm ci:test:slow` | 1 |
| Full-Depth Tests | `pnpm ci:test:full` | 4, always every package |
| Construct Index | `pnpm ci:construct-index` | 1 |

`.github/workflows/deep-tests.yml` starts any of the four by hand on any ref (`gh workflow run deep-tests.yml --ref <ref> -f tier=hostile`); run the hostile tier that way after touching a parser, shell or glob code.[^deep-tests-yml] For `full` it takes a `packages` input, resolved by `lib/scripts/full-test-projects.ts`: the packages named, or every package with depth-aware tests when none is named, and a name that is unknown or has no depth-aware tests fails the run.[^full-test-projects] A full dispatch that covers glob also runs its randomized comparison with minimatch (`packages/glob/__test__/differential/run.ts`), seeded with the run id so the logged command repeats it (#1476).[^deep-tests-yml]

The hostile tier runs its workers with V8's background compilation off and a larger young generation, for the reasons [the test kit](../modules/testing.md#growth) records. `lib/scripts/ci-hostile.ts` prints the growth checks nearest their bounds after every run, passed or failed, since a check's margin differs by machine and a pass does not show it.[^ci-hostile] The full tier's shards balance on a time table of their own, `FULL_DEPTH_SECONDS`.[^test-shards]

There is no nightly run: a deep-tier failure is found on the release pull request or on a dispatch.

### What each tier builds

Workspace links resolve to source, so a test needs a build only when it reads built output, and only of the package it reads. `lib/scripts/test-builds.ts` holds the lists: `READS_OWN_BUILD`, the packages whose own tests read their build, and `READS_OTHER_BUILDS`, the one project that reads another's (the plugin reads the engine's). Both the CI scripts and the pre-test build in `vitest.setup.ts` take their turbo filters from them.[^test-builds][^vitest-setup]

- `fast`, `okf`, `hostile` and `full` build nothing. The `e2e` and `slow` scripts first build the listed packages, with no dependency closure; `slow` adds `@effected/plugin...`, because the packed-install e2e packs the plugin with everything it depends on.
- The pre-test build in `vitest.setup.ts` builds only for the projects the run selects, read from the test files vitest collected before the setup ran. It adds the plugin's closure only when the packed-install e2e is among them, and builds nothing when no selected project reads a build. A watch run, or a run whose files are unknown, builds the whole list as the CI script does. So a type error mid-edit in one listed package fails only the runs that read its build (#1487).
- `__test__/reads-own-build.test.ts` scans package tests for a `dist/prod` path anchored on the test's own location and fails when the package is in neither list, or when a hostile or depth-aware file reads one itself or through a helper it imports, unless `NOT_A_BUILD_READ` names the file with a reason. It does not see a read through module resolution, so the measurement below stays the authority.

The lists were measured, not reasoned: with every `dist/prod` removed and the pre-test build off (`EFFECTED_TEST_NO_BUILD=1`), the tests that read a build fail. A runner starts from a clean checkout, so a test that comes to read a build the lists do not name fails there rather than passing on a stale one.

### Which files share a process

A process per test file is vitest's default, and it was 38% of the fast tier's worker time on a runner: about a thousand files each loading the same modules. `isolatesFiles` in `lib/scripts/test-tiers.ts` turns it off per project.[^test-tiers]

- In the fast tier and in a run with no tier, a project's files share a process.
- `@effected/bundler`, `@effected/cli-kit` and `@effected/git` keep a process per file. The first two have tests that assert on what a fresh process has or has not loaded, such as Ink not being loaded until a screen needs it. They failed when isolation was off everywhere. `@effected/git` joined them: its untrusted-mode suites mock the allow-list module (`vi.mock`) to show the second layer against real git with no switch in production code, and a module mock applies only in a process that has not loaded the real module for an earlier file.
- The hostile, slow and full tiers keep a process per file. A growth check reads the CPU time of its own process, and in the other two the time saved is not worth the risk.

A test that passes only because an earlier file left state behind is the cost of sharing. The fast tier passed with its file order shuffled under two seeds when the rule was set; a project whose tests come to depend on a fresh process joins `NEEDS_FRESH_PROCESS`.

## Why exclusion, not a tag filter

Each tier is built from per-project `include` and `exclude`, so which tier a file is in is one function of its path that `__test__/test-tiers.test.ts` can read over the real files.[^test-tiers] The config does define a tag per kind (`hostile`, which carries the timeout, and `parity`, `corpus` and `property`), but no tier is selected by a tag.

The same reasoning shapes the depth axis. The parity corpus was not moved to a tier of its own: the files stay in the fast run and read fewer inputs there, so each rule's hand-written inputs still run on every pull request.

### Time budget

On a pull request whose builds the turbo cache already holds, the Silk workflow's Code Validation job, the critical path, stays at or under 10 minutes. The budget of 8 minutes each for the slow and hostile runs was set when they ran on pull requests. Measured then on PR 1444, the three took 8, 3.6 and 5.8 minutes warm; see [the CI test-duration measurement](../measurements/ci-test-duration.md#after-the-tiers-the-construct-index-job-and-the-narrowed-build-hash). A cold run, which a change to a package the `effected` tool loads forces, took 12.9, 7 and 8.1 minutes, and is not held to the budget, since its excess is the build and not the tests.

A warm run over budget is the signal to move a file: into `SLOW_TESTS` once it takes about 20 seconds on a runner, or to a sample when it is a depth-aware sweep. Raising the budget is a decision of its own, with a measurement behind it.

## Why the release pull request

The owner decided on 2026-12-27 that the hostile, slow, full-depth and construct-index runs happen only on the release pull request.[^owner-release-lanes] An ordinary pull request waits for none of them.

The trade-off is real. The hostile tier holds the security regression suites (shell, glob and lockfile hostility), so a change that breaks one can merge to `main` and show only on the release pull request. It is caught before anything publishes, and a dispatch after touching a parser, shell or glob code catches it sooner. The full tier proves parity over a whole corpus, where the sample already catches a broken rule or parser path on the pull request.

## Alternatives rejected

- **Sharding alone, with no tiers.** The first split rejected sharding because every slow file kept its coverage cost. Shards came later, on top of the tiers and with coverage off in CI.
- **Coverage on the fast tier in CI.** The first form of this decision kept it as a gate; the lanes now run without it, and `test:coverage` holds the floor.
- **A path list for the timing files.** It worked while there were three. A list cannot stop a new growth check being written in a file that runs beside others; a suffix that a structural test enforces can.
- **A nightly run.** The release pull request and a dispatch are the only deep-tier runs.
- **The hostile tier on every pull request.** The first form of this decision ran it there so that a reopened hole could not merge; the owner moved it to the release pull request.

[^test-shards]: `lib/scripts/test-shards.ts` — `FILE_SECONDS`, `DEFAULT_SECONDS` and `assignShards`.
[^ci-okf]: `lib/scripts/ci-okf.ts` — `runOkf`.
[^vitest-config]: `vitest.config.ts` — `coverage`, `sequence.sequencer`, the `hostile` tag and its timeout, `fileParallelism: false` under the hostile tier, and the per-project `exclude`/`include`/`env` in `project`.
[^test-tiers]: `lib/scripts/test-tiers.ts` — `TIERS`, `HOSTILE_GLOB`, `DEPTH_SUFFIXES`, `parseTier`, `parseDepth`, `validateLists`, `projectSelection`, `NEEDS_FRESH_PROCESS` and `isolatesFiles`.
[^deep-tests-yml]: `.github/workflows/deep-tests.yml` — the `deep` job and its header comment.
[^ci-hostile]: `lib/scripts/ci-hostile.ts` — `runHostile`.
[^full-test-projects]: `lib/scripts/full-test-projects.ts` — `requestedProjects`.
[^test-kinds-test]: `__test__/test-kinds.test.ts` — the four rules and `ALLOWED_CLOCKS`.
[^growth-control]: `packages/testing/__test__/Growth.hostile.test.ts` — "gives a test in a hostile file a one-minute timeout".
[^owner-release-lanes]: The repository owner's decision of 2026-12-27 to run the deep tiers on the release pull request alone.
[^root-package-json]: `package.json` — each `ci:test*` script sets its tier and, for `e2e` and `slow`, first builds through `lib/scripts/test-builds.ts`; only `test:coverage` passes `--coverage`.
[^test-builds]: `lib/scripts/test-builds.ts` — `READS_OWN_BUILD`, `READS_OTHER_BUILDS`, `selectionOf`, `buildFilters` and `buildCommand`.
[^vitest-setup]: `vitest.setup.ts` — the pre-test build, scoped to the run's selected files, and `EFFECTED_TEST_NO_BUILD`.
