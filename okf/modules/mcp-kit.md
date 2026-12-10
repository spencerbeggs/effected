---
type: Module
title: "@effected/mcp-kit"
description: The boundary-tier MCP front end — stdio server wiring with a JSON-RPC stdin guard, tool-failure shaping, the ok:false outcome envelope, idempotent replay, JSON-schema input walkers for Tool.dynamic tools, and strict-by-default toolkit registration — plus a Node-only ./node stdio capture and an in-process/spawned testing subpath.
status: draft
x-okfit-kind: package
resource: ../../packages/mcp-kit
x-okfit-layer: boundary
tags: [architecture, bundle]
generated:
  by: "okfit/claude-code"
  at: 2026-12-10T06:41:09Z
x-okfit-integrity:
  generated:
    body: 476c1881ce64e195
---

# @effected/mcp-kit

`@effected/mcp-kit` is the MCP twin of [`@effected/cli-kit`](cli-kit.md) — the boundary
layer for an `effect/ai` MCP server, never a second MCP framework.
Protocol handling, tool registration and the wire format stay core's; this
package fixes the defaults three consumer repos got wrong independently: an
unhandled failure report landing on stdout (the JSON-RPC wire itself), a
spawned test client that hangs when its child exits, and a smoke test that
closes stdin while a request is still in flight.

## Tier and dependency posture

[Boundary tier](../glossary/library-tier.md): IO is discharged through core
contracts (`Stdio`, `ChildProcessSpawner`) required in `R`, never through a
platform package taken as a dependency. The one exception is the opt-in
`./node` subpath, licensed for `node:async_hooks` and `node:stream` in one
file ([decision](../decisions/mcp-node-subpath.md)). It depends on `effect`
and [`@effected/kit`](kit.md), both peers, and never on `@effected/cli-kit` —
the forbidden-edges list in the front-end-kit design holds for this
package exactly as it holds for `cli-kit`: no edge from `mcp-kit` to `cli-kit`, none
from `cli-kit` to `mcp-kit`, none from `mcp-kit` to `workspaces`.

## Public surface

