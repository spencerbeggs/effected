# @effected/mcp-kit

The boundary layer of an `effect/ai` MCP server: stdio wiring that
keeps stdout the JSON-RPC wire, tool-failure shaping, and strict-input
walkers, structured outcomes and idempotent replay — plus a Node-only
`./node` subpath (stdio capture) and a `./testing` subpath for driving a
built server from a test.
Protocol handling, tool registration and the wire format stay core's; this
package fixes the defaults consumers kept getting wrong.

**Design doc:** `@./okf/modules/mcp-kit.md` — Load when: changing the public
surface, the stdio launch/teardown shape, the tool-failure message contract,
or the strict-input walker. `okf/modules/mcp-kit.md` stays `status: draft` until
the user verifies it.

## IO through core, one licensed exception in `src/`

`src/` never reads `process` (the guard is `__test__/boundary.test.ts` over
`SourceBoundary.scan` from `@effected/workspaces/testing`; it skips comments,
strings, template text and regex bodies, so only a code-level reference
counts), never imports `node:` or an `@effect/platform*` package (one
licensed exception: `src/StdioCapture.ts`, behind `./node`, imports
`node:async_hooks` and `node:stream`; the boundary test pins the waiver to
exactly those two offences; why → `@./okf/decisions/mcp-node-subpath.md`),
and never calls `console.*`. `Console` is reached only through core's
`Console.Console` reference. stdout is the JSON-RPC wire; any unguarded write
to it corrupts the protocol.

**Nothing in the kit may depend on this package except an application.**
`@effected/mcp-kit` never takes a runtime dependency on `@effected/cli-kit` or
`@effected/workspaces` — a CLI boundary and an MCP boundary are siblings,
both front ends, never layers on each other; `@effected/workspaces` is a
devDependency for `SourceBoundary` only, and the boundary test forbids
importing it from `src/`.

## Peers

`@effected/kit` (workspace `^`) and `effect` (`catalog:effected:peers`).
`Remediation` from `@effected/kit` is the shape `ToolFailure` folds into a
wire message, `UntrustedText` is what `ToolFailure.line` calls (opt-in:
nothing sanitises a refusal reason or an outcome field automatically), and `ProcessGuard` from `@effected/kit/guard` is the whole
guard half of `McpGuard.run`. The peer floor must include an engine version
that ships `./guard`.

## Exports

`@effected/mcp-kit` (`src/index.ts`): `McpStdio` (`protocols`, `layer`, `launch`,
`teardown`), `McpTelemetry` (`make`; instances carry `layer` and
`beforeExit`), `McpResourceSet` (`make`; instances carry `reconcile` and
`listed`), `McpToolkit` (`layer`), `ToolFailure` (`fields`, `message`,
`truncate`, `line`, `ECHO_LIMIT`, `ENGINE_ECHO_LIMIT`), `ToolInputSchema`
(`unknownKeys`, `formatUnknownKeys`, `objectRooted`), `ToolOutputSchema`
(`objectRooted`), `ToolRefusal` (`refuse`), `ToolOutcome` (`ok`, `error`,
`envelope`, `failure`, `catchAsEnvelope`, `isFailure`), `ToolReplay`
(`marker`, `success`, `storeKey`, `wrap`), plus the `ToolOutcomeEnvelopeOptions`, `ToolOutcomeErrorInput`,
`ToolOutcomeFailure`, `ToolOutcomeFailures`, `ToolOutcomeSuccessCheck`, `ToolReplayOptions`, `ToolReplayStore`,
`McpResourceEntry`, `McpResourceSetChange`, `McpStdioOptions`, `McpStdioRegistrationServices`, `McpLaunchOptions`, `McpTelemetryOptions`, `McpToolkitOptions`, `UnionHandlerOptions`, `UnionTool`,
`UnionToolOptions`, `UnknownKeysLevel` and `FormatUnknownKeysOptions`
types. `McpToolkit` also carries `unionTool`, `unionHandler` and `provideLifetime`.

