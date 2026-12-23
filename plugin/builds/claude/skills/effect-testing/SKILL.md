---
name: effect-testing
description: >-
  Use when writing, reviewing or fixing tests for Effect v4 code with @effect/vitest: choosing a test double such as
  memfs or a fake service, asserting typed errors, test layers, TestClock, property tests, or proving a suite can fail.
---

# Effect v4 testing with `@effect/vitest`

`@effect/vitest` re-exports Vitest, so it is the single entrypoint for test APIs, except `vi.mock`. Effect programs
run through `it.effect`, never a bare `it()` that calls `Effect.runSync` or `runPromise`. The `effect` skill's module
index lists the `effect/testing/*` modules and the `Arbitrary` engine. This skill says how to use them.

- **Install `@effect/vitest` from the same catalog as `effect`**, never bare or from a dist-tag. A mismatch surfaces as
  `Cannot find module '…/effect/dist/Arbitrary.js'`. Read [migrating-a-repo.md](./references/migrating-a-repo.md)
  before you install it or convert a plain-Vitest repo.
- **`vi.mock` must come from `vitest`, not `@effect/vitest`.** Vitest hoists it above the imports, and the file dies at
  load with `Cannot access '__vi_import_1__' before initialization`. `vi.fn` and `vi.spyOn` work through the re-export.
- **A spy restored in `try`/`finally` inside `Effect.gen` leaks**, because a failing assertion leaves through the error
  channel. Acquire and release spies with `Effect.acquireUseRelease`
  ([false-greens.md](./references/false-greens.md)).

## Pick the double before you write one

A hand-written double encodes only what its author remembered, and the gap
becomes a green test over broken code. Find the service in your test's `R` here
and use the double named. For anything not listed, grep the kit's construct
index:
`grep -ri "test double\|layerTest\|<service name>" "${CLAUDE_PLUGIN_ROOT}/skills/effected-packages/references/constructs/"`.