| Export | Contract |
| --- | --- |
| `McpStdio.protocols` | `[McpProtocol.v2026_07_28, v2025_11_25, v2025_06_18]`. Stateless first; never a single entry; `initialize` only matches stateful adapters; a request with no session and no `_meta` falls to `protocols[0]`; at most one stateless adapter. |
| `McpStdio.layer` | `<RA, RE, RR>(options: McpStdioOptions<RA, RE, RR>) => Layer<McpServer \| McpRequest<"Requires", Scope>, Exclude<RE, IllegalArgumentError>, Stdio \| McpStdioRegistrationServices<RR>>`. `McpStdioOptions` is `{ name; version; instructions?; description?; websiteUrl?; icons?; extensions?; cacheHints?; protocols?; registrations? }`, generic over the registration layer's types and defaulting to `never`. `websiteUrl`, `icons` and `extensions` (capability extensions keyed `vendor/name`) are reported to the client in `server/discover` and `initialize`; `cacheHints` is core's option forwarded unchanged, how long a client may treat each list result as fresh, and only the stateless `2026-07-28` revision carries it. Omitted kinds keep a zero `ttl`, and a positive one lets a client keep showing a list after registrations change until it expires, so raise it only for a list fixed for the server's lifetime (the effected server's tool list is). `registrations` is core's option of the same name: the server's toolkit, resource and prompt layers, built before the first request under `LogToStderr`; the transport discharges each `McpRequest<"Requires", Scope>` marker, and `McpStdioRegistrationServices<RR>` is what the registrations need that the layer does not supply. The output carries no `McpServerClient`: core provides it only when every protocol is stateful, and the default list includes the stateless `v2026_07_28`, so a handler reads the client from `McpSchema.McpRequestContext`. `McpServer.layerStdio` with `LogToStderr` **merged into its own output** (`Layer.provideMerge`, not `Layer.provide`). An `IllegalArgumentError` (a bad `protocols` list, or a registration failing with one) dies, because it is the implementer's own defect (A2); every other registration error stays typed in the error channel. The server's `Stdio` is wrapped by a guard that frames stdin exactly as core's decoder does (one streaming UTF-8 decoder, a BOM stripped only at stream start). A line that is not JSON, or longer than core's cap of 16 Mi UTF-16 code units, is answered with a JSON-RPC `-32700` parse error (`id: null`) and never reaches core's decoder. A line that is JSON but no JSON-RPC message core can handle is answered with `-32600` Invalid Request (`id: null`, code from `McpSchema.INVALID_REQUEST_ERROR_CODE`): a value that is neither an object nor an array, an object whose `method` is not a string and whose `id` is absent or `null`, and an object with neither `method` nor `id`. Arrays (core answers a batch `-32600` itself), responses (an `id`, no `method`) and requests with an `id` go to core. A line whose `method` starts with `@effect/rpc/` goes to core like any other: core serves MCP with its RPC control messages off, ignoring such a notification and answering such a request `-32601`. A line of JSON whitespace is ignored. Core itself skips every line the guard answers and keeps serving, but replies to none of them; the guard exists to send the replies JSON-RPC 2.0 requires. Guard replies are id-matched, not ordered: one can reach stdout before core's answer to an earlier line. The guard's state lives once per `Stdio`, so a partial line held across core's re-subscription to stdin survives, and the guard layer is minted per call, never shared through memoization. One server per layer memo map: core's `RpcServer.layerProtocolStdio` is a module constant, so two stdio servers whose builds share a memo map share one protocol and only the first reads stdin. Merging them into one graph shares the map, and so does building or providing the second under the first's `Effect.provide`, since nested `Layer.build` and `Effect.provide` fork the ambient memo map; the tool registry (core's `McpServer.layer`, also a module constant) is shared the same way. Isolate each by wrapping its whole bundle (its toolkit layers together with `McpStdio.layer`, plus its `Stdio` if per server) in `Layer.fresh`, or with its own `ManagedRuntime`, `Effect.provide(layer, { local: true })` or process. Never put the `Layer.fresh` boundary between a toolkit and `McpStdio.layer`: fresh around `McpStdio.layer` alone builds a second, empty registry and the server serves no tools. Code after a completed `Effect.provide` of a stdio server never runs: core's stdio protocol interrupts the fiber that built it when its stdin loop ends. |
| `McpStdio.launch` | `<ROut, E, R>(layer: Layer.Layer<ROut, E, R>) => Effect.Effect<never, Error, R>`. Catches every non-interrupt cause itself and logs it inside the `LogToStderr` scope, then re-fails with a private `LaunchFailed` sentinel carrying `Runtime.errorReported = false` (so `runMain` stays silent) and `Runtime.errorExitCode` copied from the original error (so the exit code survives) (A1). |
| `McpStdio.teardown` | `Runtime.Teardown`. A success or an interrupt-only exit maps to 0. Core already exits 0 at stdin EOF, which it annotates with `Runtime.InterruptExitCode`; the teardown is what maps SIGINT and SIGTERM, whose interrupt carries no annotation, to 0 instead of 130. Anything else goes to `Runtime.defaultTeardown`. |
| `ToolFailure` | `message(raw, remediation)` gives `"<raw> <hint>[ Try <suggestedTool>.]"`: each part trimmed, any empty part dropped so an empty hint never leaves a double space (A10), and every part followed by another ended as a sentence (#1456 item 6): one already ending in `.`, `!`, `?` or `…`, optionally inside closing quotes or brackets, is joined with one space; any other gets a `.`, a trailing `:`, `;` or `,` replaced by it, so `already written: a, b` no longer runs into `Fix the cause`. The last part is never punctuated. `ToolRefusal.refuse` builds its message with it, so every refusal gets the fix. `truncate(value, limit?)` echoes caller values safely, never splitting a UTF-16 surrogate pair (A10); `ECHO_LIMIT = 200`, `ENGINE_ECHO_LIMIT = 2000`. `line(value, limit = ECHO_LIMIT)` is `@effected/kit`'s `UntrustedText.line` with the kit's echo cap (#1566): text a third party wrote as one plain line, with invisible, bidi and TAG characters removed, the ellipsis counted in the limit. It is opt-in: `message`, `ToolRefusal.refuse` and a `ToolOutcome` field send what they are given, because a reason is author-built text that may hold line breaks of its own, the kit cannot tell its quoted part from the rest, and a path needs `UntrustedText.verbatim` (no collapsing) where prose needs `line`. `fields` is `{ message: Schema.String, remediation: Remediation }` to spread into a consumer's `Schema.TaggedError`. Folded into the message because core sends an `Error`-instance declared failure as `isError` with message text only (`McpServer.ts:1842-1845`). |
| `ToolInputSchema` | Pure walkers over a served JSON Schema. `unknownKeys(payload, schema)` returns every `UnknownKeysLevel` — `path`, `unknown`, `accepted`, and `acceptedPatterns` when the level also accepts keys through `patternProperties` — at every depth (`$ref`, `allOf`, discriminated `oneOf`/`anyOf`, `items`/`prefixItems`, `patternProperties`), stopping descent at depth 256 (A6). `formatUnknownKeys(levels, options: FormatUnknownKeysOptions)` renders `Unrecognized parameter(s): … Accepted params: …`, then `Accepted keys matching: …` for a level with patterns (a pattern-only level names its patterns alone, never `Accepted params: (none).`), echoing at most 20 keys and 20 patterns per level and at most 20 levels, each sentence ending with a period (A6). Its use is a `Tool.dynamic` tool's raw payload, which core never validates strictly; a `Tool.make` tool's strict decode already names every bad key and field. A pattern-keyed `Schema.Record` is served with `patternProperties` only when its key RegExp has the `u` flag; without it core serves the record open and the walk accepts every key. `objectRooted(schema)` rewrites a top-level discriminated union to an object root MCP requires. Only `additionalProperties: false` closes a node — a missing keyword means open, matching core's own emission (A6). |
| `ToolOutputSchema` | `objectRooted<S extends Schema.Top>(schema: S): S` adds `type: "object"` beside a union success schema's root `anyOf` through an always-passing filter, so core serves the `outputSchema` on every revision instead of dropping it (stateful) or serving a bare `anyOf` (stateless). Order-independent against `.annotate({ identifier })`: a check added after an identifier would start an unnamed node, so the identifier the schema resolves is re-annotated onto the new check. Idempotent via a marker annotation on the filter. Works on the Effect schema, unlike `ToolInputSchema.objectRooted`, which rewrites JSON Schema. |
| `ToolOutcome` | The `ok: false` structured-outcome envelope, for an **expected domain outcome** an agent branches on (an id that does not exist, a transition not allowed), returned on the success channel so it reaches the client as `structuredContent` with `isError: false`. `ToolRefusal` stays for a call that was itself wrong. Both carry `ToolFailure.fields`, so an error moves between channels without reshaping. `ok` is `{ ok: Schema.Literal(true) }` to spread into each success member; `error(tag, fields?)` is one envelope error's schema (`_tag`, `message`, `remediation`, `fields`; a field named `_tag`, `message` or `remediation` is a type error); `envelope(success, errors, { identifier?, description?, successWithoutOk? }?)` is `success \| { ok: false, error }`, object-rooted with `ToolOutputSchema.objectRooted`, its failure member, `ok` and `error` carrying default descriptions, `identifier` serving the member once under `$defs`. **`success` must carry `ok: true` on its encoded side or the call is a type error** (#1565): the parameter is `S & ToolOutcomeSuccessCheck<S, O>`, which resolves to a string literal holding the message when the member lacks it, since core's encoder drops a handler's undeclared `ok: true` and a client's `!result.ok` then reads every success as a failure. Every member of a union success must carry it; a schema widened to `Schema.Top` is rejected and one whose encoded type is `any` passes unseen. Nothing is injected: a served schema is never reshaped behind its author. `successWithoutOk: true` (a literal, in the call) lifts the check for a result whose shape is fixed elsewhere, such as a report a CLI also prints; `failure(tag, input)` is one value; `isFailure(value)` tests the discriminant `ok === false` only. |
| `ToolOutcome.catchAsEnvelope(cases)` | Turns each handled tagged error into its `ok: false` value; every other error stays in `E`. Built on core's `Effect.catchTags`, which re-raises an unhandled error with its original `Cause` and looks a case up only among `cases`' own keys (so `"toString"` never hits `Object.prototype`). **Write it inline in the effect's `pipe`**: bound to a `const` first, `E` infers as `unknown`, the unknown-tag check switches off, and a misspelled tag compiles and never matches. |
| `ToolOutcomeErrorInput`, `ToolOutcomeFailure`, `ToolOutcomeFailures`, `ToolOutcomeEnvelopeOptions` | The case-return, failure-value and option shapes. A case returns `{ message, remediation, ...fields }`; the hint stays in `remediation` as data, never folded into the message. |
| `ToolReplay.wrap(options)(handler)` | Idempotent replay for a write tool: a repeated call with the same key returns the first call's stored result marked `_idempotentReplay: true`, without running the mutation. `options` is `{ tool, success, key: (params) => Option<string>, store? }`. The store is core's `KeyValueStore` (`effect/persistence`) **in `R`**, unless `store` passes a `ToolReplayStore` (`get`, `set`), and then `KeyValueStore` leaves `R`; a `KeyValueStore` value satisfies that port as is. Inside a server, pass `store`: read `KeyValueStore` once when the handlers are built (the effect form of `Toolkit.toLayer`), since a service left in a handler's `R` must be declared in the tool's `dependencies` and becomes a request-level requirement only middleware can meet. `None` key: no read, no store. A hit that decodes through `success` replays. A miss runs and stores best-effort; a failing store, an undecodable row and a failed write are each a miss or a skipped write logged at debug (the cause in the log's cause slot, where an exporter's `TelemetryRedaction` reaches it, and the tool name as an annotation), never a tool error. A handler failure and an `ok: false` result are never stored. **Replay, not exactly-once**: two concurrent calls with one key both run. The key is the request's whole identity: a hit compares neither params nor schema version, and rows never expire, so fold a digest of any params that vary under one id into the key. `tool` containing `:` throws at wrap time. Wrap it *inside* `ToolOutcome.catchAsEnvelope`, so the envelope sees real errors and replay sees only real successes. |
| `ToolReplay.success(struct)`, `ToolReplay.marker`, `ToolReplay.storeKey` | `success` adds `marker` (`_idempotentReplay: optionalKey(Literal(true))`) to a struct, so core's encoder keeps it on a replayed reply. It is built on core's `Schema.fieldsAssign`, which drops the struct's own `.check(...)` refinements: apply checks to the result. `storeKey(tool, key)` is `<tool>:<key>`. |
| `ToolReplayOptions`, `ToolReplayStore` | The option and store-port shapes. |
| `ToolRefusal` | `Schema.TaggedError` `"ToolRefusal"` on `ToolFailure.fields`; `ToolRefusal.refuse(reason, remediation)` folds the remediation into `message` with `ToolFailure.message`. The constructor stays the plain field constructor, because a schema class decodes through it. Exists because core scrubs an undeclared failure or a defect to "Tool execution failed due to an internal server error.", so an agent-actionable refusal must be declared. It lives in its own module: `ToolFailure` importing it would be an import cycle. `refuse` deliberately takes no structured-data argument (okfit carrier-friction round 1, item 3): core's `registerToolkit` sets `structuredContent: undefined` on every failed result and never sets `_meta`, so under `failureMode: "error"` only `message` reaches the client and under `"return"` the whole encoded failure is JSON-stringified into the text; a probe through `McpHarness` on `2025-06-18`, `2025-11-25` and `2026-07-28` confirmed both, against a success control that does carry `structuredContent`. `ToolRefusal.test.ts` pins it, so a core change that starts delivering it fails there. Data an agent must branch on goes in an `ok: false` success envelope. |
| `McpToolkit.unionTool` / `unionHandler` | `unionTool(name, { description?, parameters, success?, failure?, dependencies? })` returns a `UnionTool`: a `Tool.dynamic` served with `Schema.toJsonSchemaDocument(parameters, { onExcessProperty: "error" })`, definitions as `$defs`, through `ToolInputSchema.objectRooted` (byte-identical to vitest-agent's hand-rolled pipeline, pinned by a test), with `failure` unioned with `McpSchema.InvalidParams` and the union kept in a private `UnionParameters` annotation plus a `unionParameters` property. `UnionTool` redeclares `annotate`/`addDependency` to return `UnionTool`, so chaining keeps the union (core's `clone` copies own properties). `unionHandler(tool, handler, options?)` and `McpToolkit.layer`'s `addTool` decorator share one private `decodeUnionPayload`: the union's decode with the options core gives a strict `Tool.make` tool (`onExcessProperty: "error"`, `errors: "all"`), so the discriminant picks the member and one `InvalidParams`, in core's `ToolParameterValidationError` wording, names every excess, missing and invalid field of it, followed by one `Accepted params at <path>: …` line per payload level carrying an unknown key (the same lines `McpToolkit.layer` appends to core's report). `UnionHandlerOptions.unknownKeyMessage` is deprecated and ignored. A test pins a direct call, `McpServer.toolkit` and `McpToolkit.layer` to byte-identical text. The decorator recognises the annotation and runs that check in front of `registration.handle`, outside core's handler, so a rejection lands where a `Tool.make` decode failure does: `-32602` on `2025-06-18`, `isError` later. Under plain `McpServer.toolkit` core answers the handler's `InvalidParams` as invalid input too: `-32602` on `2025-06-18`, `isError` later. The general handler-raised `InvalidParams` side channel is deferred. |
| `McpStdio.launch` `onReady` | `launch(layer, { onReady? })`: `Effect.scoped(Layer.build(layer) → onReady → Effect.never)`, `Layer.launch`'s own shape with the ready signal between build and wait. "Ready" means the whole graph has built, so the stdin loop is forked (serving), before any `initialize`. |
| `McpGuard.parseInjectCrash` (`./guard`) | `ProcessGuard.parseInjectCrash` itself, typed `(value: string \| undefined) => InjectCrash \| undefined` so the declarations name no engine type: the shared `<at>:<kind>` grammar, so an MCP launcher need not import the engine guard. |
| `InjectCrash` (`./guard`) | `{ at: "load" \| "connected"; kind: "uncaughtException" \| "unhandledRejection" }`, the type `parseInjectCrash` returns and `McpGuardRunOptions.injectCrash` takes: the same shape as engine's `ProcessGuardInjection`. |
| `McpTelemetry.make({ layer, flush })` | Delegates to `@effected/kit`'s carrier-neutral `ProcessTelemetry.make`, so its stderr reports read `ProcessTelemetry:` and its second-build defect names both helpers. Returns `{ layer, beforeExit }` over **one** build of the application's telemetry layer: `layer` goes beneath `McpStdio.layer` (released, and so drained, when the server's scope closes); `beforeExit` goes to `McpGuardedServer.beforeExit` and runs `flush` on that same build, never rejecting, doing nothing before the build starts or after its release, waiting for a build in progress. The build runs in a `ManagedRuntime` outside the server's launch with `References.LogToStderr` provided to it, to `flush` and to the helper's own reports, so no exporter log reaches the JSON-RPC wire ([why](../gotchas/mcp-telemetry-stdout.md)). One helper serves one server: a second build of its `layer` (a second memo map, `Layer.fresh`, or after release) dies with a defect naming `McpTelemetry.make`. A logger the telemetry layer installs must write to stderr itself. `loggers` passes through to `ProcessTelemetry`'s, which installs the server's own loggers beneath the layer while it builds, so a merging OTLP logger does not replace the server's stderr logger (#1614). |
| `McpResourceSet.make<R>()` | `Effect<McpResourceSet<R>, never, McpServer \| McpRequest.From<"Requires", Exclude<R, McpRequestContext>>>`: the bookkeeping for a resource set that changes while the server runs (#1584). A handle, not a service: a server may hold several sets, so the application wraps one in its own `Context.Service` and builds it once. `reconcile(desired: Iterable<McpResourceEntry<R>>)` returns `Effect<McpResourceSetChange>` (`added`, `changed`, `removed`, `unchanged`, each a list of URIs) and never fails. By URI: a new entry is registered with `McpServer.registerResource`; one whose `name`, `description`, `mimeType`, `audience` or `priority` differs is registered again, which replaces the listed entry (core's `addResource` and its internal registry both replace by URI; pinned by a test); an unchanged one is left alone, with no registration and no announcement, though its `content` effect replaces the held one (the registered content looks the entry up per read); `content` is never compared. **Removal is a visibility gate, not a "gone" body.** Core cannot unregister, but `McpServer.visibility` hides a registration per request: every resource of the set is registered behind one gate that asks whether the URI is still listed, so a removed resource is left out of `resources/list` and a read gets core's own unknown-resource answer (`-32002` `Resource '<uri>' not found` on the stateful revisions, `-32602` with `data.uri` on `2026-07-28`; the test compares it with a never-registered URI on all three). A resource that comes back is listed again, registered again only when its listing differs. Core's `McpServer.resources` still holds a hidden registration. Reconciles run one at a time under a one-permit semaphore, and the comparison is suspended until the permit is held. **`list_changed`:** core announces once per `addResource` and merges announcements made in one scheduler turn (`pendingListChanges`, keyed by method). Probed: sequential registrations inside a request send one notification each (the first waits for delivery), concurrent ones send one. So the set runs a reconcile's registrations, and its own `server.notifications["notifications/resources/list_changed"]` call for a removal or a return that registers nothing, concurrently: one notification per reconcile observed up to 20,000 entries, none for an unchanged set, none at all on the stateless revision over stdio. The merge is core's; the contract is at least one when the list changed. `make` captures its context: services a `content` reads are request-level markers on `make`, met by middleware or `McpToolkit.provideLifetime` provided to the layer calling it. Names and descriptions are listed as given: the caller neutralises text from another party's files (`ToolFailure.line`, `UntrustedText.verbatim`), as everywhere in this package. No span: `reconcile` is infallible and does no IO of its own. |
| `McpResourceEntry<R>`, `McpResourceSetChange` | One desired resource (`uri`, `name`, `description?`, `mimeType?`, `audience?`, `priority?`, `content`), and what a reconcile did. No `title`: core's `registerResource` takes none. |
| `McpGuard.run` (`./guard`) | **A thin MCP launcher over `ProcessGuard.run` from `@effected/kit/guard`** (see [`kit.md`](kit.md)): the guard half below lives in the engine, transport-neutral, so an LSP front end uses it directly; `McpGuard.run`'s `load` awaits the caller's `load()`, hands `format` to `guard.useFormat`, hands the loaded `McpGuardedServer.beforeExit` to `guard.useBeforeExit` (so it is registered only once `load()` has resolved: a `load()` that rejects runs no flush), and passes `guard.markConnected` to `McpStdio.launch`'s `onReady`. Public API and report wording are unchanged. Its only static runtime import is `@effected/kit/guard`, which imports nothing (pinned by a reachability test over the source graph and over the installed engine copy; `internal/guardLaunch.js` stays a separate, dynamically imported module). The `"connected"` injected report is asynchronous — a tick after serving starts, possibly after the first responses — so tests wait with `McpProcess.stderrUntil`. Registers `uncaughtException`/`unhandledRejection` on a structural `McpGuardHost` (`on`, `emit`, `stderr`, `exit`; Node's `process` satisfies it, pinned by a compile-time test with a control), awaits `load()`, then dynamically imports `internal/guardLaunch.ts`, which runs `runMain(McpStdio.launch(layer, { onReady }), { teardown: McpStdio.teardown })`. Policy `onUncaught: "exit" \| "exitBeforeConnect"`, `onRejection: "exit" \| "exitBeforeConnect" \| "log"`, both defaulting to `"exit"`. A `load()` rejection is `startup failed` plus exit 1 under every policy. `format` from `load()` upgrades the dependency-free fallback formatter, which is itself the fallback if `format` throws. `injectCrash: { at: "load" \| "connected", kind: "uncaughtException" \| "unhandledRejection" }` drives either half of the policy end to end. It is raised through `McpGuardHost.emit` (typed to what Node's `process.emit` satisfies; a rejection carries an already-handled rejected promise) on a `setTimeout(0)` tick, never as a real throw or unhandled promise, so a host double exercises the same listener logic as `process` (under `process`, every listener registered for the event sees it, not only the guard's). Genuine post-connect crashes are pinned separately: `guard-main.ts --genuine-crash=<kind>` wraps `process` so the connected-point `emit` becomes a real deferred throw or an uncaught `Promise.reject`, routed by Node itself. `"load"` raises it after both listeners are installed and awaits the emit before calling `load()`, so the pre-connect policy applies deterministically and the fallback formatter reports it; the wait settles either way, rejecting `run` with whatever a double's throwing `exit` threw, so it never hangs. `"connected"` raises it after `onReady`, dropping a double's `exit` throw. Unset, or any other `at`/`kind`, it is inert. It replaced the unreleased `injectCrashAfterConnect?: string`. |
| `McpToolkit.layer` | **Ships (Branch A — probe P1 passed).** `<Tools>(toolkit, options: McpToolkitOptions) => Layer<never, never, Exclude<McpServer.ToolkitRequirements<Tools>, McpServer>>`: the handlers, any service a schema needs, and an `McpRequest<"Requires", S>` marker for each service a tool declares in `dependencies` or `addDependency`. A marker is met per request by `McpServer.middleware` (its `layer` provided to this one), never by `Layer.provide(Layer.succeed(S, …))`; a value fixed at build is captured with the effect form of `Toolkit.toLayer` and declared nowhere. `options.strict` is `"all"` \| `"annotated"`, defaulted by P2 (A7); `options.unknownKeyMessage` is deprecated and ignored. See the dedicated section below. |
| `McpToolkit.provideLifetime` | `<S, E, R>(layer: Layer<S, E, R>) => Layer<McpServer.McpRequest.From<"Requires", S>, E, R>`, provided to `McpToolkit.layer`: meets request-level `dependencies` from a layer built once with the server's graph. A `Layer.fromBuild` runs `Layer.buildWithMemoMap` on the graph's own map and omits `Layer.CurrentMemoMap` from the result, then an `McpServer.middleware` provides that context per request. Why not the fiber's `CurrentMemoMap`: under `Layer.fresh` it is the outer map, so servers `Layer.fresh` isolates would share the layer (probed 1 build, 2 for the plain layer). Why that one key: it is the only one `buildWithMemoMap` adds (probed across eight layer forms, built in a span under an ambient service); a new key in core's built context would need adding. It takes the layer's outputs as given rather than copying core's private `omitRequestServices` list, so a layer outputting `Effect.context()` wholesale still leaks. |

`Remediation` and `CurrentDistribution` are [`@effected/kit`](kit.md)
exports this package consumes, not exports of its own. `ToolFailure.fields`
now annotates `message` and `remediation` with default descriptions, so a
served `outputSchema` built from them, and every envelope above, describes
its fields to the agent; that is an additive change to the served JSON
Schema of every tool using them.

## `@effected/mcp-kit/node`

Node-only, so it is its own subpath: `StdioCapture.ts` imports
`node:async_hooks` and `node:stream`, the whole of the boundary licence,
and nothing reachable from `.` or `./testing` reaches it (pinned by
`entrypoints.test.ts`, with a positive control). Why, and the rejected
alternatives: [the `./node` decision](../decisions/mcp-node-subpath.md).

| Export | Contract |
| --- | --- |
| `StdioCapture.install(host)` | Patches `host.stdout` and `host.stderr` (`StdioCaptureHost`, which Node's `process` satisfies) once and returns a `StdioCapture`. Idempotent per stream across every installed copy: the registry (one `AsyncLocalStorage`, each stream's original `write` in a `WeakMap` keyed by the stream) lives on `globalThis` under `Symbol.for("@effected/mcp-kit/StdioCapture")`. A write outside every capture forwards its own `arguments` to the original, allocation-free. |
| `capture.capture(options)(self)` | Runs an effect with its writes routed to `options.stdout` (and `options.stderr`, else the real stderr): on its own fiber, forked inside the capture context, so the context survives every suspension. Fork and finalizer install run under `uninterruptibleMask`, so an interrupt between them cannot orphan the fiber; only the join is interruptible, and interrupting it interrupts and awaits the inner fiber. |
| `capture.run(options, evaluate)` | The same for non-Effect code: `Promise<A>`; a synchronous throw rejects. |
| `capture.toStderr` | A sink writing through the host's original, unpatched stderr: captured output stays visible, off the wire. |
| `StdioCapture.discard` | A write-only `StdioSink` that drops writes and calls the write's callback. Not a stream: it cannot be a `pipe` target or take `setMaxListeners`. |
| `StdioCapture.nullWritable()` | A new real Node `Writable` that drops everything: a `pipe` target, `setMaxListeners`, `drain` and `finish`, and a `StdioSink` too. A factory, because a source piped with `{ end: true }` ends its destination. |
| `StdioSink`, `StdioCaptureHost`, `StdioCaptureOptions` | `StdioSink` is anything with `write(chunk, ...rest): boolean`; a sink receives exactly the patched call's arguments, trailing callback included, and must call it. |

Two kinds of write escape a capture, by design: a callback registered
outside it (a native addon, worker output relayed by the main thread, a pipe
listener attached earlier) writes to the real stream, which on stdout is the
wire; and a fiber forked inside it (`Effect.forkDetach`, a memoized layer
first built there) keeps writing to the sink after the capture ends. A core
fiber resumes in the async context it suspended in, so a server fiber woken
by captured code still writes to the wire.

`LogToStderr`, which `McpStdio.layer` merges into its output, reaches only
a logger that reads it: Effect's default logger and `Logger.consolePretty`
(vendored `packages/effect/src/internal/effect.ts:6944` and `:6800`).
`Logger.consoleJson`, `Logger.consoleLogFmt` and `Logger.consoleStructured`
are `Logger.withConsoleLog(format)` (`Logger.ts:992`, `:942`, `:968`),
which calls `console.log` unconditionally (`Logger.ts:273-279`). A server
that installs one under `McpStdio` writes every log line onto the wire, so
it must not; `Logger.withConsoleError(Logger.formatJson)` gives the same
format on stderr. `McpHarness.test.ts` pins both sides through
`consoleLogSoFar`.

## `@effected/mcp-kit/testing`

| Export | Contract |
| --- | --- |
| `McpHarness.make` | `<ROut, E, R, S = never>(server: Layer.Layer<ROut, E, R>, options?) => Effect.Effect<McpHarness, E, Scope \| Exclude<R, Stdio \| S>>` — generic over the server's own output, so it accepts `McpStdio.layer` directly (whose output is `McpServer \| McpRequest<"Requires", Scope>`, not `never`) (A3). Runs in-process over `Stdio.layerTest` with queues, the queue-backed `Stdio` provided innermost, matching responses by id. `options.services` is a pre-built `Context<S>` provided to the server as built, so a test seeds a service once and the tools read that instance (providing the service's layer instead would build a second one); it is provided outside the harness's `Stdio`, so a `Stdio` among the services never reaches the server. `harness.close` lets the server answer what is in flight and then stops it, and `harness.stop` interrupts it at once, for a request that may never complete. A caller-supplied `_meta` wins over the fields the harness injects when building a stateless frame. In stateless mode it injects `_meta` and uses `server/discover` in place of `initialize`. With `strictStdout` (default `true`), any stdout line that isn't JSON-RPC dies the wait, and so does a line past core's stdio frame cap (read through the same bounded splitter as `McpProcess`, so it is reported once and never held whole; dropped when `strictStdout` is off); every wait races a stop signal and a corruption signal, so none can outlive the server. On a stateful revision, a request other than `initialize` or `ping` sent before `initialize` fails fast with `NotInitialized` rather than reaching the server's opaque refusal: `-32602 Invalid request metadata` when a stateless adapter is listed first, as in `McpStdio.protocols`, or `-32603 Internal error` when only stateful revisions are served. `ping` passes, because the server answers it `{}` before `initialize`; `sendRaw` is never gated. Passing the server layer composed with a bundled platform layer such as `NodeServices.layer` (`@effect/platform-node`) loses the harness's `Stdio` the same way a directly-provided one does — the bundle's own `Stdio` wins and every wait hangs to timeout; compose the individual platform layers the server needs (`FileSystem`, `Path`, `ChildProcessSpawner`, `Crypto`, `Terminal`) and leave `Stdio` out. Operations, including `request`/`startRequest`/`notify` beyond the original spec table (A3): `initialize`/`discover`, `initializeWith(protocolVersion)` (an `initialize` asking for another stateful revision than the harness speaks, then `notifications/initialized` only when the response carries no error; the response is returned whole. A stateful server counter-offers `2025-11-25` for an unknown version or the stateless `2026-07-28`, never refusing; a stateless harness gets `-32601` Method not found, with no notification sent), `sentSoFar` (every frame written to stdin, in order), `callTool`, `listTools`, `listResources`, `readResource`, `sendRaw`, `awaitOutboundMethod`, `stderrSoFar`, `consoleLogSoFar` (each captured console call's arguments joined with a space, each rendered close to what the console shows: a value's own string form when it has one and it does not throw, so an `Error` reads `Error: boom`; JSON for an array or a plain object, so an object carrying a `message` is kept whole; `@effected/kit`'s `ErrorText.describe` only as the last resort, for a value whose `String()` throws and which has no JSON. A bare `String(arg)` threw inside the server's own console call on a prototype-less argument (#1141); a bare `ErrorText.describe` recorded only an error's message), `close` (`Queue.end`, never `shutdown`: stdin EOF, after which core's stdio server answers what is in flight and then stops), `stop` (interrupts the server fiber, failing every wait with `ServerStopped`; the only way to release a wait on a request that never completes). The stop signal fires only after every line the server wrote has been routed, so a draining server's last responses reach their waits. `listResources` mirrors `listTools`: `resources/list`'s resources, a JSON-RPC error failing typed with `ErrorResponse`; `readResource(uri)` mirrors `callTool`, returning the whole `resources/read` response so a caller inspects a `McpSchema.InvalidParams`-shaped error itself. The server is built with a fresh layer memo map (`Layer.buildWithMemoMap` over `Layer.makeMemoMapUnsafe()`), never the ambient one, so a harness made under another stdio server's `Effect.provide` still serves its own. Never pass a server layer that provides a layer the test also provides and then reads — the layer is built twice, so tools write to one instance and the test reads the other; leave the service in the server layer's requirements and provide it once from the test, or build it once and pass `Layer.succeed(Tag, value)`. Operation errors are typed `McpTestFailure`, a new `./testing` export (A3). Both `captureLogs` and `strictStdout` default to `true` (A3). |
| `McpHarness` `receivedSoFar` / `settle` / `receivedCount` | The non-consuming reader of server-initiated frames. `route` records every routed frame that carries a `method` (notifications and server-to-client requests, never a response) in an array beside the `inbound` queue that `awaitOutboundMethod` consumes, so the two never interfere. `receivedSoFar: Effect<ReadonlyArray<JsonRpcMessage>>` is a snapshot. `settle: Effect<void, McpTestFailure>` is how a caller knows the server has written what it had started to send, with no clock: it sends `ping` (answered before `initialize`, and an error response on a revision without it still counts) one at a time until two in a row return with no new recorded frame. A response is routed after every line written before it, so each ping is a barrier; the mutation that makes `settle` a no-op turns the outside-a-request `McpResourceSet` count red. It cannot see work the server starts later by itself. `receivedCount(method): Effect<number, McpTestFailure>` is `settle` then the cumulative count. `McpResourceSet.test.ts` counts `list_changed` through it, with a control (three sequential core registrations inside a request send three) proving the count can exceed one. |
| `McpProcess.spawn` | `(command: ChildProcess.Command) => Effect<McpProcess, PlatformError, ChildProcessSpawner \| Scope>`, returning an `McpProcess` instance (A4). The test file builds the command with `execPath` and `env`. Reads stdout with `Stream.decodeText` and the internal bounded splitter, `internal/boundedLines.ts`, in place of core's `Stream.splitLines`, which holds a line until its break arrives however long it grows. The cap is core's stdio frame limit (`MAX_FRAME_LENGTH`, 16 Mi UTF-16 code units): a line that passes it is reported once, as soon as it passes (a child writing one endless line is reported without waiting for its break), the rest of that line up to its break is dropped, and reading resumes at the next line. No MCP peer reads such a line as a frame, so it is a broken wire rather than text to cut: the read that reaches it fails `NotJsonRpc`, with the line's first 200 code units in the message. The splitter breaks at LF, CRLF and a lone CR as core's does, a CRLF split across chunks being one break. It is a deliberate copy of the idea in `@effected/github-actions`' `internal/cappedLines.ts`, with a different over-cap policy (that one cuts a long log line into marked pieces, because a log line is shown); no package both depend on could hold it, since this one depends on `effect` and `@effected/kit` alone, so the break rules live twice and are kept in step with core's. `nextLine` and `readUntilResponse` fail with `McpTestFailure` (`StreamEnded` or `NotJsonRpc`) rather than hanging (A4); `readUntilResponse(id)` returns `{ response, seen }`, because `list_changed` notifications interleave. `handshake(protocol?)` always uses id 1 (A4). `closeStdin` is `Queue.end`, never `shutdown`. `stderrSoFar` is added beside `stderrFinal` (A4). `stderrUntil(predicate, { timeout })` waits until the stderr so far satisfies `predicate` and returns it: stderr lives in a `SubscriptionRef<{ text, done }>`, so the predicate is re-checked on every chunk (no polling timer); it fails `StreamEnded` the moment stderr ends unmatched and `TimedOut` at the real-time `timeout` (inert under `TestClock`, so `it.live`). It exists because `McpGuard`'s `injectCrash: { at: "connected" }` report lands a tick after serving starts, and consumers hand-rolled a `stderrSoFar` poll. `sendRaw(text: string \| Uint8Array)` writes a string (as UTF-8) or bytes to stdin exactly as given, with no JSON encoding and no newline, for frames `send` cannot make: a non-JSON line, a blank line, one frame split across writes, even mid-character. |
| `McpProbe.initialize` | `(command, options: McpProbeOptions) => Effect.Effect<McpProbeResult, McpTestFailure \| PlatformError, ChildProcessSpawner>`, with `stdout` holding the raw lines (A5). Keeps stdin open until the id-1 response arrives, then closes. On a `StreamEnded` failure the exit code and stderr are folded into the failure itself, because the caller holds no handle to read them separately. The caller asserts `response.error === undefined`, empty stderr and exit 0 — the MCP half of the packed-install proof. |
| `McpTestFailure` | `Schema.TaggedError` shared by every test client, introduced as part of A3: `reason: "StreamEnded" \| "ServerStopped" \| "NotJsonRpc" \| "NotInitialized" \| "ErrorResponse" \| "TimedOut"`, `message: string`. `StreamEnded`/`NotJsonRpc` come from the spawned clients (`NotJsonRpc` is also an over-long line); `TimedOut` only from `McpProcess.stderrUntil`; `ServerStopped`/`NotInitialized` (any request but `ping` before `initialize`, stateful revisions only)/`ErrorResponse` from `McpHarness`, which dies (never raises `NotJsonRpc`) on a non-JSON-RPC line. |
| `McpToolAudit.check` | `(tools: ReadonlyArray<ServedTool>, policy: McpToolAuditPolicy) => ReadonlyArray<string>`. A pure sweep over `tools/list` that returns violations, `"<tool>: <what>"` per line. `input: "open" \| "closed" \| "any"`; `requireTitle?`; `requireOutputSchema?`; `objectRootedOutput?` defaults to `true` ([D10](../decisions/mcp-tool-audit-object-rooted-outputs.md)); `maxDescription?`; `requireHints?`; `successWithoutOk?` (tool names, or `"any"`). **The envelope check runs by default under every policy** (#1565): when a member of the output's root union is `{ ok: false, error }`, every other member must declare a required `ok` that is exactly `true` (`const` or a one-value `enum`; nested unions flattened, `#/$defs/` references followed once), and one that does not is reported with its path. It is the net under `ToolOutcome.envelope`'s type error, for an `any`-typed or cast schema and a hand-built union. A tool built with `successWithoutOk: true` is named in the policy's `successWithoutOk`; `"any"` switches the check off. A missing `outputSchema` (under `requireOutputSchema`) and a non-object root whose schema is a union (`anyOf`/`oneOf`) both name `ToolOutputSchema.objectRooted` as the fix: a union success schema is dropped on stateful revisions and served bare on the stateless one. **Reports a duplicate tool name under every policy**, independent of `input`/`requireTitle`/etc. (A8). Under `input: "closed"`, an open node that is a pattern-keyed `Schema.Record` served without its key check (a schema-valued `additionalProperties` beside a `propertyNames`) gets a hint naming the RegExp `u` flag as the fix. |
| `JsonRpcMessage`, `ServedTool`, `ServedResource` | The wire-frame, served-tool-listing-entry and served-resource-listing-entry shapes shared across the testing surface. |

## `McpToolkit` — Branch A ships

Probe P1 (`p1-findings.md`, scratchpad, not a bundle link — the
scratchpad is gitignored and the evidence is summarized here) ran core's
`registerToolkit` under a registration-scoped decorated `McpServer` and
found every criterion green: every tool is listed with re-annotation
closing nested objects, a re-annotated handler still resolves by
`tool.id`, the decorator's pre-check runs before core's own decode and
names every unknown key at every depth in one `McpSchema.InvalidParams`,
handler dependencies still resolve, a declared failure still passes
through, and an explicit `Tool.Strict` false stays open. Seven mutation
checks (dropping the decoration, disabling the pre-check, skipping or
over-applying re-annotation, changing the re-annotated clone's `id`,
breaking a handler dependency, and flipping a handler's success/failure)
each drove the matching criterion red and were reverted. This selects
**Branch A**: `@effected/mcp-kit` ships `McpToolkit`, not a recipe. The
pre-check P1 proved has since been retired
([successor decision](../decisions/mcp-strict-input-reported-by-core.md)):
core's own strict decode now reports everything it reported, and more.

`McpToolkit.layer(toolkit, options?)` is policy over core's registration,
not a second rejecter. Rejection and its report are core's: a strict tool
is decoded with `onExcessProperty: "error"` and `errors: "all"`
(`ai/McpServer.ts:1844-1847`), so one `McpSchema.InvalidParams` names every
excess key at every depth together with every missing or invalid field
(`Invalid parameters for tool 'x': Expected no excess property` /
`at ["extra"]`, `Missing key` / `at ["name"]`, …). The layer runs core's
`registerToolkit` unchanged under a registration-scoped `McpServer` whose
`addTool` puts the union decode in front of a `McpToolkit.unionTool`'s
handler and wraps every other registration's `handle` so that core's
`InvalidParams`, the failure it raises only for bad parameters, leaves with
lines appended after core's report, never in place of it: one
`Accepted params at <path>: …` per payload level that carries a key the
served input schema does not accept (`Accepted params at the root: query, filter.`,
`Accepted params at ["filter"]: kind, tag.`), the path written as core
writes it, with `keys matching <pattern>` from `UnknownKeysLevel.acceptedPatterns`,
and `This tool accepts no params.` for a zero-parameter tool. A failure
with no unknown key passes through unchanged. The list is a consumer
contract: vitest-agent documents it as what lets an agent fix a call
without re-reading the tool description
([successor decision](../decisions/mcp-strict-input-reported-by-core.md)).
`McpToolkitOptions.strict` is `"all"` (default) or `"annotated"`: `"all"`
re-annotates every tool without its own `Tool.Strict` annotation to strict;
`"annotated"` leaves annotation alone. In both modes an explicit
annotation always wins, and a `Tool.dynamic` tool is never re-annotated —
core dies at registration on a strict dynamic tool, because it cannot
strictly validate a raw JSON Schema (A7). `McpToolkitOptions.unknownKeyMessage`
is deprecated and ignored: the appended lines are fixed text.

`DEFAULT_STRICT = "all"` — see
[the new Decision](../decisions/mcp-strict-default-for-claude-code.md)
(A7): probe P2 found Claude Code 2.1.281 never places its own protocol
extras inside a tool call's `arguments`, only under the sibling
`params._meta`, so serving every unannotated tool strict by default
rejects nothing a real client sends.

## Spec amendments

Made while building phase 2, each correcting the phase's original design
against core's source. These are the binding A1–A10, each with its citation
in the table; the prose below also carries the
implementation-driven refinements the later tasks made on top of them.

| # | Amendment | Citation |
| --- | --- | --- |
| A1 | `McpStdio.launch` signature and mechanism. The spec's `Layer.launch` plus `Effect.provideService(References.LogToStderr, true)` on the launched effect cannot fix `runMain`: `makeRunMain` wraps the program in `Effect.tapCause(effect, ... Effect.logError(cause))` **outside** the program, and `provideService` restores the previous context when its own effect exits, so the outer `logError` sees `LogToStderr = false` and the default logger writes through `console.log`. The fix: `launch` catches every non-interrupt cause itself and logs it inside the `LogToStderr` scope, then re-fails with a private `LaunchFailed` sentinel carrying `Runtime.errorReported = false` (so `runMain` stays silent) and `Runtime.errorExitCode` copied from the original error (so the exit code survives). Signature: `<ROut, E, R>(layer: Layer.Layer<ROut, E, R>) => Effect.Effect<never, Error, R>`. | `Runtime.ts:207-214`, `internal/effect.ts:2205-2213`, `:2348-2352`, `:6829-6833`, `Runtime.ts:399-407`, `Runtime.ts:311-319` |
| A2 | `McpStdio.layer` uses `Layer.provideMerge` for `LogToStderr`, so the reference is also an *output* — it reaches layers composed with `McpStdio.layer`, not only `layerStdio` itself. | `packages/mcp-kit/src/McpStdio.ts:94` |
| A3 | `McpHarness.make` is generic over the server's output: `<ROut, E, R>(server: Layer.Layer<ROut, E, R>, options?) => Effect.Effect<McpHarness, E, Scope \| Exclude<R, Stdio>>` — the spec's `Layer<never, …>` rejects `McpStdio.layer`, whose output is `McpServer \| McpRequest<"Requires", Scope>`. `McpHarness` is the class; `make` returns an instance. Added operations: `request`, `startRequest`, `notify`. Operation errors are typed `McpTestFailure`, a new `./testing` export. Both `captureLogs` and `strictStdout` default to `true`. Implementation refinement: a caller-supplied `_meta` wins over the fields the harness injects, and every wait races a stop signal and a corruption signal so none can outlive the server. | `packages/mcp-kit/src/McpHarness.ts` |
| A4 | `McpProcess`: `spawn` returns an `McpProcess` instance. `nextLine` and `readUntilResponse` fail with `McpTestFailure` (`StreamEnded` or `NotJsonRpc`). `handshake` always uses id 1. `stderrSoFar` is added beside `stderrFinal`. | `packages/mcp-kit/src/McpProcess.ts` |
| A5 | `McpProbe.initialize` is typed `Effect.Effect<McpProbeResult, McpTestFailure \| PlatformError, ChildProcessSpawner>`, and its `stdout` field holds the raw lines. | `packages/mcp-kit/src/McpProbe.ts` |
| A6 | `ToolInputSchema`: only `additionalProperties: false` closes a node — that is JSON Schema's own rule, and it matches what core emits (a missing keyword means open; vitest-agent's own walker had treated a missing keyword as closed). `patternProperties` is honoured. The payload walk stops descending at depth 256. `formatUnknownKeys` echoes at most 20 keys per level and at most 20 levels, and ends each sentence with a period. | `internal/schema/toJsonSchemaDocument.ts:501-518`, `packages/mcp-kit/src/ToolInputSchema.ts` |
| A7 | `McpToolkit.layer` (Branch A) gains `strict?: "all" \| "annotated"`, with the default set by P2 (O1 → `"all"`). An explicit `Tool.Strict` annotation, true or false, always wins. A dynamic tool is never re-annotated, because a strict dynamic tool dies at registration. Implementation refinement: the pre-check is gated on the same predicate core uses to choose strict decoding (`Tool.getStrictMode(tool) === true`), so only a tool that ends up strict got the pre-check. The pre-check is since retired; core's `errors: "all"` strict decode reports every issue ([successor decision](../decisions/mcp-strict-input-reported-by-core.md)). | `McpServer.ts:1837-1839`, [D: strict default for Claude Code](../decisions/mcp-strict-default-for-claude-code.md) |
| A8 | `McpToolAudit.check` reports a duplicate tool name under **every** policy, independent of `input`/`requireTitle`/etc. | `packages/mcp-kit/src/McpToolAudit.ts:107` |
| A9 | Spec §12 citation fix. The strict decode options are built at `McpServer.ts:1844`; line `:1840` is the dynamic-tool die. The excess-key loop is `SchemaAST.ts:2939-2958`: it stops at the first unexpected key unless `errors: "all"` is set, which core's strict decode now sets. | `.repos/effect/packages/effect/src/ai/McpServer.ts:1844`, `SchemaAST.ts:2939-2958` |
| A10 | `ToolFailure.message` trims and drops any empty part, so an empty hint produces no double space, and ends every non-final part as a sentence (#1456). `truncate` never splits a UTF-16 surrogate pair. | `packages/mcp-kit/src/ToolFailure.ts` |

## Upstream gaps and their kit workarounds

Each gap below was filed on Effect-TS/effect; its status is as read against
the vendored `.repos/effect` and probed against a live stdio server.

- **A strict tool's rejection named only the first unknown key**
  (issue 8495). **Closed upstream** (PR 8508): core decodes every tool's
  parameters with `errors: "all"`, and one `InvalidParams` names every
  excess key at every depth together with every missing or invalid field.
  The kit's unknown-key pre-check, which had answered before core decoded,
  is removed: it hid the missing and invalid fields core now reports
  ([successor decision](../decisions/mcp-strict-input-reported-by-core.md)).
- **A tool whose parameters are a top-level union dies at registration**
  (issue 8496). **Closed as intended** (PR 8507 only makes the error name
  the tool and the object-root requirement, and point at
  `Tool.EmptyParams`). The workaround stays: `McpToolkit.unionTool` /
  `unionHandler`, served through `ToolInputSchema.objectRooted` and decoded
  with `errors: "all"`.
- **A stdin line that is not JSON stopped a stdio server reading**
  (issue 8497), and **a JSON value that is no JSON-RPC message either threw,
  dropping the frames after it in its chunk, or got no reply** (issue 8498).
  **Closed upstream** (PR 8541): core's NDJSON decoder now skips a line
  that does not parse, and its JSON-RPC decoder skips a non-object value and
  no longer throws on a non-string `method`. An over-cap line is dropped
  after core logs `MaxBufferSizeExceeded` on stderr, and the server keeps
  serving. Core now answers a line that does not parse with a `-32700`
  (PR 10579), and from Effect 4.2 answers a non-object value or an object
  that is no JSON-RPC message with a `-32600` and skips a blank line
  (probed 2026-12-02 against a hand-wired `McpServer.layerStdio`). An
  over-cap line got a malformed reply until Effect 4.2.1: a defect response
  with `id` `-32603` and no JSON-RPC error object. From 4.2.1 (PR 11543) it
  gets a well-formed `-32603` Internal error with `id: null` (probed
  2026-12-06 on both versions), where JSON-RPC 2.0 asks for a `-32700`. The
  stdin guard stays for that reply, not to prevent a wedge,
  and it answers every malformed line itself, so none reaches core and none
  is answered twice.
- **An MCP client could reach core's `@effect/rpc/*` control methods**
  (issue 8499). **Closed upstream** (PR 8509): core serves MCP with its RPC
  control messages off, so `{"jsonrpc":"2.0","method":"@effect/rpc/Eof"}`
  is a plain notification it ignores, and such a request is answered
  `-32601`. Probed against an unguarded server, which kept serving after an
  Eof notification. The guard's branch for these frames is gone; they reach
  core like any other line.
- **Two stdio servers in one layer graph share one stdio protocol and one
  tool registry** (issue 8501). **Half fixed upstream** (PR 8506):
  `McpServer.layerStdio` builds a fresh protocol per call, so each server
  reads its own `Stdio`, but the tool registry, `McpServer.layer`, is still a
  module constant shared through the memo map. The maintainers recommend
  `Layer.fresh` around each whole bundle; the kit documents that recipe on
  `McpStdio.layer` and mints its guard layer per call.
- **A `ping` before `initialize` got an opaque error** (issue 8500).
  **Closed upstream** (PR 8505): the server answers it `{}`. `McpHarness`
  lets `ping` through its pre-`initialize` gate; every other request there
  still fails `NotInitialized`, because the server still refuses it
  opaquely.

## `InvalidParams` per protocol revision

How a rejected call's `McpSchema.InvalidParams` actually reaches the
client differs by revision. `@effected/mcp-kit`'s tests cover the three
revisions `McpStdio.protocols` serves (`2025-06-18`, `2025-11-25`,
`2026-07-28`); the two older rows record core's own adapters, untested
here:

| Revision | Shape |
| --- | --- |
| `2024-11-05` | JSON-RPC error, code `-32602` |
| `2025-03-26` | JSON-RPC error, code `-32602` |
| `2025-06-18` | JSON-RPC error, code `-32602` |
| `2025-11-25` | `isError: true` tool result |
| `2026-07-28` (stateless) | `isError: true` tool result |

## Consumers

[`consumers/okfit`](../consumers/okfit.md) names `Remediation`,
`ToolInputSchema` and `LaunchContext` as belonging in this package
directly, and its MCP remediation helpers as one of three near-identical
copies this package collapses.
[`consumers/vitest-agent`](../consumers/vitest-agent.md) names its two
independent ports of `registerToolkit` as the duplication `McpToolkit`
now targets.

## See also

- [Strict MCP input is reported by core](../decisions/mcp-strict-input-reported-by-core.md)
- [D10: `McpToolAudit` enforces object-rooted outputs by default](../decisions/mcp-tool-audit-object-rooted-outputs.md)
- [D: strict default for Claude Code](../decisions/mcp-strict-default-for-claude-code.md)
- [`@effected/mcp-kit/node` ships `StdioCapture`](../decisions/mcp-node-subpath.md)
- [`@effected/kit`](kit.md), whose `Exclusive` and `ProcessScope` pair
  with `StdioCapture` for a tool that runs a library in-process
- [`@effected/cli-kit`](cli-kit.md)
