# Carrier verification: use the kit

Three checks keep the carrier pattern honest as the package graph evolves.
Each answers a different question, none substitutes for the others, and
`@effected/workspaces/testing` ships all three — a multi-package tool no
longer hand-rolls any of them.

## 1. Manifest DAG test: `LayerPolicy` + `WorkspaceLayering`

A committed `layers.json`, decoded with `LayerPolicy.load` (or, for a fixture
with no file on disk, `LayerPolicy.decode`), checked against the live
workspace with `WorkspaceLayering.checkWorkspace` — or, for a hand-built
graph, the pure `WorkspaceLayering.check(graph, policy)`. Assert **both**
`report.violations` empty and `report.edgeCount > 0`: the second half is the
non-vacuity guard, since a discovery bug that silently finds zero edges
would otherwise report a spotless graph for the wrong reason.

```ts
import { LayerEdge, LayerPolicy, WorkspaceLayering } from "@effected/workspaces/testing"
import { Effect } from "effect"

// A hand-built graph, top layer first (an edge may only point to a
// strictly LOWER index — this is what `LayerPolicy`'s own doc comment
// means by "top-down").
const graph = {
  names: ["@scope/carrier", "@scope/cli", "@scope/mcp", "@scope/core"],
  edges: [
    LayerEdge.make({ from: "@scope/cli", to: "@scope/core", field: "dependencies" }),
    LayerEdge.make({ from: "@scope/mcp", to: "@scope/core", field: "dependencies" }),
    LayerEdge.make({ from: "@scope/carrier", to: "@scope/cli", field: "dependencies" }),
    LayerEdge.make({ from: "@scope/carrier", to: "@scope/mcp", field: "dependencies" }),
  ],
}

const program = Effect.gen(function* () {
  const policy = yield* LayerPolicy.decode({
    layers: [["@scope/carrier"], ["@scope/cli", "@scope/mcp"], ["@scope/core"]],
    tooling: [],
    unconstrained: [],
  })
  const report = WorkspaceLayering.check(graph, policy)
  return { violations: report.violations, edgeCount: report.edgeCount }
})

console.log(await Effect.runPromise(program))
```

Prints `{ violations: [], edgeCount: 4 }` — a clean graph, and the
non-vacuity guard confirms the check actually looked at something.

`LayeringReport.offenders` names **five** offence reasons: `upward` (an edge
into a strictly higher layer), `sameLayer` (a front end depending on
another front end), `toolingReachesLayer` (a tooling package reaching into a
real layer, the wrong direction), `intoUnconstrained` and `intoUnclassified`
(an edge into a package the policy does not classify at all — see below).
`LayeringReport.cycle` reports a genuine dependency cycle separately from
any of the five reasons.

**A devDependency-only cycle is invisible to a policy whose `fields` are
runtime-only.** `WorkspaceLayering.edgesOf` draws one edge per declaring
field, and `check` reads only the policy's own `effectiveFields` (`fields`,
or all four by default). Either include `devDependencies` in the policy's
`fields`, or run a second, separate all-field acyclicity check —
`DependencyGraph.make({ packages }).hasCycle` — alongside the layering
policy rather than folding both concerns into one check.

**The root package must be classified.** Workspace discovery always
returns it (its `relativePath` is `"."`); a policy that forgets it reports
the root in `unclassified`. Usually an `unconstrained` glob covers it.

**Every policy entry matches a package's `name`, never its `relativePath`.**
`layers` and `tooling` list exact names, and `unconstrained` globs match
names too. A private root named `okfit` at `relativePath` `"."` is classified
by `"okfit"`; an entry of `"."` or `"packages/*"` classifies nothing, and the
packages it meant come back in `unclassified`.

Remove any hand-rolled `LAYER_RANKS` lookup table and its own from-scratch
edge-direction assertions — `WorkspaceLayering.check` already is that table,
plus the five-reason classification and the non-vacuity guard, over a
policy format every kit-based tool shares.

## 2. Source boundary tests: `SourceBoundary`

Scan a package's `src/` tree for the things its layer promises not to do —
`process` reads, a platform import leaking into core, front ends importing
each other — with `SourceBoundary.scan({ root, rules, allow, allowRules })`, and prove
the scanner itself can fail before trusting a clean result:

