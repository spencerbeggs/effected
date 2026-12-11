# Telemetry in an MCP server

`@effected/mcp-kit` has no telemetry option. Your telemetry layer goes into the server's own layer, beneath
`McpStdio.layer`, so every handler fiber sees the tracer.

**Stdout is the JSON-RPC wire.** A shared telemetry layer is built outside the server's launch. Built by hand there,
the exporter's own log lines land on stdout, and the client reads a malformed frame. `McpTelemetry.make` provides
`References.LogToStderr` to the layer's build, to the flush and to the release, so a layer you pass it cannot do that.

How the process ends decides who flushes the exporter:

| The process ends by | What flushes the exporter |
| :-- | :-- |
| stdin closing, SIGINT or SIGTERM | The server's scope closes and finalizes the telemetry layer, which drains the exporter |
| A guard exit under `McpGuard.run`: an uncaught exception or unhandled rejection the policy exits on, or a startup failure after `load` has returned | Nothing, unless you pass `beforeExit`: a guard exit skips every finalizer |
| A `load` that rejects | Nothing: the guard registers `beforeExit` only after `load` returns |
| A crash the policy only logs: `"log"`, or `"exitBeforeConnect"` once the server is serving | Nothing at the crash, and nothing needs to: the process does not exit, `beforeExit` does not run, and the spans flush when the server later ends by stdin closing or a signal |

`McpTelemetry.make` covers both rows with one build of your telemetry layer. It is `@effected/kit`'s
`ProcessTelemetry.make`, which a Language Server uses directly ([lsp.md](lsp.md)). Hand it the layer and a `flush` effect
you write with your exporter's flusher. It returns two things:

- `layer` goes into the server's layer. The server's scope releases it on a normal shutdown, which drains the exporter.
- `beforeExit`, a plain `() => Promise<void>`, goes to the guard. It runs your `flush` on the same build.

## The worked example

`server.ts`:

```ts
import { McpStdio, McpTelemetry, McpToolkit } from "@effected/mcp-kit"
import * as NodeStdio from "@effect/platform-node/NodeStdio"
import { Effect, Layer, Schema, Tracer } from "effect"
import { Tool, Toolkit } from "effect/ai"
import { FetchHttpClient } from "effect/http"
import { Otlp, OtlpExporter, OtlpSerialization } from "effect/observability"

// Your server's own version, from your build.
const VERSION = "1.0.0"

const Echo = Tool.make("echo", {
  description: "Echo the text back.",
  parameters: Schema.Struct({ text: Schema.String }),
  success: Schema.String,
})
const MyTools = Toolkit.make(Echo)
const MyHandlers = MyTools.toLayer({
  echo: Effect.fn("Echo.handle")(function* ({ text }) {
    return text
  }),
})
const ToolsLayer = McpToolkit.layer(MyTools).pipe(Layer.provide(MyHandlers))

const Telemetry = Layer.mergeAll(
  Otlp.layerFromConfig({
    resource: { serviceName: "my-server", serviceVersion: VERSION },
  }).pipe(Layer.provide(OtlpSerialization.layerJson), Layer.provide(FetchHttpClient.layer)),
  // The trace level rides in the same layer, so the server's handlers see it.
  Layer.succeed(Tracer.MinimumTraceLevel, "Info"),
)

// One build of the exporter, shared by the server and the guard's flush.
export const telemetry = McpTelemetry.make({
  layer: Telemetry,
  flush: OtlpExporter.Flusher.use((flusher) => flusher.flush),
})

const ServerLayer = McpStdio.layer({ name: "my-server", version: VERSION, registrations: ToolsLayer })

export const Main = ServerLayer.pipe(Layer.provide(NodeStdio.layer), Layer.provide(telemetry.layer))
```

`main.ts`, the bin:

```ts
import { McpGuard } from "@effected/mcp-kit/guard"

await McpGuard.run({
  label: "my-server",
  host: process,
  policy: { onUncaught: "exitBeforeConnect", onRejection: "log" },
  load: async () => {
    const NodeRuntime = await import("@effect/platform-node/NodeRuntime")
    const { Main, telemetry } = await import("./server.js")
    return { layer: Main, runMain: NodeRuntime.runMain, beforeExit: telemetry.beforeExit }
  },
})
```

`McpTelemetry.make` takes a layer with nothing left to provide. Provide what the exporter needs, such as its
`HttpClient`, before you hand it over, as `Telemetry` does above.

A server launched without the guard, with `NodeRuntime.runMain(McpStdio.launch(Main), { teardown: McpStdio.teardown })`,
needs no `beforeExit`. There, `Layer.provide(Telemetry)` in place of `telemetry.layer` is enough.

## The server's own logger

The helper builds your layer on a runtime of its own, so a logger the layer adds by merging with the installed ones
merges with Effect's defaults, never with your server's. Core's OTLP logger merges that way. With
`OTEL_LOGS_EXPORTER=otlp` set, the layer then provides Effect's default logger, its tracer logger and the OTLP logger,
and that set replaces a logger your server installs beneath `McpStdio.layer`. Your stderr logger is gone, and the
tracer logger turns every line logged inside a span into a span event.

Pass your server's loggers as `loggers`. The helper installs them beneath the layer while it builds, so the set the
layer provides is your loggers and the ones it adds:

