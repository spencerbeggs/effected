# Telemetry in a Language Server

A Language Server on `@effected/lsp` runs its program through `LspStdio.launch` under `NodeRuntime.runMain`, and
its bin installs the crash guard with `ProcessGuard.run` from `@effected/kit/guard`. Neither takes a telemetry
option. Your telemetry layer goes into the program, provided beneath every layer that emits spans, through
`ProcessTelemetry.make` from `@effected/kit`.

**Stdout is the LSP wire.** `LspStdio.launch` provides `References.LogToStderr` to the whole program, so a layer
built inside it logs to stderr. A layer shared with the crash guard is built on a runtime of its own, outside the
launch, and there `LspStdio.launch` reaches nothing. `ProcessTelemetry.make` provides `LogToStderr` to that build, to
the flush and to the release, so the exporter's own log lines never reach the client.

How the process ends decides who flushes the exporter:

| The process ends by | What flushes the exporter |
| :-- | :-- |
| The `exit` notification, stdin closing, SIGINT or SIGTERM | The program ends, the scope of its `Effect.provide` closes and releases the telemetry layer, which drains the exporter. `LspStdio.teardown` then ends the process |
| The program failing (a layer that fails to build, a defect) | The same release: `LspStdio.launch` reports the failure on stderr and the scope still closes |
| A guard exit under `ProcessGuard.run`: an uncaught exception or unhandled rejection the policy exits on, or a startup failure | Nothing, unless you register `beforeExit` with `guard.useBeforeExit`: a guard exit skips every finalizer |
| A crash the policy only logs: `"log"`, or `"exitBeforeConnect"` once `markConnected` has run | Nothing at the crash, and nothing needs to: the process does not exit, `beforeExit` does not run, and the spans flush when the server later ends by one of the rows above |

`ProcessTelemetry.make` covers every row with one build of your telemetry layer. It is the helper `McpTelemetry`
is for an MCP server, without the MCP wiring. Hand it the layer and a `flush` effect you write with your exporter's
flusher. It returns `layer`, for the program, and `beforeExit`, for the guard.

## The worked example

`server.ts`:

```ts
import { ProcessTelemetry, TraceLevel } from "@effected/kit"
import { LspStdio, type LspSessionEnd } from "@effected/lsp"
import { Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"
import { Otlp, OtlpExporter, OtlpSerialization } from "effect/observability"

// Your server's own version, from your build, its own layers, and its message loop.
const VERSION = "1.0.0"
declare const AppLayer: Layer.Layer<never>
declare const serve: Effect.Effect<LspSessionEnd>

// One build of the exporter, shared by the program and the guard's flush.
export const telemetry = ProcessTelemetry.make({
  layer: Otlp.layerFromConfig({
    resource: { serviceName: "my-lsp", serviceVersion: VERSION },
  }).pipe(Layer.provide(OtlpSerialization.layerJson), Layer.provide(FetchHttpClient.layer)),
  flush: OtlpExporter.Flusher.use((flusher) => flusher.flush),
})

export const program = LspStdio.launch(
  serve.pipe(
    Effect.provide(
      AppLayer.pipe(
        Layer.provideMerge(telemetry.layer),
        Layer.provideMerge(TraceLevel.layerFromEnv("MY_LSP_TRACE_LEVEL")),
      ),
    ),
  ),
)
```

`main.ts`, the bin:

```ts
import { ProcessGuard } from "@effected/kit/guard"

await ProcessGuard.run({
  label: "my-lsp",
  host: process,
  policy: { onUncaught: "exitBeforeConnect", onRejection: "log" },
  load: async (guard) => {
    const NodeRuntime = await import("@effect/platform-node/NodeRuntime")
    const { LspStdio } = await import("@effected/lsp")
    const { program, telemetry } = await import("./server.js")
    guard.useBeforeExit(telemetry.beforeExit)
    NodeRuntime.runMain(program, { teardown: LspStdio.teardown(process) })
    guard.markConnected()
  },
})
```

Register `beforeExit` inside `load`, before the server starts: a crash before the registration flushes nothing. Under `"exitBeforeConnect"` the guard exits only before `markConnected`, so `beforeExit` covers the boot window alone: a test that crashes the server once it is serving reaches the logged row, never the flush. To show the flush end to end, inject an `unhandledRejection` with `injectCrash` at `"signal"` under an `onRejection` that exits, send the server `SIGUSR2` after the request whose span you want, and read the span from an `OtlpCollector` ([spawned processes](../../effect-testing/references/spawned-processes.md)).

`Layer.provideMerge(telemetry.layer)` puts the tracer beneath `AppLayer`, so the spans its own construction emits
reach the exporter too, and keeps it in the program's context for the handlers. `ProcessTelemetry.make` takes a layer
with nothing left to provide: give the exporter its `HttpClient` before you hand it over.