`@effected/mcp-kit/guard` (`src/guard.ts`): `McpGuard` (`run`, and `parseInjectCrash`, which is `ProcessGuard.parseInjectCrash`), plus the
`InjectCrash` (its return), `McpGuardHost`, `McpGuardPolicy`, `McpGuardedServer` and
`McpGuardRunOptions` types. **Its only static runtime import is
`@effected/kit/guard`, which itself imports nothing**: the guards must
be listening before `effect` or the server graph evaluates. `McpGuard.run`
is `ProcessGuard.run` (listeners, policy, `startup failed`, `injectCrash`,
formatter) with an MCP launch in its `load`: it hands the loaded `format`
to `guard.useFormat`, the loaded `beforeExit` (a telemetry flush the guard
awaits, bounded by 2 seconds, before a guard exit) to
`guard.useBeforeExit`, and `guard.markConnected` to `McpStdio.launch`'s
`onReady`. Behaviour belongs in the engine, not here. The server half
lives in `src/internal/guardLaunch.ts` behind a dynamic `import()`;
`entrypoints.test.ts` pins the graph (and walks the installed
`@effected/kit/guard` to zero packages), so a static import added to
`McpGuard.ts` fails it.

`@effected/mcp-kit/node` (`src/node.ts`): `StdioCapture` (`install`, `discard`, `nullWritable`;
instances carry `toStderr`, `run`, `capture`), plus the `StdioCaptureHost`,
`StdioCaptureOptions` and `StdioSink` types (`StdioSink` is both a
patched stream and a sink). `discard` is a write-only sink;
`nullWritable()` is a fresh real `Writable` (a pipe target that takes
`setMaxListeners`), one per consumer because a pipe can end it. Node-only
because of `node:async_hooks` and `node:stream` (the boundary test waives
exactly those two imports in `StdioCapture.ts`); `entrypoints.test.ts` pins that neither `.`
nor `./testing` reaches it. `install(process)` patches each stream's
`write` once per process: the registry (one `AsyncLocalStorage` plus each
stream's original `write`) lives behind a `globalThis` `Symbol.for` key
shared across kit copies and is keyed by the STREAM, so two host objects
over one stream never stack patches. `capture` forks its effect on a
root fiber started inside the context, with fork and finalizer install
masked (an interrupt between them orphaned the fiber; the interrupt test
caught it).

`@effected/mcp-kit/testing` (`src/testing.ts`): `McpHarness` (`make`; instances
carry `initialize`, `initializeWith`, `sentSoFar`, `receivedSoFar`, `settle`, `receivedCount`, `discover`, `listTools`, `listResources`, `callTool`, `readResource`, `request`,
`startRequest`, `notify`, `sendRaw`, `awaitOutboundMethod`, `stderrSoFar`,
`consoleLogSoFar`, `close`, `stop`), `McpProcess` (`spawn`; instances carry `send`,
`sendRaw`, `nextLine`, `readUntilResponse`, `handshake`, `closeStdin`,
`exitCode`, `stderrSoFar`, `stderrUntil`, `stderrFinal`, `stdoutSoFar`, `transcript`, `connected`, `pid`, `kill`), `McpProbe` (`initialize`),
`McpTestFailure`, `McpToolAudit` (`check`), plus the `McpHarnessOptions`,
`McpProbeOptions`, `McpProbeResult`, `McpProcessStderrUntilOptions`, `McpProcessTranscript`, `McpToolAuditPolicy`, `JsonRpcMessage`,
`ServedTool` and `ServedResource` types.

## Load-bearing decisions

- **`McpStdio.launch` reports a launch failure itself, on stderr, rather
  than trusting `Effect.provideService(References.LogToStderr, true)`
  alone.** `provideService` restores the ambient context the moment its own
  effect exits, and `runMain`'s own report runs via `Effect.tapCause`
  *outside* anything the program provides — so a bare
  `Layer.launch(Main).pipe(Effect.provideService(LogToStderr, true))`
  typechecks and serves, but a launch failure still prints through
  `console.log`, onto the wire. `launch` instead catches the cause, logs it
  on stderr, and re-raises a `LaunchFailed` marked
  `[Runtime.errorReported] = false` so `runMain` never reports it a second
  time, keeping the original exit code via `[Runtime.errorExitCode]`.
- **`McpStdio.layer` MERGES `LogToStderr` into its own output** with
  `Layer.provideMerge`, not `Layer.provide` — so every layer composed WITH
  it logs to stderr too, not only the wiring `McpStdio.layer` builds
  internally.
- **`McpTelemetry.make` is `@effected/kit`'s `ProcessTelemetry.make`**
  (it delegates; the implementation, its `ProcessTelemetry:` stderr
  reports and its defect live in kit, and `McpTelemetry.test.ts` is still
  the full behaviour suite). It builds the application's telemetry layer once, in
  a `ManagedRuntime`, and shares it two ways: `layer` (an
  `acquireRelease` over the runtime's context, released by the server's
  scope) and `beforeExit` for `McpGuardedServer`. The runtime builds on a
  root fiber outside `McpStdio.launch`, so the layer gets `LogToStderr`
  by `Layer.provideMerge` (the build, and the flush through the built
  context); without it an exporter's warnings land on stdout (the stdout
  test's mutation caught it). `beforeExit` never builds: before the
  layer starts building, or after its release, it does nothing. It joins
  a flush already in flight, runs on `Effect.runPromiseExit` so it never
  rejects, and logs a failure once on stderr. It never releases the layer:
  the server keeps serving while the guard waits. One helper serves one
  server: a second build of its `layer` (concurrent, in a second memo map,
  or after the release) dies naming `McpTelemetry.make`, because a shared
  build would be disposed under the second server and drop its spans. The helper takes the
  flush as an effect because `src/` may not import an exporter
  (`__test__/telemetry-imports.test.ts` at the root); the application
  pre-provides the exporter's `HttpClient`. `McpTelemetryOptions.loggers` passes through to
  `ProcessTelemetry`'s, which installs the server's loggers beneath the layer while it builds.
- **`LogToStderr` does not reach `Logger.consoleJson`, `consoleLogFmt` or
  `consoleStructured`.** All three are `Logger.withConsoleLog(format)`,
  which calls `console.log` unconditionally (vendored
  `packages/effect/src/Logger.ts:265-271`, the three at `:917`, `:942`,
  `:965`); only the default logger and `consolePretty` read the reference
  (`internal/effect.ts:6898` and `:6754`). Under `McpStdio` a server must
  not install them: stdout is the wire. Wrap a formatter in
  `Logger.withConsoleError` instead. `McpHarness.test.ts` pins both sides
  through `consoleLogSoFar`.
- **`McpStdio.layer` guards the server's stdin.** Core's stdio decoder
  keeps serving past a line it cannot use (Effect-TS/effect PR #8541) and,
  probed on Effect 4.2, answers most of them itself: `-32700` for a line
  that is not JSON, `-32600` for JSON that is no JSON-RPC message, and a
  blank line skipped. An over-cap line gets a `-32603` Internal error
  with `id: null` (probed on Effect 4.2.1; before it, a defect response whose
  `id` was `-32603`), not the `-32700` a line the server cannot read calls
  for. That case alone keeps the guard needed. It answers every
  such line itself, a non-JSON one included, before core sees it, so none is
  answered twice; retiring it needs core to answer the over-cap line with a
  `-32700` first. `McpStdio.layer` provides the
  server a `Stdio` (`src/internal/StdinFrames.ts`) that frames stdin the
  way core does (streaming UTF-8 decode, BOM stripped only at stream
  start), answers a non-JSON or over-cap (16 Mi code units) line with a
  `-32700` parse error, drops JSON-whitespace lines, and answers JSON that
  is no JSON-RPC message core can handle with a `-32600` Invalid Request:
  a non-object non-array value, an object with a non-string `method` and
  no usable `id`, and an object with neither `method` nor `id`. A line
  whose `method` starts with `@effect/rpc/` goes to core like any other:
  core serves MCP with its RPC control messages off (Effect-TS/effect PR
  #8509), so it ignores such a notification and answers such a request
  `-32601`; probed, an unguarded server keeps serving after an
  `@effect/rpc/Eof` notification. Arrays, responses and
  requests with an `id` go to core, which answers or ignores them
  correctly itself — probe before widening the guard, and keep the
  `answerFor` classes in step with what core actually does. Its state lives once per `Stdio`, not
  per subscription: core re-subscribes to stdin after any failure in its
  read loop, and a held partial line must survive that. The guard layer is minted per
  `McpStdio.layer` call (`makeGuardedStdio()`), never a module constant,
  which layers would memoize and share across servers in one graph.
  Toolkit handlers still see the ambient `Stdio`: the guard is
  `Layer.provide`d to `layerStdio` alone.
- **One `McpStdio.layer` server per layer memo map.** Core's
  `McpServer.layerStdio` builds a fresh stdio protocol per call
  (Effect-TS/effect PR #8506), so each server reads its own `Stdio`, but the
  tool registry is still shared: core's `McpServer.layer` is a module
  constant, and `McpServer.toolkit` / `McpToolkit.layer` register into
  whichever copy their memo map holds. Two servers whose builds share a
  memo map each list both servers' tools. Merging both into one graph
  shares the map, and so does building or providing the second anywhere
  under the first's `Effect.provide`: nested `Layer.build` and
  `Effect.provide` fork the ambient memo map
  (`CurrentMemoMap.forkOrCreate`). Isolate a server by wrapping its **whole bundle**
  (its toolkit layers together with `McpStdio.layer`, plus its `Stdio` if
  that is per server) in `Layer.fresh`: probed, each server then gets its
  own registry, tools included. The trap is a
  `Layer.fresh` boundary **between** a toolkit and `McpStdio.layer`: fresh
  around `McpStdio.layer` alone, with the toolkit outside it, builds a
  second, empty registry, so the server serves no tools even when it is
  the only server. That is what failed 35 of the harness and toolkit tests
  when it was tried (tool calls stopped resolving). Its own
  `ManagedRuntime`, `Effect.provide(layer, { local: true })` or its own
  process isolate a server too. Servers isolated this way each need their
  own `McpTelemetry.make`. This is core's behaviour with or without
  the guard. `McpHarness.make` builds with a fresh memo map
  (`Layer.buildWithMemoMap(…, Layer.makeMemoMapUnsafe(), scope)`) for this
  reason, so a harness never shares an ambient server's protocol.
- **Code after a completed `Effect.provide` of a stdio server never
  runs.** Core's `makeProtocolStdio` captures the fiber that builds it and
  interrupts that fiber when its stdin loop ends
  (`ensuring(forkDetach(Fiber.interrupt(fiber)))`), which closing the
  provide's scope does. Tests serve a server through `McpHarness`.
- **No harness wait outlives the server.** Every `McpHarness` response wait
  and `awaitOutboundMethod` races a stop signal and a corruption signal, so a
  server that stops before responding, or writes a non-JSON-RPC line under
  `strictStdout`, fails or dies the wait instead of hanging the test. The stop
  signal fires only after the stdout router has routed every line the server
  wrote (`Queue.end(stdout)` then `Fiber.await(router)`): a draining server's
  last responses are written just before it stops, and failing the waits
  first raced them (the drain test caught it).
- **`McpHarness.settle` is a ping barrier, not a clock.** Server-initiated
  frames are recorded in `route` beside the consumed `inbound` queue, and a
  response is routed after every line written before it, so a ping's answer
  proves the frames it overtook are recorded. `settle` pings until two in a
  row bring no new frame; `receivedCount` settles first. It cannot see work
  the server starts later by itself, and its TSDoc says so.
- **Core's stdio server drains at stdin EOF.** In-flight requests still
  answer, then the server stops and the process exits 0 (pinned against a
  spawned process in `McpStdio.test.ts` and in-process in
  `McpHarness.test.ts`). So `McpHarness.close` (stdin EOF) leaves a request
  that never completes pending forever; `McpHarness.stop` interrupts the
  server fiber instead, failing every wait with `ServerStopped`.
- **`closeStdin` (`McpProcess`) and `close` (`McpHarness`) both use
  `Queue.end`, never `Queue.shutdown`.** `end` delivers every frame already
  offered before closing; `shutdown` would drop a frame sent immediately
  before close.
- **`McpProbe` holds stdin open until the id-1 response arrives, then
  closes it.** Closing stdin right after writing — every hand-rolled smoke
  test did this — proves nothing against a server that stops at EOF without
  answering what is in flight: it drops the in-flight response, exits
  0, and reads as a pass with no response.
- **`McpProcess.connected` is the contract of `LspProcess`'s own `connected`.** `send` records each `initialize` id, and
  `nextLine` (under every reader) marks the process connected when it takes an error-free response to one; a
  stateless `server/discover` handshake leaves it `false`.
- **`McpProcess.handshake` always uses id 1.** A test's own requests should
  start at id 2 or above — the harness does not reserve or check this, so
  reusing id 1 collides with the handshake's own response.
- **Only `additionalProperties: false` closes a node.** `ToolInputSchema`
  and `McpToolAudit` both treat a missing value, `true`, or a schema-valued
  `additionalProperties` (a `Record`'s value schema) as open, matching what
  core itself emits — never the looser "any falsy-ish value closes it"
  reading.
- **`McpToolAudit.check` reports a duplicate tool name under EVERY
  policy.** The duplicate-name check runs unconditionally, independent of
  `input`/`requireTitle`/etc. — a duplicate is a violation on any audit, not
  something a permissive policy exempts.

- **`McpToolkit.layer` appends to core's parameter report, never
  pre-empts it.** Core decodes a strict tool with `errors: "all"`
  (Effect-TS/effect PR #8508), naming every excess, missing and invalid
  field in one `InvalidParams`; a kit pre-check in front of it would hide
  the missing and invalid fields. The `addTool` decorator catches that
  `InvalidParams` as it leaves the registered handler (a handler's own
  `InvalidParams` leaves the same way: core answers it as invalid input, not as a
  declared failure) and appends one
  `Accepted params at <path>: …` line per payload level with an unknown
  key, walked by `ToolInputSchema.unknownKeys` over the served input
  schema (`keys matching …` for `acceptedPatterns`; `This tool accepts no
  params.` for a zero-parameter root). That list is a consumer contract
  (vitest-agent documents it): an agent fixes the call from the reply
  alone. Only a `unionTool` gets a kit decode (core refuses union roots),
  with the same `errors: "all"` and the same lines. `unknownKeyMessage` on
  both option types is a deprecated no-op, kept for one minor.
- **`McpToolkit.provideLifetime` captures through `Layer.fromBuild`, never the
  fiber's `Layer.CurrentMemoMap`.** Under `Layer.fresh` the two differ: the
  fiber's map would share the layer between servers `Layer.fresh` isolates
  (probed: 1 build where the plain layer gives 2). `buildWithMemoMap` adds
  `CurrentMemoMap` to the layer's outputs, the only key it adds, so that one
  is omitted; a new key in core's built context needs adding there. Without
  `Layer.fresh` a handler still sees the server's map, through core's own
  registration capture.
- **`ToolOutcome` and `ToolRefusal` share one error shape**
  (`ToolFailure.fields` plus `_tag`). A refusal is a declared failure
  (`isError`, message text only); an outcome is `{ ok: false, error }` on the
  success channel, delivered as `structuredContent`. `catchAsEnvelope` is
  built on core's `catchTags` (own-key case lookup, so a `"toString"` tag
  stays in E), so use it inline in the pipe: E is inferred from the piped
  effect. `ToolReplay` skips storing exactly what `ToolOutcome.isFailure`
  accepts.
- **`ToolOutcome.envelope` rejects a success member without `ok: true`, and
  injects nothing.** The `success` parameter is
  `S & ToolOutcomeSuccessCheck<S, O>`: the check reads `S["Encoded"]` and
  resolves to a string literal carrying the message, which is what the
  compiler prints. Core's encoder drops a handler's undeclared `ok: true`,
  so an ok-less success reads as a failure to `if (!result.ok)`. Injecting
  `ok` was rejected: it would change a served schema behind its author.
  `successWithoutOk: true` (a literal in the call; `O` is a `const` type
  parameter) is the opt-out for a shape fixed elsewhere. `McpToolAudit`
  runs the same rule over the served `outputSchema` by default, for what
  the type cannot see (`any`, a cast, a hand-built union); its
  `successWithoutOk` names the opted-out tools. A call from a generic
  wrapper, where `S` is still a type parameter, leaves the check deferred
  and is rejected like a `Schema.Top`-typed schema.
- **`ToolReplay` requires core's `KeyValueStore` in `R` unless `store` is
  given** (never a kit store service). `ToolReplayStore` is just `{ get, set }`,
  a caller-supplied port (`get` answers `undefined`, the `KeyValueStore.get`
  contract, so a `KeyValueStore` value fits as is); a given store drops
  `KeyValueStore` from `R` through a conditional on the `Store` type
  parameter. It stores through the JSON codec `KeyValueStore.toSchemaStore`
  uses, built once per `wrap` rather than per call, under `<tool>:<key>`, treats every store or decode failure as a miss or a
  skipped write (debug-logged), never stores an `ok: false` value, and
  throws at wrap time on a tool name containing `:`. Replay, not
  exactly-once. The key is the request's whole identity (no params or
  schema-version check, rows never expire). `ToolReplay.success` is
  `Schema.fieldsAssign(marker)`, which drops the struct's own `.check()`
  refinements: apply checks to its result.
- **`McpResourceSet` removes by hiding, and batches by running together.**
  Core cannot unregister a resource, so every resource of a set is
  registered behind one `McpServer.visibility` gate over the set's own
  record: a removed URI leaves `resources/list` and reads as core's own
  unknown resource, on every revision. Core announces `list_changed` per
  `addResource` and merges announcements made in one scheduler turn;
  sequential registrations inside a request are NOT merged (the first waits
  for delivery; the control test pins three for three), so a reconcile runs
  its registrations and its own announcement with unbounded concurrency.
  The record is written before core announces, so a client that lists on
  the announcement sees the entry, and rolled back if the registration does
  not finish. The registered content looks the held entry up per read,
  which is how an unchanged entry runs its latest `content`. `make`
  captures its context for request-level services and caller middleware;
  the caller's own fiber context wins on a conflict.
- **`McpHarness` lets `ping` through before `initialize`**: a stateful
  server answers it `{}` (Effect-TS/effect PR #8505). Every other request
  still fails `NotInitialized` unsent.
- **A pattern-keyed `Schema.Record` is served with `patternProperties`
  only when its RegExp has the `u` flag** (Effect-TS/effect PR #8482);
  without it the record is served open and `ToolInputSchema.unknownKeys`
  accepts any key there.

See `okf/modules/mcp-kit.md`'s "Spec amendments" table (A1–A10) for the full
list, each amendment against the original design spec.

## `./testing` split

`src/testing.ts` is a separate entrypoint, exported at
`@effected/mcp-kit/testing`, so test tooling never enters a server's runtime
import graph. It carries no boundary exception of its own — reachability
from `src/index.ts` is pinned by a test that asserts the two graphs never
cross.

## Test and build

Tests live in `__test__/`, use `@effect/vitest`, assert with `assert.*` —
never `expect`.

```bash
pnpm vitest run --project @effected/mcp-kit   # this package's tests, from the repo root
pnpm build --filter @effected/mcp-kit   # from the repo root
```