```ts
import { resolve } from "node:path"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { SourceBoundary } from "@effected/workspaces/testing"
import { Cause, Effect, Exit } from "effect"

const ROOT = resolve(process.cwd(), "..")

const happy = await Effect.runPromise(
  Effect.gen(function* () {
    const fixtureFailures = SourceBoundary.verifyFixtures()
    const scan = yield* SourceBoundary.scan({
      root: resolve(ROOT, "packages", "engine", "src"),
      rules: ["process", { forbidImports: ["node:*", "@effect/platform*"] }],
    })
    return { fixtureFailures, files: scan.files.length, violations: scan.violations }
  }).pipe(Effect.provide(NodeServices.layer)),
)
console.log(happy)

// Malformed input: a root that does not exist must fail typed, never die.
const badExit = await Effect.runPromiseExit(
  SourceBoundary.scan({ root: resolve(ROOT, "does-not-exist"), rules: ["process"] }).pipe(
    Effect.provide(NodeServices.layer),
  ),
)
console.log(Exit.isFailure(badExit) && Cause.hasDies(badExit.cause) ? "Die" : "Fail")
```

Prints `{ fixtureFailures: [], files: 4, violations: [] }` then `Fail` — the
bad root fails as a typed `PlatformError`, never a defect. `verifyFixtures()`
is the shipped **positive control**: it runs the scanner against fixtures it
already knows must and must not trigger, and returns the mismatches — `[]`
means the scanner itself is still discriminating, not merely silent.
Asserting `scan.files` non-empty is the same non-vacuity discipline as the
DAG test's `edgeCount > 0`: an empty `root` glob or a typo'd path would
otherwise report a spotless boundary because nothing was scanned at all.

An engine's own allowlist can be **truly empty** — no per-file exception —
because `process.env.__PACKAGE_VERSION__` in a build-time version constant
is a bundler `define`, not a runtime environment read, and the `"process"`
rule does not flag it.

That exemption holds in every file, so the house rule "the define appears only
in `version.ts`" needs a rule of its own. Forbid the token with
`{ forbidTokens }` and waive that rule for `version.ts`; the waiver reports each
permitted use in `scan.waived`, which is what proves the confinement still
matches something rather than passing vacuously:

```ts
const scan = yield* SourceBoundary.scan({
  root: resolve(ROOT, "packages", "cli", "src"),
  rules: ["process", { forbidTokens: ["process.env.__PACKAGE_VERSION__"] }],
  allowRules: { forbidTokens: ["version.ts"] },
})
// scan.violations: [] — a use anywhere but version.ts would be listed here.
// scan.waived: version.ts's uses only.
```

A token matches as whole text in code — never in a comment, a string or
template text — and a member access still counts
(`globalThis.process.env.__PACKAGE_VERSION__`). The waiver glob matches the
path relative to `root`, so `version.ts` is the file at the root and
`**/version.ts` one at any depth. Drop any second hand-kept `readFileSync` +
`includes(token)` scan; this replaces it.

Three documented misses to design a scan around, not "fix" by widening a
rule: **any local binding named `process` or `console`** — a parameter, a
variable, an unannotated class field — is flagged exactly like the global,
with no scope analysis (`globalThis["process"]` is a known miss in the
other direction); **`forbidImports: ["node:*"]` misses a bare built-in**
such as `"fs"` — spread `builtinModules` from `node:module` in the test file
to actually mean "no Node built-ins." For a local binding you cannot rename,
waive that one rule for the file with `allowRules` and assert `scan.waived`.

Exempt a file from **one** rule with `allowRules`, keyed by the rule
(`"forbidImports"` covers every `{ forbidImports }` rule), not from all of
them with `allow`. The file stays checked against every other rule, and each
offence a per-rule glob waives lands in `scan.waived` instead of vanishing.
Assert `waived` is exactly what you meant to waive, so a stale or over-broad
waiver fails. A stdio front end whose `main.ts` hands `process.stdout` to a
transport waives `process` there and keeps `stdout-write`:

```ts
const scan = yield* SourceBoundary.scan({
  root: resolve(ROOT, "packages", "lsp", "src"),
  rules: ["process", "stdout-write"],
  allowRules: { process: ["main.ts"] },
})
// scan.violations: [] — yet a `process.stdout.write(...)` in main.ts is still flagged.
// scan.waived: main.ts's `process` reads only.
```

`"stdout-write"` flags `stdout.write` and `stdout.end(chunk)`, matching the
name `stdout`. A renamed receiver (`const { stdout: o } = process; o.write(x)`)
is not seen; elsewhere the `process` rule catches the read, but in a file
where `process` is waived nothing does. Keep that file's stdout use to the
bare hand-off.