```ts
const ServerLoggers = [Logger.consolePretty()]

export const telemetry = McpTelemetry.make({
  layer: Telemetry,
  flush: OtlpExporter.Flusher.use((flusher) => flusher.flush),
  loggers: ServerLoggers,
})
```

A layer that adds no logger, such as `Otlp.layerFromConfig` with no logs exporter configured, provides none, so the
loggers your server installs itself stay in force either way. Install the same loggers in both places.

## A layer that fails or dies while building

The helper builds your layer once, when the server's layer builds. A build that fails or dies fails the server's
layer with that error or defect, so the server never serves. `McpStdio.launch` writes the failure to stderr and the
process exits non-zero. Under `McpGuard.run`, a later `beforeExit` resolves and reports the failed build once on
stderr. A retried build dies naming `McpTelemetry.make`.

`Otlp.layerFromConfig` dies on one `OTEL_*` value that does not parse: an endpoint that is not a URL, even with no
`OTEL_<SIGNAL>_EXPORTER` set, or a number variable such as `OTEL_BSP_SCHEDULE_DELAY` that is not a number. To keep
serving without export, recover in the layer you pass with core's `Layer.catchCause`. The fallback must still provide
`OtlpExporter.Flusher`, which your `flush` reads:

```ts
const Telemetry = Otlp.layerFromConfig({
  resource: { serviceName: "my-server", serviceVersion: VERSION },
}).pipe(
  Layer.provide(OtlpSerialization.layerJson),
  Layer.provide(FetchHttpClient.layer),
  Layer.catchCause((cause) =>
    Layer.merge(
      OtlpExporter.layerFlusher,
      Layer.effectDiscard(Effect.logWarning("telemetry is off: an OTEL_ variable did not parse", cause)),
    ),
  ),
)
```

The warning goes to stderr: the helper provides `LogToStderr` to the build. The kit has no option for this fallback,
because `Layer.catchCause` is the whole of it.

## The trace level

Put `Tracer.MinimumTraceLevel` in the layer you hand `McpTelemetry.make`, as the example does with `Info`. The helper's
`layer` provides everything the telemetry layer built, so the level reaches every handler. Leave it out to keep core's
`All`, which exports the kit's `Debug` detail spans too.

To read the level from an environment variable, put `TraceLevel.layerFromEnv("MY_TRACE_LEVEL")` from `@effected/kit`
there instead. It takes the spellings `CliRuntime.main` takes for `env.trace.envVar`, so a CLI and a server of one
application share one variable, and it warns once on stderr for a value that is not a level.

## Why one build, and why the helper

The guard needs a plain function, because the Effect runtime may be what crashed. A telemetry layer exposes its flush
only inside the context it was built in. Never build `Telemetry` twice, once in `Main` and once for the flush.
Each build makes its own exporter with its own queue, and the second one's flush drains nothing the server's spans
went to.

The helper builds the layer once, outside the server's launch, and shares that context with both. A hand-rolled
build there sends the exporter's log lines to stdout, which is why the top of this page says to use the helper.

What `beforeExit` does, beyond running your `flush`:

- **It never builds the layer.** Called before the server's layer builds, it does nothing, since no
  span can have reached the exporter. A build still running is awaited.
- **It never releases the layer.** The server keeps serving while the guard waits, and the process is about to exit.
- **It does nothing after a normal shutdown**, whose release already drained the exporter.
- **It never rejects.** A failed build, or a `flush` that fails or dies, still resolves it, and the failure is written
  once to stderr.
- **A call made while a flush is running shares that flush.**

Bind the result to a `const` at module level, and give it one server.

## The `beforeExit` contract

- It runs on every exit the guard makes, before `exit(1)`: a crash the policy exits on, and a startup failure after
  `load` has returned. A `load` that rejects has registered no hook, so nothing is flushed.
- A crash the policy only logs runs nothing.
- The guard waits for it to settle, or for 2 seconds, whichever comes first.
- A function that throws, rejects or never settles still exits. The guard writes one line to stderr:
  `<label>: beforeExit failed: …` or `<label>: beforeExit timed out after 2 seconds`.
- A second crash while it runs exits at once.
- The last registration wins.
- **The server keeps serving while it runs.** Keep it to a flush: never close resources, answer clients or write to
  stdout from it.

To test it end to end, start the built server with `injectCrash` at `"signal"` and an `unhandledRejection` the policy
exits on, make a tool call, then `yield* server.kill("SIGUSR2")` with `McpProcess` and read the call's span from an
`OtlpCollector` the server exports to. Turn off interval exports in the test so only the flush can ship it, and keep a
`SIGKILL` control that ships nothing ([spawned processes](../../effect-testing/references/spawned-processes.md)).

## Keeping the wire clean

The exporter posts over HTTP and writes nothing to stdout itself. When a collector is unreachable, it logs
`Disabling exporter for 60 seconds` through the context it was built in. Under `McpTelemetry.make`, that context routes
logs to stderr.

A logger you add must write to stderr too. Never install `Logger.consoleJson`, `Logger.consoleLogFmt` or
`Logger.consoleStructured`, which write through `console.log` whatever `LogToStderr` says.
