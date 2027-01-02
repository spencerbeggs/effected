# @effected/commands

Structured command running and CLI tool discovery over core's
`ChildProcessSpawner`: **run a command and get a typed result** (`Run`), and
**find out whether a tool is here and which copy to use** (`ToolDiscovery`),
plus `RunOnce`, `PrebuiltBinary`, `LocalExec.parse`, `ExecutableLookup` and
`ModuleImport`. Behind `./node`: `ModuleResolver`, `NodeRunOnce`,
`NodePrebuiltBinary` and `NodeToolDiscoverySync`. Behind `./testing`:
`ScriptedSpawner`. Behind `./node-bounded`, `runBounded` for a plain
Node program that loads no Effect. `effect` is the only peer, and
`@effected/source` (the bounded line splitter) and `@effected/telemetry` (the span
veil and the subprocess recording rule), both pure, the only dependencies.

Every module of the root is a namespace and a subpath of the same name, and its
members are free functions: `Run.collect`, `CommandError.nonZero`. A service
sits in the module of its name (`LocalExec.LocalExec`,
`ToolDiscovery.ToolDiscovery`). The command errors are declared in
`src/internal/commandError.ts` and published by `CommandError`.

Durable knowledge about this package lives in the OKF bundle, not here. Start
at `okf/modules/commands.md` and load what the task needs:

- The package as a whole — the one rule (every subprocess concept is core's,
  and no implementation of one is), dependencies, the module map,
  what `Run` decides, errors, redaction and retry, tool discovery, test
  doubles, observability, consumers → `okf/modules/commands.md` — Load when:
  changing or extending any source module, changing a surface's shape, or
  before adding anything that smells like a `Command` type, a spawner, a
  platform layer, a `node:` import or a shell helper.
- Why `LocalExec` is declared here and implemented by `@effected/workspaces`
  → `okf/decisions/commands-workspaces-edge-inverts.md`,
  `okf/decisions/contract-inversion-default.md` — Load when: tempted to add
  an `@effected/*` edge, or touching `LocalExec`, `LocalExec.ExecContext` or the
  package-manager prefix table.
- `Run.text` corrupts fixed-column output; `npm run` eats flags without a
  `--` → `okf/gotchas/run-text-trims-fixed-columns.md`,
  `okf/gotchas/npm-run-eats-flags.md` — Load when: parsing porcelain-style
  output, or editing a script-runner prefix.
- `collect` must drain stdout, stderr and the exit code concurrently, and
  only the e2e backpressure test can prove it →
  `okf/invariants/collect-drains-both-pipes-concurrently.md` — Load when:
  touching `collectRaw` or anything under `__test__/e2e/`.
- What this package deliberately leaves to `@effected/github-actions`
  (signalling a pid, readiness polling, archives) →
  `okf/limitations/commands-no-process-supervision.md` — Load when: asked
  to add process supervision, a poll helper or a `tar` wrapper here.
- The sync facade (`ToolDiscoverySync.make`, the `./node` entry) and
  why a global-only tool probes as local through the launcher's `PATH`
  fall-through → `okf/modules/commands.md` (tool discovery),
  `okf/decisions/second-published-entrypoint.md`,
  `okf/limitations/commands-local-probe-fallthrough.md` — Load when:
  touching either discovery surface, the shared resolution core in
  `internal/toolResolution.ts`, or `Tool.prefer`.
- Requiring core services in `R` rather than owning a backend →
  `okf/conventions/require-in-r-default.md`.
- `RunOnce` — the run-once protocol (nonce-observed trust, lock read before
  the done marker, per-contender breaker tickets, rename-to-tomb
  compare-and-delete and its put-back residual, the recycled-pid age rule,
  no heartbeat, a driver removes only a file it created, the model checker)
  → `okf/decisions/run-once-trust.md`; the surface, `RunOnce.ProcessLiveness` and
  the drivers → `okf/modules/commands.md` (run once across processes) —
  Load when: touching `src/RunOnce.ts`, `src/internal/runOnceMachine.ts`,
  `NodeRunOnce.fileSystem` / `NodeRunOnce.host`, or any `RunOnce` test.
- `PrebuiltBinary`, `LocalExec.parse` and `ModuleResolver` →
  `okf/modules/commands.md` (prebuilt binaries and launcher argv; anchored
  module resolution) — Load when: touching those modules,
  `src/node/internal/anchor.ts`, or the `ALIASES` table.