A server run without the guard needs no `beforeExit`: `Layer.provide(Telemetry)` in place of `telemetry.layer` is
enough, because `LspStdio.launch` already sends a layer built inside the program to stderr.

## A span per request

The kit owns no message loop, so nothing in it opens a span for a request or a notification: `LspStdio.launch` opens
none, and a handler you do not wrap runs with no message span over it. Your dispatcher wraps each handler's effect,
once per message, in `LspTrace.request(method)` or `LspTrace.notification(method)` from `@effected/lsp`:

```ts
import { LspTrace } from "@effected/lsp"

const answerHover = (params: unknown) => hover(params).pipe(LspTrace.request("textDocument/hover"))
const onDidOpen = (params: unknown) => didOpen(params).pipe(LspTrace.notification("textDocument/didOpen"))
```

- Each message is one `server`-kind span at the default level, `effected.lsp.LspTrace.request` or
  `effected.lsp.LspTrace.notification`, with the method as its one attribute, `effected.lsp.method`. Pass the method
  the handler is registered for, never one built from the message, so the attribute stays a bounded set.
- Nothing from `params` and no request id is recorded.
- A failed handler ends the span failed with `error.type` set to the error's `_tag`, else its class name, else
  `_OTHER`. A cancelled request (`$/cancelRequest`, or the server's scope closing) ends it interrupted, with no
  `error.type`.
- Every span the handler opens is a child of the message's span, and two messages handled one after the other are
  two sibling spans, not nested.
- **The span parents under the fiber's current span.** Run the dispatcher on a fiber that holds no process-long span,
  or every request of the session lands in one trace under that span. A root span opened around the whole server
  (the [practice for a CLI](reading.md#your-own-spans)) does exactly that: give a server none.

## The server's own logger and a failed build

The rules are an MCP server's ([mcp.md](mcp.md#the-servers-own-logger)):

- **Pass your server's loggers as `loggers`.** `ProcessTelemetry.make` builds your layer on a runtime of its own, so
  core's OTLP logger merges with Effect's default loggers there, never with yours. With `OTEL_LOGS_EXPORTER=otlp` set,
  that set replaces your `Logger.layer([Logger.consolePretty()])`, and the tracer logger turns every line logged
  inside a span into a span event. `loggers` installs your loggers beneath the layer while it builds.
- **A layer that fails or dies while building fails the program**, so the server never serves: `LspStdio.launch`
  reports the failure on stderr. `Otlp.layerFromConfig` dies on one `OTEL_*` value that does not parse. Recover with
  `Layer.catchCause` falling back to `OtlpExporter.layerFlusher`, as
  [mcp.md](mcp.md#a-layer-that-fails-or-dies-while-building) shows, to keep serving without export.

```ts
const ServerLoggers = [Logger.consolePretty()]

export const telemetry = ProcessTelemetry.make({
  layer: Telemetry,
  flush: OtlpExporter.Flusher.use((flusher) => flusher.flush),
  loggers: ServerLoggers,
})
```

## The trace level

`TraceLevel.layerFromEnv("MY_LSP_TRACE_LEVEL")` sets `Tracer.MinimumTraceLevel` from the variable, with the
spellings and the warn-once-and-ignore rule `CliRuntime.main` uses for `env.trace.envVar`. Give every entry point of
one application the same variable: the CLI through `env.trace.envVar`, the MCP and language servers through
`TraceLevel.layerFromEnv`. Unset or empty leaves core's `All`. A value that is not a level is ignored with one warning
on stderr. For a fixed level, provide `Layer.succeed(Tracer.MinimumTraceLevel, "Info")` instead.

## The `beforeExit` contract

The contract is `ProcessGuard`'s, and the same as an MCP server's:

- It runs on every exit the guard makes, before `exit(1)`, bounded by 2 seconds. A crash the policy only logs runs
  nothing.
- It never builds the layer and never releases it. Called before the program's layer builds, or after a normal
  shutdown released it, it does nothing.
- It never rejects. A failed build or a failing `flush` is written once to stderr.
- The server keeps serving while it runs. Keep it to a flush.

Bind the helper's result to a `const` at module level, and give it one server: a second build of its `layer` dies
with a defect naming `ProcessTelemetry.make`.

## Keeping the wire clean

A logger you add must write to stderr. `Logger.consolePretty` honours `LogToStderr`. Never install
`Logger.consoleJson`, `Logger.consoleLogFmt` or `Logger.consoleStructured`, which write through `console.log` whatever
`LogToStderr` says; wrap a formatter in `Logger.withConsoleError` instead. `Console.log` is not a logger and still
writes to stdout.
