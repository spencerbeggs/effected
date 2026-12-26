# Running the suite — zero-collection, cwd, stale dist and probes

Loaded from [effect-testing](../SKILL.md). How to read a vitest run without being lied
to, and how to probe without leaving files behind.

**The summary line has two shapes.** Under the `@vitest-agent/plugin` reporter, a
run of one project ends with `Tests: N/N passed`. A run of two or more projects
prints one line per project under `Projects (N):` and ends with
`Total: N/N passed`. A search for `Tests:` finds nothing in that green run, so
search for both. A run that collects nothing prints `Tests: 0/0 passed`, however
many projects it named.

**Zero collected tests is never a pass — read BOTH the summary line and the exit
code.** A filter that matches no test file prints `Tests: 0/0 passed` and exits
**1**: the summary line is the liar and the exit code is honest. A test file that
throws at load time is reported as `✗ test suite failed to load`, naming the
file and the throw, and exits 1. A passing subset run under `--coverage` exits
0, because the `@vitest-agent/plugin` reporter skips thresholds on partial runs
(`Coverage thresholds skipped: partial run`). Treat any disagreement between
the two signals as the alarm. Read `unhandledErrors` alongside both: a
`ChildProcess` with no `error` listener re-throws asynchronously *after* the
failure was correctly reported, and 15 green tests carried a live defect that
only that field showed.

**Run vitest from the repo root.** From inside `packages/<pkg>`, vitest does
not load the root config: it runs with the package directory as its root, so
the repo's projects, setup files and reporter are all absent. A bare
`vitest run` there still runs that package's files under default settings,
while `vitest run --project @effected/<pkg>` fails at startup with
`No projects matched the filter` (exit 1). From the root, `--project <name>`
selects one project. A positional arg is not a path: it is a **substring
matched against each test file's path**. `ckfiles` selects `@effected/lockfiles`'
tests from the root, which path resolution would not predict. Never
`--passWithNoTests` — it is the one flag that turns a zero-match run green
(exit 0).

An `ERR_LOAD_URL` naming a `vitest.setup.ts` inside a package directory means
the config declares `globalSetup` as a cwd-relative path. Resolve it against
the config file (`fileURLToPath(new URL("vitest.setup.ts", import.meta.url))`).
The setup file it names is not one you were meant to create; creating it forks
the setup permanently.

**Workspace siblings resolve to `src/`.** In a kit monorepo a downstream
package's tests import a sibling's source through the workspace link, so an
export added upstream is visible at once and no sibling needs building first.
Only a test that reads its own built output (`dist/prod`, a packed install)
needs a build, and a stale one is a red or green that lies about the edit.

**A `globalSetup` that builds is not a guarantee.** A
root setup that runs the build through `@vitest-agent/plugin`'s
`AgentPlugin.runScript` is skipped outright when the done-marker `runScript`
wrote on its last success is younger than
`VITEST_AGENT_RUNSCRIPT_BUILT_RECENTLY_MS` (30 s by default). The window is
meant for a concurrent second vitest process to trust the winner's build, but
it applies to the next *sequential* run just the same: edit the
source, run a project that reads its own `dist` inside the window, and the test
reads the previous build — a green that proves nothing about the edit, or a red
that blames the wrong thing. Pin the window in the setup itself,
`process.env.VITEST_AGENT_RUNSCRIPT_BUILT_RECENTLY_MS ??= "1"` before the
`runScript` call: the lock still serializes concurrent runs, and turbo's cache
keeps the rebuild a fast no-op when nothing changed. The tell, when a
test ignores an edit to the output it reads, is `dist/prod/issues.json`'s
`generatedAt` sitting before the edit: a build that did not run, not a turbo
input gap.

**A setup build that fails reads as a zero-collection run.** When the
`globalSetup` build cannot start or fails (a broken root package-manager
config, such as pnpm's `ERR_PNPM_BAD_CONFIG_DEP`, is the common case), vitest
collects nothing: `Tests: 0/0 passed`, exit 1, no test file named, and the
cause only in the setup's own stderr above that line. Read that stderr before
anything else, and fix the config rather than the tests. The kit's root setup
skips its build when `EFFECTED_TEST_NO_BUILD=1` is set. Use it only when the
build fails on a package your tests do not read: build the package they do
read with `pnpm build --filter <pkg>` first, then run with the variable set and
say so in your report. It skips every rebuild, so a test that reads built
output reads whatever `dist/prod` is on disk; never set it to make a passing
run faster.

## A type error under a type-checking test run collects no tests

Vitest does not type-check. Some repos run the compiler ahead of it, in the test
script, a task dependency or a `globalSetup` build. There, a type error in one
test file aborts the run before collection: the output is a build failure and
zero tests, with no failing test name.

Where that compiler runs in a `globalSetup` build under the
`@vitest-agent/plugin` reporter, the abort prints `Tests: 0/0 passed` and exits
1: the same two signals as a filter that matched nothing. The reporter's hint
under it names a wrong directory, a filter and a load-time error, never the
build. The compiler diagnostic printed above the summary line is the only thing
that tells the two apart, so read upward before you touch the filter.

**When a whole project runs `0/0` and nothing above the line names a file, run the
project's typecheck.** The error can be in any test file of the project, not only the
one you edited. One file's type error stops every file in the project from being
collected. A reporter or a cached build step can leave the diagnostic out of the
run's output. Run the project's typecheck (its `types:check` script, or `tsc --noEmit`)
and fix what it names before you touch the filter or the test.

This matters most for a failing-first test whose only failure is a type error,
such as a call to a property that does not exist yet. The abort is not the usual
red. Read the compiler diagnostic and confirm it names the line you expect. A
test of run-time behaviour has not been seen to fail until it has been collected
and run.

## A probe writes no file

A temporary probe left under `__test__/` is
collected by the ordinary suite and inflates the test count, and that
inflation is indistinguishable from added coverage — which is exactly what a
count-delta review ("+5 new, −1 removed, no assertion changed") depends on.
**Do not fix this with an exclude pattern**: an exclude catches only names
someone predicted and fails silently when it misses. Instead run the probe as
a script that never touches disk, **from inside the package**:

```bash
cd packages/<name> && node --input-type=module -e '<script>'
```

`-e` writes nothing. Running from inside the package is what makes bare
specifiers (`effect`, a workspace sibling) resolve: under pnpm's store layout
the **importer's** location decides resolution, so the same script run from
the repo root fails with `ERR_MODULE_NOT_FOUND`. If a probe genuinely needs a
file, put it in the repo's sanctioned scratch venue (in this monorepo,
`scratchpad/`), never in `__test__/`. The zero-collection warning from
`@vitest-agent/plugin` is a backstop, not the mechanism.

**A `console.log` in a test body does not reach the terminal under the
`@vitest-agent/plugin` reporter**, from `it.effect` or a plain `it`, passing or
failing. The reporter captures console output and prints its summary only, so
a test-shaped probe that logs its answer looks like a probe that printed
nothing, or never ran. Other reporters that capture output behave the same
way. Under vitest-agent the captured output surfaces only in the `run_tests`
MCP tool's result, as `report.consoleLeaks`: for passing tests, a count per
file and a truncated sample of the file's first write; for failing tests, a
count alone (`fromFailingTests`). `test_errors` carries none of it. That is a
leak signal, not a channel for a probe's answer. Report through assertions,
whose failure message carries the value, or have the test write what you need
to a file outside the repo (`writeFileSync` to a path from an environment
variable) and read that back.