Two console rules exist. `"console"` flags every reference to the global
`console`. `"console-stdout"` spares a member access to a method Node writes
to stderr (`error`, `warn`, `trace`, `assert`), so it fits a stdio server that
keeps stdout for its protocol but may log to stderr. A bare or aliased
`console` is still flagged, since it can reach `log`. Neither flags core's
`Console` service.

To hold a package to "may import some of a module, never the rest", use
`{ forbidImportedNames: { from, names } }` rather than forbidding the whole
module: `rules: [{ forbidImportedNames: { from: "@effected/app", names: ["App", "AppStore"] } }]`.
It flags a named import (aliased, `type`-only included), a named re-export, an
`export * from` of the module, a member access on a namespace import
(`app.App`), and a default import when `names` holds `"default"`. `from` must
equal the specifier exactly, since a subpath is another module. The offence's
`detail` is `<name> from <module>`, and `allowRules: { forbidImportedNames: [...] }`
waives it per file. Its documented misses: a name taken from a dynamic
`import()` or `require()`, a computed member (`app["App"]`), a destructured
namespace binding (`const { App } = app`) or a namespace passed on whole, and,
with no scope analysis, a local that shadows the namespace binding's name,
which reads as the binding.

Remove any hand-rolled `stripComments` + regex scanner — `SourceBoundary`
already tokenizes correctly enough to spare a comment or a string literal
that merely mentions `process`, and ships the fixtures that prove it.

## 3. Packed-install e2e: `PackedInstall`

Neither of the first two tests proves a consumer *outside* the monorepo
actually gets working bins — only a real pack-and-install does.
`PackedInstall.run` packs the carrier and its dependency closure, installs
into a scratch project per available package manager, and returns which
bins are where; the test still has to run those bins itself, **inside the
same scope** the install used, since the scratch directory is removed when
the scope closes.

```ts
import * as NodeServices from "@effect/platform-node/NodeServices"
import { McpProbe } from "@effected/mcp-kit/testing"
import { Workspaces } from "@effected/workspaces"
import { PackedInstall } from "@effected/workspaces/testing"
import { Config, Duration, Effect, Layer } from "effect"

const MANAGERS = ["npm", "pnpm", "bun"] as const
const INSTALL_TIMEOUT = "2 minutes"
const PACK_TIMEOUT = "1 minute"
const BIN_TIMEOUT = "30 seconds"

const Live = Workspaces.layer({ cwd: "/repo" }).pipe(Layer.provideMerge(NodeServices.layer))

// Exactly the packages the run will pack (the carrier first), known before the
// test is declared: the same planner the run uses.
const PACKAGES = await Effect.runPromise(PackedInstall.closure("my-tool").pipe(Effect.provide(Live)))

// The worst case of every ceiling the run sets, plus each consumer's two bin
// runs. A vitest test timeout goes above it.
const BUDGET = PackedInstall.timeoutBudget({
  managers: MANAGERS,
  installTimeout: INSTALL_TIMEOUT,
  packTimeout: PACK_TIMEOUT,
  packages: PACKAGES,
  perConsumer: "1 minute",
})
export const TEST_TIMEOUT_MS = Duration.toMillis(BUDGET) + 60_000

const program = Effect.gen(function* () {
  // CI provisions every manager, so a missing one fails there; locally it is skipped.
  const underCi = yield* Config.Boolean("CI").pipe(Config.withDefault(false), Effect.orElseSucceed(() => false))
  const result = yield* PackedInstall.run({
    carrier: "my-tool",
    closure: "auto",
    managers: MANAGERS,
    bins: ["my-tool", "my-tool-mcp"],
    // The whole host environment, which PackedInstall scrubs; see below.
    env: process.env,
    require: underCi ? "all" : "any",
    installTimeout: INSTALL_TIMEOUT,
    packTimeout: PACK_TIMEOUT,
  })
  // Per-run state lives inside the scratch root and is removed with it.
  const env = { XDG_DATA_HOME: `${result.scratch}/xdg` }
  for (const consumer of result.consumers) {
    // The CLI bin: stdout, stderr and exit code, under the env the install used.
    const version = yield* consumer.runBin("my-tool", ["--version"], { env, timeout: BIN_TIMEOUT })
    // Which package the .bin entry resolves into; undefined under pnpm's shims.
    const provenance = yield* consumer.binProvenance("my-tool")
    // The MCP bin: the command runBin would spawn, stdin left open for the probe.
    const probe = McpProbe.initialize(consumer.command("my-tool-mcp", [], { env }))
    const { response, stderr, exitCode } = yield* probe.pipe(Effect.timeout(BIN_TIMEOUT))
    yield* Effect.log(
      `${consumer.manager}: version exit=${version.exitCode}, bin from ${provenance?.package ?? "a shim"}, initialize error=${response.error !== undefined}, stderr="${stderr}", exit=${exitCode}`,
    )
  }
}).pipe(Effect.scoped, Effect.timeout(BUDGET), Effect.provide(Live))

void program
```