- `ExecutableLookup` (what counts as excluded, why a failed read refuses, why
  walker's confinement is not used) and `ModuleImport` (why its table is on
  `globalThis`, what uses budget) → `okf/modules/commands.md` (finding an
  executable without running it; versioned module imports) — Load when:
  touching `src/ExecutableLookup.ts`, `src/ModuleImport.ts` or their tests.
- `runBounded` and the `./node-bounded` entry (the result union, the
  signal order, the process group, handing a parent signal back, the
  built-entry proof that it loads without `effect`) →
  `okf/modules/commands.md` (a bounded child without Effect) — Load when:
  touching `src/node-bounded.ts` or its tests.
- What the signal-0 liveness probe is and is not →
  `okf/limitations/commands-no-process-supervision.md`.

Rules that bite while editing:

- **Never put a rule in a `RunOnce` driver.** The protocol is ONE generator,
  `src/internal/runOnceMachine.ts`; `runSync` and `run` only answer its IO
  requests. Never reintroduce a single shared breaker file or any put-back
  of a breaker (that is what let a third caller in). The `Effect` driver is
  uninterruptible while holding the lock (restore only around `Sleep` and
  the work).
- **The protocol is model-checked.** Any change to `runOnceMachine.ts` must
  stay clean in `__test__/RunOnce.model.test.ts` AND at the review's full
  bounds, whose one definition is `lib/scripts/run-once-model-full.ts`
  (scenarios a–h and g0 in `once`, `serialize` and both mixed orders, each
  in a child process under a hard timeout). Run it offline with
  `pnpm --filter @effected/commands model:full`; it takes tens of minutes
  and is deliberately not in CI. A rule the model cannot reach (it treats a
  finished process as dead) gets a scripted test in `RunOnce.sync.test.ts`.
- **Never let `LocalExec.prefixes` emit an alias**; `parse` recognises the
  aliases, `prefixes` hands out the canonical table only.
- **`NodeRunOnce.runCommandSync` captures to files, not pipes** (no `ENOBUFS`) — keep it
  that way. `src/node/internal/anchor.ts` is the one `createRequire` call.
- **`ModuleLoadError` never carries the module's text on `message` or
  `cause`.** It is on `underlying`, as `Redacted`, because default renderers
  print `cause`.
- **`ModuleImport`'s table shape is a contract between copies of the
  package.** Change the shape and the `Symbol.for` key changes with it.
- **`src/node-bounded.ts` imports `node:` built-ins and nothing else**,
  not even another module of this package: `__test__/entrypoints.test.ts`
  fails on any other import in the built entry. Its test children end
  themselves after two minutes, so a failing test leaves nothing behind
  for good; keep that when adding one.
- **`ScriptedSpawner` is the platform's shape, not a convenience.** Its
  `kill` of an ended child fails and records nothing because core's Node
  backend fails one; a scripted delay runs on the `Clock` and never holds a
  non-hanging child's exit. Re-probe the real backend before changing either.
- **A module behind `./node` can `{@link}` a symbol only `.` exports.** The
  build checks links against one model of the whole package, so the link
  resolves there too.
- **Nothing in `src/` outside `src/node/` and `src/testing/` imports a module
  behind those entries**, and no built module of `.` reaches one
  (`__test__/entrypoints.test.ts`).

## Working here

Tests live in `__test__/` (unit plus `e2e/`): `@effect/vitest`, `it.effect`,
`assert.*` — never `expect`. Unit suites stub the spawner with the public
`src/testing/ScriptedSpawner.ts` double and assert on its spawn log; e2e runs real
`node` through `@effect/platform-node`, which is a **devDependency for e2e
only** — never a dependency or peer. `RunOnce`'s `Effect` driver is tested
over `@effected/memfs` (a devDependency) and `TestClock`; its sync driver over
an in-memory host whose `sleep` is where "another process" acts.
`__test__/e2e/RunOnce.e2e.test.ts` races four real `node` processes through
`__test__/e2e/fixtures/run-once-child.mjs`, which imports the **build**
(`dist/prod/npm/pkg`); the root globalSetup rebuilds it before every run.

```bash
pnpm vitest run packages/commands/__test__   # from the repo root, always
pnpm build --filter @effected/commands
```

Run vitest from the repo root. From *inside* the package vitest does not load
the root config, so `--project @effected/commands` fails with
`No projects matched the filter` and a positional filter finds no test files.

The bundler's default config carries the narrow `_base` suppression
(`{ messageId: "ae-forgotten-export", pattern: "_base" }`) for the
synthesized class-factory bases; a clean prod `issues.json` has 0 warnings,
0 errors. **Never widen it** — a genuine `ae-unresolved-link` is fixed by
correcting the link or spelling the name in backticks, not suppressed.