| Service in `R`, or thing under test | Use | From |
| --- | --- | --- |
| `FileSystem` | `MemoryFileSystem.layerWith(seed)`, never `FileSystem.layerNoop` or a `node:fs` stub | `@effected/memfs` ([memfs](./references/memfs.md)) |
| a program that must touch no file; one call held until the test releases it, or counted per path | `MemoryFileSystem.layerDying`; `MemoryFileSystem.gate({ path })` as a fault, with its `calls`, `callsTo(path)`, `peak` and `arrivedWhileHolding` | `@effected/memfs` ([doubles](./references/doubles.md), [memfs](./references/memfs.md)) |
| a path that becomes a link, or changes, between two filesystem calls | `MemoryFileSystem.interleave(run, { path })` as a fault, over a memory volume or a real directory. Assert its `ran` | `@effected/memfs` ([memfs](./references/memfs.md)) |
| `Path` | `Path.layer` (POSIX) | `effect` |
| `ChildProcessSpawner` | `ScriptedSpawner.make(script)`: `{ layer, spawns }` | `@effected/commands`, from its root and no other package: add it as a devDependency to use it, even where it reaches you through another dependency |
| real `git`, or the processes git starts itself | `GitFixture.layer` or `GitFixture.layerIsolated` (file transport only, none of the machine's git config), `GitFixture.layerIsolatedWith(options)` when the same layer also needs run options of your own, and `GitFixture.recordSpawns` | `@effected/git/testing` |
| `HttpClient` | `HttpClient.make(…)` in a `Layer.succeed(HttpClient.HttpClient, …)` | `effect/http` |
| `Config` reads | `ConfigProvider.fromUnknown({ KEY: "value" })`, never `process.env` | `effect` |
| `Clock`, `Schedule`, timeouts | `TestClock`, already installed by `it.effect` | `effect/testing` |
| `Stdio` | `Stdio.layerTest({ … })` | `effect` |
| `Digest`, `Mac`, `Signature`, `SecureRandom` | the real Web Crypto or `NodeCrypto` layer. `NodeServices.layer` provides no crypto service | `effect/crypto` |
| a `Store`, or an app on `@effected/app` | `Store.layerTest({ migrations })`, or `AppTest.layer(options)` | `@effected/store`, `@effected/app/testing` |
| a CLI bin, an Ink screen, an MCP or LSP server, a JWT verifier, or an OAuth sign-in | `CliTest`, `CliUiTest`, `McpHarness` and `McpProbe`, `LspProbe`, `TestIssuer`, or `TestAuthServer` | the kit's `/testing` subpaths |
| the spans and logs a spawned child exports over OTLP | `OtlpCollector.make` on `NodeHttpServer.layerTest`, with `spansUntil` and `logsUntil` ([spawned processes](./references/spawned-processes.md)) | `@effected/plugin/testing` |
| an action, the GitHub API, an SBOM signer | the doubles in [testing actions](../actions/references/testing.md) | `@effected/github-actions`, `@effected/github` |

Every row in full, with the git transport rule and the crypto layers spelled out, is in
[doubles.md](./references/doubles.md).

## The default runner: `it.effect` + `Effect.gen`

```ts
import { assert, it } from "@effect/vitest";
import { Jsonc } from "@effected/jsonc";
import { Effect } from "effect";

it.effect("parses objects, arrays and scalars", () =>
  Effect.gen(function* () {
    assert.deepStrictEqual(yield* Jsonc.parse('{ "a": 1 }'), { a: 1 });
  }),
);
```

- **`it.effect` provides a per-test `Scope`, `TestClock` and `TestConsole`**, so
  scoped effects run directly under it. **There is no `it.scoped`**:
  `it.scoped` becomes `it.effect`, `it.scopedLive` becomes `it.live`.
  `it.effect.skipIf` / `runIf` exist and are well-typed. **`it.live`** opts into
  the real clock. Use it only for genuine wall-clock behaviour. The third
  argument is a Vitest timeout.
- **Never `it("...", () => Effect.runPromise(program))`, and never a local
  `Effect.runSync` helper "because the layer is synchronous"** — synchrony is
  today's implementation, not the contract, and an async member later kills the
  whole block at run time. Plain `it()` is for genuinely non-Effect code.
- **Never `it("...", () => Effect.gen(...))`** — Vitest ignores the returned
  Effect and reports **green having evaluated zero assertions**.
- **Never build a fixture with `Effect.runSync`** — `yield*` it inside
  `it.effect`, or build a domain value with `X.make`.
- **`yield* import(...)` throws `(intermediate value) is not iterable`**. Write
  `yield* Effect.promise(() => import("./thing.js"))`.

Before you write a helper that runs an Effect, convert `await` code to
`yield*`, or reach for `it.live`, load
[the-default-runner.md](./references/the-default-runner.md): two runner shapes
pass while testing nothing.

## Asserting on typed errors

**`Effect.flip`** (`Effect<E,A,R>`: the typed error becomes the success value)
is the house pattern, so the error never escapes as a defect:

```ts
it.effect("fails with an aggregate JsoncParseError", () =>
  Effect.gen(function* () {
    const error = yield* Effect.flip(Jsonc.parse("{ bad }"));
    assert.strictEqual(error._tag, "JsoncParseError");
    assert.isAbove(error.errors.length, 0);
  }),
);
```

**`Effect.result`** (`Effect<Result<A,E>,never,R>`, the replacement for the
removed `Either`) asserts on *both* channels in one program; **`Effect.exit`**
(`Effect<Exit<A,E>,never,R>`) when you must inspect a `Cause`.

- **`Effect.flip` is WRONG for a defect** — a defect escapes it. Defects go
  through `Effect.exit`, with an explicit fail on the non-failure branch.
- **A narrowing `if` with no `else` asserts nothing on the other path.**
- **Assert helpers are never type predicates** — narrow with a real `if`.
  `assert.deepStrictEqual` against literal-typed encodes needs `<unknown>`.

Before you assert a defect, or prove one is not swallowed into the typed
channel, load [asserting-errors.md](./references/asserting-errors.md): the
discriminating assertion is the one a first draft leaves out.

## Providing test / mock layers

`layer(...)` applies to **any service in a test's `R`, owned or consumed**: `layer(Foo.layer)((it) => { … })`. A mock
service is a test `Layer` swapped at this boundary, never inside a test body.

- **`layer()` memoizes. Plain `Effect.provide` does not.** `layer` builds once per group and closes in `afterAll`. A
  per-test `.pipe(Effect.provide(L))` rebuilds per test.
- **Per-test provide is the safe default. Collapsing onto `layer()` is the risky move.** State accumulates across the
  group: `TestClock.adjust`, in-memory stores, TTLs, `TestConsole.logLines`. A clock-driving test never lives in a
  `layer()` block. Nested provides memoize by reference, so a fault-injected variant can silently run the real
  services: read [providing-layers.md](./references/providing-layers.md) before you collapse or nest.
- **A `FileSystem` double is `@effected/memfs`, never a `layerNoop` stub or a hand-rolled `node:fs` port.** Core ships
  no `FileSystem.layer`, only the deny-by-default `layerNoop` (`FileSystem.ts:864`). Its unstubbed members answer three
  ways, which `makeNoop` (`FileSystem.ts:728`) splits: a typed `NotFound`, a silent success (`exists` answers `false`),
  and an `Effect.die` (`makeDirectory`, `makeTemp*`) that `Effect.catch` cannot absorb. So it cannot prove a program
  touches nothing: a probe through `exists` or a `remove` passes it. That proof is `MemoryFileSystem.layerDying`. `Path.layer` (`Path.ts:931`) is
  core's POSIX `Path`, for tests only and never in `src/`.
- **Every `Effect.provide` of a memfs layer re-seeds a fresh volume.** Assert inside the one provide, or provide a
  pinned `handle.layer`. Read [memfs.md](./references/memfs.md) before any filesystem test.
- **Fault one method of a real layer** with `Layer.effect`, the base spread and `Layer.provide(base)`, or the shorter
  `Layer.updateService`. `Layer.mock` gives a partial stub that dies loudly. Read
  [fault-injection.md](./references/fault-injection.md) first: there are three ways to get the spread wrong.
- **Swap `ConfigProvider`, never `process.env`.** `Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env })))`
  with an empty record is the "variable unset" case ([env-seam.md](./references/env-seam.md)).
- **Every stub effect goes through `Effect.suspend`.** An eager recorder logs calls that never ran.

## Property testing with `it.effect.prop` and `it.prop`

Feed a Schema or a class directly as the arbitrary. The engine is core's native `Arbitrary`: there is no `FastCheck`
module and no `fastCheck: { numRuns }` option, and the bag is `arbitrary: { runs, size, … }`. The traps, each fixed
in [property-testing.md](./references/property-testing.md):

- The `size` clamp (default 10) silently shrinks a domain. Pass `size: <cap>` for long inputs.
- A brand whose check is a bare `makeFilter` exhausts the generator.
- The generator emits `-0`.
- A partial dictionary is a Struct of `optionalKey`, not a `Record`.
- An `isPattern` regex with lookaround, the `i`, `m` or `v` flag, or no `u` flag is silently dropped.
- The agent reporter compacts a failure to one line. The shrunk input is in the `--reporter=json` output: pin it as a
  regression test.

## Time-dependent logic: `TestClock`

**`it.effect` ALWAYS installs a virtual `TestClock`. This is not opt-in.**

- **A small REAL delay anywhere under the test — usually in `src` — hangs to
  the vitest timeout** with no message pointing at the clock. Any `Effect.sleep`,
  retry schedule, timeout or poll needs a driven clock or `it.live`. Grep the
  implementation, not only the test.
- **It starts at the EPOCH**, so clock reads return 1970 — `TestClock.setTime`.
- **A child process's `forceKillAfter` runs on native time, not `TestClock`**:
  advancing the clock never sends the `SIGKILL` sooner. A run through
  `@effected/commands`' `Run` is the exception for its own bounds:
  `RunOptions.timeout` and `RunOptions.killGrace` run on the `Clock`, so
  `TestClock` drives them, and `ScriptedSpawner`'s `trap` models a child that
  ignores `SIGTERM`.
- **Real async I/O interleaved with sleeps desyncs the drain loop** — `it.live`
  for those tests, outside the `layer()` block. Never provide
  `TestClock.layer()` under `it.effect`, or call `TestClock.adjust` under
  `it.live`.
- **Stage an interleaving with latches, not sleeps**. A *leak* test needs two.
  Hold a filesystem call at a latch with `MemoryFileSystem.gate`, and assert overlap with its `peak`, `arrivedWhileHolding` and `calls`.
  `calls` counts every path, so show that each event reached its path with `callsTo(path)` read before and after it.
- **A timeout cannot stop synchronous code.** `Effect.timeout` and the test timeout wait on the event loop that a
  looping call holds, so bound code that may never return from inside, with a run counter and a cap.
- **There is no `Fiber.poll`.** `fiber.pollUnsafe()` answers the `Exit`, or
  `undefined` while the fiber runs.

Before you drive a clock or test anything that sleeps, load
[testclock.md](./references/testclock.md). A test that hangs for exactly five
seconds is wall-clock time until proven otherwise.

## `it.effect` also intercepts CONSOLE output — including `Effect.log*`

`TestEnv` installs `TestConsole`, and Effect's default logger writes through the
same ref, so a spy on the real `console.log` captures **nothing** and a
`Console.*` audit misses `Effect.log*`. **A test whose only assertions are
negative is the vacuous-pass shape**. Add a positive sibling.

**Code run on a `ManagedRuntime`, or through `Effect.runPromise` inside the
test, bypasses the test console.** It runs on a root fiber of its own, so its
output goes to the real console and `TestConsole.logLines` never sees it.
Assert on it with a spy on the real `console` method. Before you assert on
output, load [test-console.md](./references/test-console.md) for the immune
emit paths.

## Testing metrics

- Give each test its own registry: `Effect.provideService(program, Metric.MetricRegistry, new Map())`.
  Everything that provides none shares the default registry. Counts leak between tests through it.
- Read values with `Metric.snapshot` inside that same provide. It returns one entry per attribute set, so filter by
  `id` and compare the whole list.
- Attribute values are strings, and the unit is the `unit` attribute: assert `"true"`, not `true`, and include `unit`.

Before you assert on a counter, a gauge or a histogram, load [metrics.md](./references/metrics.md): a snapshot taken
too early, or one `find` over a metric with two series, passes while it checks nothing.

## A test that cannot fail is worse than no test — mutate the edges

A green suite proves nothing about a property no test can observe. Before you claim a suite proves one, read
[mutation-testing.md](./references/mutation-testing.md). The discipline in short:

- **Capture a baseline** with `git status --porcelain`, break the implementation the way the property forbids with
  the editor, watch that exact test go red, revert, and compare the status. Never `git checkout` or `git stash`.
- **The assertion must discriminate.** One assertion pins one rule, and two code paths for one rule are two things to
  pin.
- **Before you act on "nothing found", run a control that fires.** Read the failure text, never a missing pass line.
- **A structural check over source text is safe for `notInclude` and dangerous for `include`,** where a comment
  mention passes. Read [structural-checks.md](./references/structural-checks.md) before you write one.

## Other false greens, and reading a run

- **Zero collected tests is never a pass.** A filter that matches nothing prints `Tests: 0/0 passed` and exits 1: read
  the exit code and `unhandledErrors`, not only the Tests line.
- **A whole project at `0/0` under a type-checked run is a compile error in one of its files**, not an empty
  project. Run the project's typecheck to find it.
- **Run vitest from the repo root, never with `--passWithNoTests`, and never piped into `tail` or `grep`** without
  `set -o pipefail`. Read [running-the-suite.md](./references/running-the-suite.md) when a run's output and exit code
  disagree.
- **Test a sync facade over the same fixture as its Effect form.** A `*Sync` function is a separate code path.
- **Build a hostile-text fixture from code points, never from typed escapes.** An agent's editing tools can turn a
  `\uXXXX` escape into the literal character, so write `String.fromCodePoint(0x1b)` or generate the fixture with a
  script, then check the bytes: `LC_ALL=C grep -n '[^[:print:][:space:]]' <file>` prints nothing for a clean file
  ([false-greens.md](./references/false-greens.md)).
- **Every other false green has a probe in [false-greens.md](./references/false-greens.md).** Read it when a green run
  surprises you, or before you test a `PubSub`, a timeout, a forked fiber, a spy or a concurrency window.

## House conventions

Tests live in each package's `__test__/` directory. In the kit, write new Effect tests with `assert.*`, never
`expect`. In a repo with an established `expect` style, follow it. There is no `assert.notDeepStrictEqual`. A service
value that holds for the whole test is one `Effect.provideService` piped onto the `Effect.gen` block, not one per
`yield*`. The rest is in [house-conventions.md](./references/house-conventions.md).

## Pages

This skill names every page. Each holds the detail behind a rule above.

| Page | Load when |
| :-- | :-- |
| [the-default-runner.md](references/the-default-runner.md) | Writing a helper that runs an Effect, converting `await` code, or a test that should fail stays green |
| [asserting-errors.md](references/asserting-errors.md) | Asserting a defect, a `Cause`, or a narrowed `Exit` or `Result` |
| [providing-layers.md](references/providing-layers.md) | Choosing a suite boundary, providing a `FileSystem` or `Path`, or a fault-injected variant behaves like the real service |
| [memfs.md](references/memfs.md) | Writing any test that needs a filesystem |
| [fault-injection.md](references/fault-injection.md) | One method of a real service must fail on demand |
| [env-seam.md](references/env-seam.md) | The code under test reads `Config` or an environment variable |
| [property-testing.md](references/property-testing.md) | Writing or debugging a property test |
| [testclock.md](references/testclock.md) | The code under test sleeps, retries, times out, polls, reads the time or may never return, a test waits for an `effect/reactivity` registry to drop a node, or a test hangs for exactly the timeout |
| [test-console.md](references/test-console.md) | Asserting on console or log output, or a "no output" test passes too easily |
| [spawned-processes.md](references/spawned-processes.md) | Testing a spawned bin end to end: keeping a developer's `OTEL_*` variables out of its environment, reading what it exports over OTLP, choosing when a signal or an injected crash lands, or proving a module was or was not loaded |
| [span-exits.md](references/span-exits.md) | Proving that a value, such as a child's output or a token, is absent from what a span ends with, where `SpanCapture`'s `outcome` is not enough |
| [metrics.md](references/metrics.md) | Asserting on a counter, a gauge or a histogram, or a metric value carries over from another test |
| [mutation-testing.md](references/mutation-testing.md) | Claiming a suite proves a property, or a search came back empty |
| [structural-checks.md](references/structural-checks.md) | Asserting over source text, imports or exports |
| [running-the-suite.md](references/running-the-suite.md) | A run says `0/0`, its exit code disagrees with its summary, a test ignores an edit to built output, or a probe's `console.log` prints nothing |
| [work-that-must-finish.md](references/work-that-must-finish.md) | Work must finish even when the fiber that started it is interrupted, or choosing between `forkChild`, `forkIn` and `forkDetach` for it |
| [false-greens.md](references/false-greens.md) | A green run surprises you, or before testing a `PubSub`, a timeout, a forked fiber, a spy or a concurrency window |
| [migrating-a-repo.md](references/migrating-a-repo.md) | Converting a plain-Vitest repo, installing `@effect/vitest`, or it fails to load with a missing `effect/dist` module |
| [doubles.md](references/doubles.md) | Choosing a double for a service in `R` that the short table above leaves unclear |
| [house-conventions.md](references/house-conventions.md) | Writing a test in the kit or a repo on its style: where it lives, `assert` versus `expect`, probes that write no file, pinning a type with `assertSame`, `Effect.provideService` on the whole body or one step |