Typecheck-only: this packs and installs into scratch directories under real
package managers, which this reference cannot run as a doc example. Every
other rule here still applies to a real suite built on it:

- The MCP half of the proof is `McpProbe.initialize`, not a hand-rolled
  spawn-and-write-JSON-RPC harness — see [MCP servers](../mcp.md)'s
  [`testing.md#packed-install-proof`](../mcp/testing.md#packed-install-proof)
  for the full assertion shape (`response.error` undefined, empty `stderr`,
  exit `0`).
- `PackedInstall` probes every requested manager with `--version` itself,
  so a test never gates a per-manager block on `PATH`. Under the default
  `require: "any"` a manager that does not answer lands in
  `result.unavailable` and the run carries on with the rest (it fails
  `NoManagerAvailable` only when none answers); `require: "all"` fails
  `ManagerUnavailable` on the first one missing. Use `"all"` wherever every
  listed manager is provisioned — CI — so a missing manager is a failure
  there, and `"any"` on a developer machine, where it is a skip; log
  `result.unavailable` so the skip is visible.
- `PackedInstall` is **POSIX-only** and fails `UnsupportedPlatform`
  elsewhere.
- The installs run one after another, so an outer `Effect.timeout` has to
  cover every manager's probe and install, every package's pack, and what the
  test does per consumer — a tighter guard fires first as a `TimeoutError`
  naming no manager, which reads like a hang rather than a configuration
  mistake. `PackedInstall.timeoutBudget` computes that from the run's own
  ceilings; never hand-multiply one, and never recount the closure by hand:
  `PackedInstall.closure(carrier, options?)` returns the names the run will
  pack, from the same planner, equal to `Object.keys(result.tarballs)` in
  order. Pass the run's own options object as its second argument when the
  run sets `closure`, `overrides` or `workspaceOverrides`. A closure heavy
  with prebuilt packages can lower the two-minute per-package ceiling with
  `packTimeout`; pass the same value to the budget.
- Run a CLI bin with `consumer.runBin`: a non-zero exit is a result
  (`exitCode`), and a bin that cannot spawn or outlives its ceiling (one
  minute by default) fails `BinFailed` naming the manager. It runs under
  the environment the install used, with `options.env` layered over it after
  the scrub, so an explicit entry such as `CI: "true"` wins and `undefined`
  removes a variable. The test needs no `@effected/commands` import and no
  second `scrubEnv`.
  Put state such as `XDG_DATA_HOME` under `result.scratch` instead of a
  second temporary directory. For a bin a probe drives itself, such as an
  MCP server under `McpProbe.initialize`, `consumer.command(name, args?,
  options?)` is the command `runBin` builds, same environment and working
  directory, with stdin left open.
- **Who declares the bin decides what the run can prove** (see
  [carrier-entry-contract.md](./carrier-entry-contract.md#who-declares-a-bin)).
  Under npm and bun the layout is flat, and any other installed
  package that declares a bin of the same name can take the carrier's
  `.bin` slot, so the carrier identity (its `--version` suffix) is lost
  there. `PackedInstall.run` refuses that by default: a packed package other
  than the carrier that declares one of the carrier's bin names fails
  `BinConflict` before any install. It reads the packed packages' `bin`
  fields only, never `directories.bin` or a registry dependency. A tool
  that shares bin names on purpose, because its front ends also stand
  alone, passes `allowSharedBins: true`: the bins are still checked
  present, but `runBin` may run a front end's. `consumer.runCarrierBin(name)`
  then proves the carrier's own shim, resolving it through the carrier's
  installed `bin` map whichever package took the slot and running it with
  `node` (so a Node script, shebang flags dropped, and its executable bit
  not proven), and
  `consumer.carrierCommand(name)` yields the same command, stdin open, for
  `McpProbe`. `consumer.binProvenance(name)` reads the `.bin` symlink and
  names the package it resolves into: assert the carrier under carrier-only
  bins, or record which package won under shared bins. pnpm writes shell
  shims, for which it returns `undefined` — the only meaning `undefined`
  has — and pnpm's isolated layout links only the consumer's direct
  dependencies at the top level anyway. A link into no named package fails
  `UnownedBin`, and a dangling one `MissingBin`.
- The test file is the edge that supplies the host environment: pass
  `process.env` as `env`. `PackedInstall` needs the WHOLE environment, which
  `Config` cannot enumerate, to strip the package-manager trap variables
  (`npm_*`, `pnpm_config_*`) before every install; read single
  keys such as `CI` through `Config` instead. Nothing under `./testing`
  reads `process` itself. `PackedInstall.scrubEnv(...)` returns the same scrubbed
  environment for any spawn that goes through neither `runBin` nor
  `command`. Declare every package the consumer's own code imports
  besides the carrier in `consumerDependencies` — pnpm links only declared
  dependencies at a project's top level.
- While a dogfood loop links an unreleased sibling build into the workspace
  (`pnpm-workspace.yaml` `overrides:` `"@scope/name": "file:<dir>"`), the
  scratch consumers would still resolve that package from the registry,
  where the new surface does not exist yet. Pass `workspaceOverrides: true`
  to install the linked builds in every consumer too, or name them in
  `overrides` (package name to a publish-ready directory or a `.tgz`); both
  steer the closure's transitive references to the supplied tarball under
  every manager. Without it the packed suites go red for the whole loop
  (the packed carrier imports a surface the registry lacks), and leaving it
  set is harmless afterwards: with no `file:` override in the workspace it
  installs nothing extra.
- **Force the first Turborepo run after you link an unreleased build** through
  a `file:` override, and the first run after each rebuild of the linked
  directory: `pnpm turbo run build test --force`, or the repository's own
  task names with `--force`. The linked package's contents are not among a
  task's hash inputs, so an unforced run hits the cache and replays the
  builds, type-checks and tests that ran against the registry copy. The
  replayed log is green and proves nothing about the linked build.

### A vitest file: sizing the timeout from the closure

vitest fixes a test's timeout when the test is **declared**, before any test
body runs, but `closure: "auto"` is only known once the workspace is read.
So plan it at **module evaluation**, with a top-level `await`, and gate that
await on the prod build existing: without the build there is nothing to
pack, and the suite skips rather than fails. Keep **one** options object and
hand it to both `PackedInstall.closure` and `PackedInstall.run`, so the
planned names are exactly the run's tarballs (overrides included), and
assert that they are:

```ts
// __test__/e2e/packed-install.e2e.test.ts, two levels below the workspace root
import { resolve } from "node:path"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { assert, describe, it, layer } from "@effect/vitest"
import { McpProbe } from "@effected/mcp-kit/testing"
import { Workspaces } from "@effected/workspaces"
import type { PackedInstallOptions } from "@effected/workspaces/testing"
import { PackedInstall } from "@effected/workspaces/testing"
import { Config, Duration, Effect, Layer } from "effect"

const ROOT = resolve(import.meta.dirname, "..", "..")
const Live = Workspaces.layer({ cwd: ROOT }).pipe(Layer.provideMerge(NodeServices.layer))

// Read through Config, so a test can stub it; an unparseable CI counts as unset.
const UNDER_CI = Effect.runSync(
  Config.Boolean("CI").pipe(Config.withDefault(false), Effect.orElseSucceed(() => false)),
)

/** ONE options object: closure plans with it, run installs with it. */
const RUN: PackedInstallOptions = {
  carrier: "@scope/plugin",
  closure: "auto",
  workspaceOverrides: true, // linked sibling builds reach the scratch consumers too
  managers: ["npm", "pnpm", "bun"],
  bins: ["tool", "tool-mcp"],
  env: process.env, // the whole host environment, which PackedInstall scrubs
  require: UNDER_CI ? "all" : "any",
  installTimeout: "3 minutes",
  packTimeout: "30 seconds",
  // allowSharedBins: true, // only if the front ends deliberately share the bin names
}

// Module evaluation, before describe runs: is the prod build there, and what
// does a missing one mean? Skip off CI, FAIL under CI (see the warning below).
// `gate` reads CI through Config, so here the process environment decides.
const GATE = await Effect.runPromise(
  PackedInstall.preflight(RUN).pipe(Effect.flatMap(PackedInstall.gate), Effect.provide(Live)),
)
// PackedInstall is POSIX-only.
const RUNNABLE = GATE.action === "run" && process.platform !== "win32"

// The names the run will pack.
const PACKED = RUNNABLE ? await Effect.runPromise(PackedInstall.closure(RUN.carrier, RUN).pipe(Effect.provide(Live))) : []
const BUDGET = PackedInstall.timeoutBudget({
  managers: RUN.managers,
  installTimeout: RUN.installTimeout,
  packTimeout: RUN.packTimeout,
  packages: PACKED,
  perConsumer: "3 minutes", // two one-minute bin runs plus a 30-second probe, with headroom
})

// Under CI a missing prod build is a failure, never a silent skip.
describe.runIf(GATE.action === "fail")("packed install prod build", () => {
  it("exists", () => assert.fail(GATE.message))
})

describe.runIf(RUNNABLE)("packed install", () => {
  layer(Live, { excludeTestServices: true })((it) => {
    it.effect(
      "the carrier's bins work from a packed install under every available manager",
      () =>
        Effect.gen(function* () {
          const result = yield* PackedInstall.run(RUN)
          assert.deepStrictEqual(Object.keys(result.tarballs), [...PACKED])
          const env = { XDG_DATA_HOME: `${result.scratch}/xdg` }
          for (const consumer of result.consumers) {
            // What a user typing the bin name gets, and the carrier's own shim.
            const typed = yield* consumer.runBin("tool", ["--version"], { env })
            const own = yield* consumer.runCarrierBin("tool", ["--version"], { env })
            assert.strictEqual(typed.exitCode, 0, `${consumer.manager}: ${typed.stderr}`)
            assert.include(own.stdout, "via @scope/plugin", consumer.manager)
            const mcp = yield* consumer.carrierCommand("tool-mcp", [], { env })
            const probe = yield* McpProbe.initialize(mcp).pipe(Effect.timeout("30 seconds"))
            assert.isUndefined(probe.response.error, consumer.manager)
          }
        }).pipe(Effect.timeout(BUDGET)),
      // vitest's own guard a minute above the Effect's, so a named PackedInstallError fires first.
      Duration.toMillis(BUDGET) + 60_000,
    )
  })
})
```

When the test has no use for the names, `PackedInstall.timeoutBudgetFor(RUN,
{ perConsumer })` plans and budgets in one Effect, taking `managers`,
`installTimeout` and `packTimeout` from the same object; await it the same
way. Keep `closure` when the test asserts the tarballs, as it should.

Gate the whole suite on the carrier's production build existing, through
`PackedInstall.preflight(RUN)` (`{ ready, missing }`: the absolute
`package.json` paths under `packFrom` that are absent) and
`PackedInstall.gate(preflight)` (`"run"`, `"skip"` off CI, `"fail"` under CI,
with a message naming the missing paths). `gate` reads `CI` through `Config`,
so a test stubs it with a `ConfigProvider` instead of touching `process.env`. Do not hand-roll
an `existsSync` and a plain skip: the recipe above is the whole gate, and it
needs no vitest wrapper. Manager availability needs no gate of its own:
`require` above is that policy.

**The pull-request test job must run the prod build before the
packed-install tests.** `PackedInstall` packs `dist/prod/npm/pkg`, and a
vitest setup or a reusable workflow's test job usually builds nothing,
because workspace links resolve to `src/`. A plain skip gate then skips in CI for ever and the suite stays
green having proven nothing (okfit's first version would have done exactly
that). That is why the gate fails under `CI` rather than skipping: add the
prod build (`pnpm build` of the carrier's closure) as a step
before the test step, and the fail branch can never fire.

### Driving a bin with input

`consumer.runBin(name, args, { stdin })` and `consumer.runCarrierBin(...)`
take a string, bytes or a `Stream<Uint8Array>`, write it and close the
pipe; omitted (or `""`), the bin's stdin is the null device and reads end of
input at once, so a stdin-reading bin exits instead of hanging. A framed
language-server session that must end with `shutdown` and `exit` therefore
needs no hand-built `ChildProcess`: send the whole conversation as `stdin`
and read `stdout`. A session that must interleave with the bin's replies
still goes through `command` / `carrierCommand`, which leave stdin open.
