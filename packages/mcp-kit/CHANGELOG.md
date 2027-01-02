# @effected/mcp

## 0.27.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.26.1 | 0.26.2 |
| @effected/source | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.27.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/source | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.27.0

### Breaking Changes

#### A server's tracer no longer receives live values

- A server whose telemetry is built with `McpTelemetry.make` now gets a stripped exit for every span, through `ProcessTelemetry` in `@effected/kit`. A success carries no value. A failure carries, in place of each error, a plain record of its name, message, stack trace and `reason` tag. An exit that is only an interruption is unchanged.

- **Migration:** a tracer wired this way can no longer use `instanceof`, `_tag` or custom fields on a span's error, or read a success value. Read the name, message or `reason` tag instead. A test that passes `SpanCapture.layer` as the telemetry layer sees the stripped exits. To redact the remaining text too, wrap the layer in `TelemetryRedaction.layer` from `@effected/kit`. [#1829][#1829]

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Refactoring

- The stdin frame guard and the line bound of the test clients use `LineSplitter` from `@effected/source` [#1841][#1841]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/source | dependency | added | — | 0.6.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

[#1841][#1841]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1829]: https://github.com/spencerbeggs/effected/pull/1829

[#1841]: https://github.com/spencerbeggs/effected/pull/1841

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.26.1

### Bug Fixes

- `McpStdio.teardown` keeps the exit code core gives the interrupt that ends a session, so on Effect 4.2.2 a server whose stdout failed exits 1. It exited 0, which a host reads as a clean stop
- `McpStdio.layer` ends the session with exit 1 when it cannot write its own reply to a malformed line. Core read that as a stdin failure and retried it, so the server kept running with a dead stdout
- `McpStdio.layer` answers a stdin line that is not valid UTF-8 with a `-32700` parse error. It replaced the invalid bytes with U+FFFD and served the line as a request
- `McpStdio.layer` counts the 16 MiB cap on a stdin line in bytes, as core does. It counted UTF-16 code units [#1802][#1802]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1802]: https://github.com/spencerbeggs/effected/pull/1802

## 0.26.0

### Breaking Changes

- Requires `@effected/kit` 0.25.0 (`peerDependencies`: `^0.25.0`), a breaking release from 0.24.1. A consumer still on 0.24.1 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/kit` to 0.25.0 in the same install as this release. [#1750][#1750]

### Bug Fixes

- `ToolFailure.truncate` no longer cuts a `<U+202E>` marker in half. It drops a marker that does not fit whole.
- `ToolFailure.truncate` with a negative limit returns the ellipsis alone instead of most of the value. [#1750][#1750]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.24.1 | 0.25.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.25.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.24.0 | 0.24.1 |

## 0.25.1

### Bug Fixes

- `McpHarness.initialize` no longer sends `notifications/initialized` after the server refuses the `initialize` request, matching `initializeWith` [#1739][#1739]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.24.0 | 0.24.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1739]: https://github.com/spencerbeggs/effected/pull/1739

## 0.25.0

### Features

- `McpProcess.connected` is `true` once the server has answered an `initialize` request without an error, whether `McpProcess.handshake` or `send` sent it, and `false` until a reader has read that response. It is the moment to send a crash injected at `"connected"`, and matches `LspProcess.connected` in `@effected/lsp/testing`. The stateless revision has no `initialize`, so a `server/discover` handshake leaves it `false`

### Bug Fixes

- `McpProcess.handshake` no longer sends `notifications/initialized` after the server refuses `initialize`, matching `LspProcess.handshake`. A test that expected the notification after a refused handshake now sees only `initialize`

### Documentation

- `McpGuard`'s `"signal"` crash-injection TSDoc says the listener is installed before `load()` is called, so a test needs only to send the signal after its handshake [#1727][#1727]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.23.0 | 0.24.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.24.0

### Breaking Changes

#### `McpGuardHost.on` has a `SIGUSR2` overload

- `McpGuardHost` gains an `on(event: "SIGUSR2", listener: () => void): unknown` overload, which `injectCrash` uses when its `at` is `"signal"`. `process` satisfies it as it is.

- **Migration:** a hand-written host double typed as `McpGuardHost` must accept the `"SIGUSR2"` event in its `on`.

### Features

#### Test a server's crash and its output from outside

- `McpGuard.run`'s `injectCrash` accepts `at: "signal"`, which raises the injected crash each time the process receives `SIGUSR2`. A test picks the moment, such as after a tool call whose span has ended, with `McpProcess.kill("SIGUSR2")` for a crash the policy exits on, or `process.kill(server.pid, "SIGUSR2")`. The crash then runs `McpGuardedServer.beforeExit` end to end, which is how a test shows a guard exit flushing a serving server's telemetry. POSIX only.
- `McpProcess` gains `stdoutSoFar`, an effect answering everything written to stdout so far, decoded as UTF-8, every line the readers took and every one not read yet, a line past core's frame cap included whole.
- `McpProcess.transcript` waits for the child to exit and answers `{ stdout, stderr }`, the new `McpProcessTranscript`, for a "stdout stays JSON-RPC" test: split `stdout` on newlines and check every non-empty line, while `stderr` shows where the logs went.
- `McpProcess.pid` is the child's process id, for a signal `kill` does not send.
- `McpProcess.kill(signal?)` sends a signal (`SIGTERM` by default) and waits for the child to exit, for a test of what a server does on a signal, such as flushing its telemetry. It waits with no time limit, so send only a signal the server ends on. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.22.0 | 0.23.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.23.1

### Bug Fixes

- `McpProcess` and `McpHarness` no longer buffer an unbounded stdout line from a spawned server. A line longer than core's stdio frame cap is reported once as the typed `NotJsonRpc` failure, and reading resumes at the next line. [#1679][#1679]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.22.0 | 0.22.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1679]: https://github.com/spencerbeggs/effected/pull/1679

## 0.23.0

### Features

#### `loggers` on `McpTelemetryOptions`

- `McpTelemetry.make` builds the telemetry layer outside the server's launch, so a logger that layer adds by merging with the installed ones (core's OTLP logger does) merges with Effect's default loggers, never the server's. Provided beneath `McpStdio.layer`, that set replaces a logger the server installs below it: with `OTEL_LOGS_EXPORTER=otlp` set, the server's own stderr logger is gone, and the tracer logger turns each line logged inside a span into a span event.

- Pass the server's loggers as `loggers` and the layer's set is those loggers plus the ones it adds. Every logger must write to stderr: stdout is the wire. Omitted, nothing changes.

### Bug Fixes

- `ToolReplay` logs a failed lookup or store with the cause as the log call's own cause argument and the tool name as a log annotation, instead of nesting both inside the message, so a `TelemetryRedaction` layer's redaction reaches the cause

### Documentation

- `McpTelemetry.layer` documents that a build failure stops the server before it serves and that `McpStdio.launch` reports it on stderr. Core's `Otlp.layerFromConfig` dies when an `OTEL_*` value does not parse: to serve without export instead, recover in the layer you pass with `Layer.catchCause`, falling back to `OtlpExporter.layerFlusher` [#1620][#1620]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.21.0 | 0.22.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.22.0

### Breaking Changes

- Requires `@effected/kit` 0.21.0 (`peerDependencies`: `^0.21.0`), a breaking release from 0.20.0. A consumer still on 0.20.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/kit` to 0.21.0 in the same install as this release. [#1598][#1598]

### Refactoring

- `McpTelemetry.make` now delegates to `@effected/kit`'s carrier-neutral `ProcessTelemetry.make`, with the same contract. Its stderr reports now begin `ProcessTelemetry:` in place of `McpTelemetry:`, and its second-build defect names both helpers [#1598][#1598]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.20.0 | 0.21.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1598]: https://github.com/spencerbeggs/effected/pull/1598

## 0.21.0

### Features

#### `McpResourceSet`

- A new `McpResourceSet` keeps a server's MCP resources in step with a desired list. Each `reconcile` adds, changes and removes resources by URI and announces a change to clients only when something changed. `McpResourceEntry` describes one resource (its URI, listing metadata and the effect that produces a read), and `McpResourceSetChange` reports what a reconcile did.

#### `McpHarness` observes what a server sent

- `McpHarness` gains `receivedSoFar`, `receivedCount` and `settle`, so a test can read the messages the server has sent without waiting on a fixed delay. [#1591][#1591]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.19.0 | 0.20.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.20.0

### Breaking Changes

#### `ToolOutcome.envelope` requires `ok: true` on a success member

- A success schema without `ok: true` is now a compile-time error, because a client testing `!result.ok` reads such a success as a failure. `McpToolAudit.check` also reports an envelope whose success member declares no required `ok: true`.

- **Migration:** spread `...ToolOutcome.ok` into each success struct (every member of a union). A tool that deliberately has no `ok` passes `{ successWithoutOk: true }` to `ToolOutcome.envelope`, and the audit policy exempts it with `successWithoutOk: ["tool-name"]` (or `"any"`).

### Features

- `ToolFailure.line` renders untrusted text into one bounded, safe line, over `UntrustedText` from `@effected/kit`

- Closes #1565. Part of #1566. [#1579][#1579]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.18.0 | 0.19.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1579]: https://github.com/spencerbeggs/effected/pull/1579

## 0.19.0

### Breaking Changes

#### Span and attribute names carry the `effected.mcp_kit` prefix

- `ToolReplay.wrap` is now `effected.mcp_kit.ToolReplay.wrap`

- The `mcp.tool.name` and `mcp.tool.replayed` attributes are now `effected.mcp_kit.tool_name` and `effected.mcp_kit.tool_replayed`

- **Migration:** update any dashboard, alert or test that matches the old span name or attribute keys.

### Features

#### `McpTelemetry.make`

- A new helper wires an application's telemetry layer into an MCP server. `McpTelemetry.make({ layer, flush })` returns `{ layer, beforeExit }`: provide `layer` to the server, and pass `beforeExit` to `McpGuardedServer`. The helper forces logs to stderr, so an exporter warning can never reach stdout, the MCP protocol channel. One helper serves one server: building its layer a second time dies with a defect that says so.

#### `McpGuardedServer.beforeExit`

- `McpGuardedServer` takes an optional `beforeExit: () => Promise<void>`, run once before the guard exits on a crash, bounded to 2 seconds. Use it to flush telemetry so the spans of the failing request are not lost. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.17.0 | 0.18.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.18.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Bug Fixes

- `StdioCapture.discard` calls a write's callback with `null`, so Node's `Console` no longer reads every discarded line as a failed write.

### Documentation

- `McpToolAudit.check` documents that a tool whose success schema is a top-level string is served as plain text with no `outputSchema` on every revision, so `objectRootedOutput` has nothing to flag for it.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.16.0 | 0.17.0 |

## 0.17.0

### Breaking Changes

- Requires `@effected/kit` 0.16.0 (`peerDependencies`: `^0.16.0`), a breaking release from 0.15.0. A consumer still on 0.15.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/kit` to 0.16.0 in the same install as this release.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.15.0 | 0.16.0 |

## 0.16.0

### Breaking Changes

- Requires `@effected/kit` 0.15.0 (`peerDependencies`: `^0.15.0`), a breaking release from 0.14.0. A consumer still on 0.14.0 cannot install this version beside it, so this release leaves its own version line too.

- To upgrade, move `@effected/kit` to 0.15.0 in the same install as this release.

### Bug Fixes

- `ToolFailure.message` and `ToolRefusal.refuse` no longer run a reason into its remediation. A reason or hint without terminal punctuation is ended with a period before what follows it, and a trailing `:`, `;` or `,` is replaced by that period. Parts are trimmed, and the last part keeps the punctuation it was given.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.14.0 | 0.15.0 |

## 0.15.2

### Documentation

- `McpToolkit.unionTool` and the `McpToolkit.layer` registration now describe how Effect 4.1.7 answers a handler's own `McpSchema.InvalidParams`: as invalid input, JSON-RPC `-32602` on `2025-06-18` and an `isError` result on later revisions, not as a declared failure.

## 0.15.1

### Documentation

- `McpStdio.layer` states which malformed stdin lines core itself answers (a line that is not JSON gets `-32700`) and which only the stdin guard does, and that the guard answers every one before core sees it, so none is answered twice

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.14.0 | 0.14.0 |

## 0.15.0

### Documentation

- `McpStdio.teardown`'s documentation now says why it is still needed: core ends a stdio server at stdin EOF with exit code 0 itself, and the teardown maps the unannotated interrupt that SIGINT and SIGTERM raise to 0 instead of the 130 the default teardown reports. [#1320][#1320]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.13.0 | 0.14.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1320]: https://github.com/spencerbeggs/effected/pull/1320

## 0.14.1

### Documentation

- Examples import `@effect/platform-node` by subpath, such as `import * as NodeServices from "@effect/platform-node/NodeServices"`, instead of from the package root. The root re-exports `NodeRedis`, so copying a root import fails wherever the `redis` peer is not installed. [#1318][#1318]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.13.0 | 0.13.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.14.0

### Features

- `McpToolkit.provideLifetime(layer)` meets the request-level dependencies a tool declares from a layer built once for the server's lifetime (#1202). It builds in the server graph's memo map, so a failure fails the server build rather than a request and finalizers run at shutdown. It captures only what the layer outputs, so a key the build merely ran under never shadows the request's own.

```ts
const Lifetime = McpToolkit.provideLifetime(InspectorLive);
const ToolsLayer = McpToolkit.layer(Kit).pipe(Layer.provide(Lifetime), Layer.provide(KitHandlers));
```

- `McpStdio.layer` accepts `websiteUrl`, `icons`, `extensions` and `cacheHints`, advertised in the server's metadata.
- `McpHarness` accepts `services` to provide extra services to the server under test, and `stop` is now documented. [#1233][#1233]

### Documentation

- `ToolReplay.wrap` TSDoc is clarified (#1176). [#1237][#1237]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.12.0 | 0.13.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1233]: https://github.com/spencerbeggs/effected/pull/1233

[#1237]: https://github.com/spencerbeggs/effected/pull/1237

## 0.13.0

### Breaking Changes

- The three carrier libraries are renamed so the `@effected/cli`, `@effected/mcp` and `@effected/engine` names are free for the `effected` tool's own packages. Rename every import and dependency; there is no compatibility shim, and every subpath (`./ui`, `./testing`, `./guard`, `./node`) carries over unchanged.

| Old name | New name |
| :-- | :-- |
| `@effected/engine` | `@effected/kit` |
| `@effected/cli` | `@effected/cli-kit` |
| `@effected/mcp` | `@effected/mcp-kit` |

### Refactoring

- Dependents rename their imports and dependency declarations to the new package names. The `effected` catalog lists the renamed packages under their new names. [#1229][#1229]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/kit | dependency | updated | 0.11.0 | 0.12.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.12.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported.

#### Registrations go through McpStdio.layer

- `McpStdioOptions` takes `registrations`, a layer of your toolkit and handlers, so they build before the first request with build-time logs on stderr:

```ts
McpStdio.layer({ registrations: McpToolkit.layer(Kit).pipe(Layer.provide(Handlers)) })
```

- `McpStdio.layer` no longer outputs `McpServerClient`; read `McpSchema.McpRequestContext` instead.
- Only `IllegalArgumentError` (such as a bad `protocols` list) still dies; a registration's typed errors stay in the error channel.
- `McpToolkit.layer` requires `McpRequest<"Requires", S>` for every service a tool declares in `dependencies`, and `Layer.provide(Layer.succeed(S, …))` no longer satisfies it. Provide a per-request value through `McpServer` middleware, or drop it from `dependencies` and capture it in the effect form of `toLayer`.
- `ToolReplay` takes a `store`: read `KeyValueStore` when the handler is built and pass it in. A `KeyValueStore.makeStringOnly` store must implement `keys`.
- A toolkit merged beside the transport needs `Layer.provide(McpServer.McpServer.layer)`; prefer `registrations`.
- A union tool with no `success` schema now answers `tools/call` with `content: []` where it was an internal error. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.10.0 | 0.11.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.11.0

### Bug Fixes

- `McpHarness` records captured console arguments the way the console shows them: an `Error` argument becomes `Error: boom` through `ErrorText`, a plain object or array renders as JSON, and anything else falls back to a description. Assertions that matched an `Error`'s bare message must now match the `Error:` prefix. [#1151][#1151]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.9.0 | 0.10.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]
- `McpStdio.layer`'s stdin guard no longer intercepts lines whose `method` starts with `@effect/rpc/`. Core serves MCP with Effect's RPC control messages turned off, so such a notification is ignored and such a request is answered by core with `-32601` (`Method not found: @effect/rpc/Eof`) instead of the guard's `Method not found`. The server keeps serving either way. [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.10.0

### Features

- `ToolOutcome` is the expected-failure envelope `{ ok: false, error: { _tag, message, remediation, … } }` with `catchAsEnvelope` and `isFailure`. `ToolOutcome.envelope(success, errors, { identifier, description })` publishes the failure member under `$defs/<identifier>`, and the envelope fields now carry default descriptions in the served JSON Schema (additive to every `outputSchema` using these helpers).
- `ToolReplay.wrap` replays idempotent tool successes over a store, and never caches an `ok: false` result. Pass `store: { get, set }` to drop `KeyValueStore` from `R`; a `KeyValueStore` value fits as-is. The key must identify the whole request, since a hit compares neither params nor schema version.
- `@effected/mcp/node` adds `StdioCapture`, which keeps an in-process library's stdout off the JSON-RPC wire, and `StdioCapture.nullWritable()` for a real null `Writable`. It needs `@types/node`.
- `@effected/mcp/guard` exports the `InjectCrash` type returned by `McpGuard.parseInjectCrash`. [#1111][#1111]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.8.0 | 0.9.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.9.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.7.0 | 0.8.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.8.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.6.0 | 0.7.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.7.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.5.0 | 0.6.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.6.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.4.1 | 0.5.0 |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.5.1

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.4.0 | 0.4.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.5.0

### Features

#### Stopping and draining the test harness

- `McpHarness.stop` interrupts the server; pending waits fail with `ServerStopped`.
- `McpHarness.close` ends stdin, and the stdio server now answers requests still in flight before it stops, so their responses still arrive. A request that never completes keeps the server running after `close`; use `stop` for it.
- The harness routes every line a stopping server wrote before it signals `ServerStopped`, so a final response is no longer lost.

#### Stderr waits

- `McpProcess.stderrUntil(predicate, { timeout })` waits until the stderr written so far satisfies `predicate`, checking on every chunk, and fails with `StreamEnded` or `TimedOut` instead of hanging. Its options type is `McpProcessStderrUntilOptions`.
- `McpTestFailure` gains the `"TimedOut"` reason, which widens its reason union. Exhaustive matches on the reason need a new case.

#### Crash-injection parsing

- `McpGuard.parseInjectCrash(value)` parses the `<at>:<kind>` crash-injection grammar for `injectCrash`. It is the same function as `ProcessGuard.parseInjectCrash`, so an MCP launcher need not import `@effected/engine/guard` for it.

### Documentation

- The `ToolRefusal` TSDoc states that structured data attached to a refusal is deliberately unreachable by the client.
- The `injectCrash` TSDoc states that the `"connected"` report is asynchronous.
- The `McpStdio.layer` TSDoc warns that `Logger.consoleJson`, `consoleLogFmt` and `consoleStructured` write to stdout whatever `LogToStderr` says, so a stdio server must not install them; wrap a format in `Logger.withConsoleError` instead. [#944][#944]

### Refactoring

- `McpGuard.run` now runs over `ProcessGuard` from `@effected/engine/guard`. Its public API is unchanged, but `@effected/mcp` now imports `@effected/engine/guard` at runtime, so it needs a release of `@effected/engine` that ships that subpath.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.3.0 | 0.4.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#944]: https://github.com/spencerbeggs/effected/pull/944

## 0.4.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Bug Fixes

- A failed server launch no longer leaks Effect's runtime report markers into a dump of its error. The error `McpStdio.launch` fails with carries them as prototype getters, so a JSON or logger dump of it shows only its message and name; the exit code and "already reported" behaviour are unchanged. [#905][#905]

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.2.0 | 0.3.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#905]: https://github.com/spencerbeggs/effected/pull/905

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.3.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

- Strict tool input is now decoded and reported by core, and `McpToolkit.layer` no longer rejects unknown keys with its own `Unrecognized parameter(s): … Accepted params: …` sentence first. A rejected call now gets core's full report in one `InvalidParams`: every excess key, nested excess key, missing field and wrong type. The toolkit then appends one line per level that had an unknown key:

```text
Invalid parameters for tool 'search': Expected no excess property
  at ["extra"]
Accepted params at the root: query, filter.
Accepted params at ["filter"]: kind, tag.
```

- A zero-parameter tool appends `This tool accepts no params.`. A pattern-keyed `Record` lists `keys matching <pattern>`. A failure with no unknown key is core's report unchanged. Update assertions that match the old sentence. `strict: "all"` remains the default.

- `McpToolkitOptions.unknownKeyMessage` and `UnionHandlerOptions.unknownKeyMessage` are deprecated and ignored.

- Union tools (`unionTool` / `unionHandler`) decode with every error reported against the matched member, followed by the same accepted-params lines.

### Features

- `UnknownKeysLevel.acceptedPatterns` records the `patternProperties` keys of a closed level, and `formatUnknownKeys` lists them as `Accepted keys matching: …` instead of `(none)`.
- `McpToolAudit` with `input: "closed"` points at the regex `u` flag when a `Record`'s key check was not served. A pattern-keyed `Record` is served as `patternProperties` only when its pattern has `u`.

### Bug Fixes

- `McpStdio.layer` answers a request whose method starts with `@effect/rpc/` with `-32601` Method not found, and drops such a notification, before it reaches the server. A single `@effect/rpc/Eof` line on stdin previously stopped the server silently (Effect-TS/effect#8499).
- `McpHarness` lets `ping` through before `initialize`, matching the server. Every other method still fails with `NotInitialized`. [#864][#864]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.1.0 | 0.2.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.2.0

### Features

- `McpToolkit.unionTool` and `McpToolkit.unionHandler` register a tool whose
  `parameters` is a `Schema.Union` of objects — something `Tool.make` cannot
  take, since core dies at registration on a non-object `parameters` root.
  The tool is served as a `Tool.dynamic` with Effect's strict JSON Schema
  document for the union, rewritten to an object root, and gets the same
  treatment as a strict `Tool.make` tool: every unknown key named in one
  `InvalidParams`, then a strict decode, both before the handler runs.

  ```ts
  import { McpToolkit, ToolOutputSchema, ToolRefusal } from "@effected/mcp";
  import { Schema, Tool } from "effect";

  const Note = McpToolkit.unionTool("note", {
    parameters: Schema.Union([AddNote, ListNotes]),
    success: ToolOutputSchema.objectRooted(Schema.Union([Added, Listed])),
    failure: ToolRefusal,
  }).annotate(Tool.Title, "Note");

  const handlers = Kit.toLayer({
    note: McpToolkit.unionHandler(Note, (params) => handleNote(params)),
  });
  ```

- `ToolOutputSchema.objectRooted` adds `type: "object"` beside a union's
  `anyOf` at a schema's JSON Schema root, so a tool's `outputSchema` is one
  every client accepts — MCP requires an object-rooted `outputSchema`, and a
  bare `Schema.Union` at the top emits a bare `anyOf` that the stateful
  revisions drop from `tools/list` and the stateless one serves to a client
  that rejects it.

- `ToolRefusal` is a ready-made declared failure for a tool call refused for
  a reason the caller can fix. Declare it in a tool's `failure` schema and
  fail with `ToolRefusal.refuse`, whose message already folds in the
  remediation:

  ```ts
  return yield* ToolRefusal.refuse(`No run "${ToolFailure.truncate(id)}".`, {
    hint: "List runs first.",
    suggestedTool: "list_runs",
  });
  ```

- A new `@effected/mcp/guard` entrypoint carries `McpGuard.run`: crash guards
  for an MCP server process, installed before the server's module graph
  loads. It registers `uncaughtException` and `unhandledRejection`
  listeners, then loads and launches the server, reporting every stray crash
  on stderr instead of leaving it to escape onto stdout, the JSON-RPC wire.
  A policy chooses whether an uncaught exception or rejection exits the
  process immediately (`"exit"`) or only before the server starts serving
  (`"exitBeforeConnect"`, so a server that dies mid-session does not
  deregister its tools from the client). The entrypoint has no static
  runtime import — only `McpGuardHost`, the slice of `process` it needs, is
  imported as a type — so a throw while `effect` or the server graph itself
  evaluates is still reported. `injectCrash` drives either half of the
  policy end to end from a test, through `McpGuardHost.emit`.

- `McpStdio.launch` takes a new `onReady` option, run once the whole layer
  has built and before the launch waits forever — the signal `McpGuard.run`
  uses to know when a server is "connected".

- `McpHarness.initializeWith(protocolVersion)` sends `initialize` asking for
  an arbitrary `protocolVersion` instead of the harness's own revision, and
  `sentSoFar` returns every frame written to the server's stdin so far, in
  order — both for testing protocol-version negotiation and traffic
  directly.

### Documentation

- Running two stdio servers in one process now documents the full isolation
  rule: wrap each server's **whole bundle** (its toolkit layers together
  with `McpStdio.layer`) in `Layer.fresh`. A `Layer.fresh` boundary placed
  only around `McpStdio.layer`, with the toolkit outside it, builds a second,
  empty tool registry, so that server serves no tools. [#840][#840]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.1.0 | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#840]: https://github.com/spencerbeggs/effected/pull/840

## 0.1.1

### Documentation

- `McpHarness` and `McpTestFailure` no longer claim a stateful revision always refuses a request sent before `initialize` with `Invalid request metadata`. That `-32602` comes from a stateless adapter listed first, as in `McpStdio.protocols`; a server that serves only stateful revisions answers `-32603 Internal error`.
- The README no longer says core's wedged stdio server exits 0 at stdin EOF. It ends with the status a healthy session ends with, which is 0 only under `McpStdio.teardown`. [#824][#824]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#824]: https://github.com/spencerbeggs/effected/pull/824

## 0.1.0

### Features

- First release. `@effected/mcp` is the boundary layer of an MCP server built on `effect/unstable/ai`: core keeps the protocol, tool registration and the wire format, and this package fixes the defaults servers kept getting wrong. Its peers are `effect` and `@effected/engine`.

#### Stdio servers that keep stdout the wire

- `McpStdio.layer({ name, version })` — core's stdio server with every log line sent to stderr and stdin read through a guard. Core's own decoder wedges on the first line it cannot parse; the guard answers that line itself and the server keeps serving. A line that is not JSON gets a `-32700` Parse error, JSON that is no JSON-RPC message gets a `-32600` Invalid Request, and an over-long line is answered once and discarded.
- `McpStdio.launch(layer)` and `McpStdio.teardown` — run the server from `main` without a launch failure or crash report ever reaching stdout.

```ts
import { McpStdio, McpToolkit } from "@effected/mcp";
import { NodeRuntime, NodeStdio } from "@effect/platform-node";
import { Layer } from "effect";

// MyTools is a Toolkit.make(...) toolkit; MyHandlers is its handlers layer.
const ServerLayer = McpToolkit.layer(MyTools).pipe(
	Layer.provide(MyHandlers),
	Layer.provideMerge(McpStdio.layer({ name: "my-server", version: "1.0.0" })),
);

NodeRuntime.runMain(McpStdio.launch(ServerLayer.pipe(Layer.provide(NodeStdio.layer))), {
	teardown: McpStdio.teardown,
});
```

#### Tools

- `McpToolkit.layer(toolkit, options?)` — registers a toolkit strict by default: every tool without its own `Tool.Strict` annotation is served and decoded strict (`strict: "all"`), and a rejected call names every unknown key at every depth in one response. Pass `{ strict: "annotated" }` to leave unannotated tools lenient. A `Tool.dynamic` tool is never re-annotated.
- `ToolFailure` — a shared shape for a tool's typed failure. Core sends the agent only the error's `message`, so spread `ToolFailure.fields` (`message` plus an `@effected/engine` `Remediation`) into a `Schema.TaggedError`, fold the remediation in with `ToolFailure.message`, and cap echoed caller input with `ToolFailure.truncate`.
- `ToolInputSchema` — pure walkers for a `Tool.dynamic` tool's raw JSON Schema: `unknownKeys` and `formatUnknownKeys` report every unknown key, and `objectRooted` rewrites a top-level union to the object root a server needs.

#### `@effected/mcp/testing`

- A separate entrypoint, so a server's runtime import graph never loads test code.

- `McpHarness.make(serverLayer)` — an in-process client over queue-backed stdio, with `initialize`, `listTools`, `callTool`, `listResources`, `readResource` and `close`. A request sent before `initialize` fails fast with `McpTestFailure` reason `NotInitialized`, and each harness builds the server with its own layer memo map.

- `McpProcess.spawn(command)` — a client for a spawned server bin that never hangs. `sendRaw` writes bytes verbatim, so a test can prove the stdin guard with malformed input.

- `McpProbe.initialize(command)` — one initialize handshake against a built bin, the MCP half of a packed-install proof.

- `McpToolAudit.check(tools, policy)` — a pure policy sweep over a served `tools/list`, with no server needed.

- `McpTestFailure` — the tagged failure every test client reports. [#821][#821]

```ts
import { McpHarness } from "@effected/mcp/testing";
import { Effect } from "effect";

const test = Effect.gen(function* () {
	const client = yield* McpHarness.make(ServerLayer); // the server layer, still requiring Stdio
	yield* client.initialize;
	const result = yield* client.callTool("get_thing", { id: "known" });
	yield* client.close;
});
```

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/engine | dependency | updated | 0.0.0 | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#821]: https://github.com/spencerbeggs/effected/pull/821
