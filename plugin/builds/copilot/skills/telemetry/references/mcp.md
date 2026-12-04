# Telemetry in an MCP server

`@effected/mcp-kit` has no telemetry option. Your telemetry layer goes into the server's own layer, beneath
`McpStdio.layer`, so every handler fiber sees the tracer. How the process ends decides who flushes it:

| The process ends by | What flushes the exporter |
| :-- | :-- |
| stdin closing, SIGINT or SIGTERM | The server's scope closes and finalizes the telemetry layer, which drains the exporter |
| A guard exit under `McpGuard.run`: an uncaught exception or unhandled rejection the policy exits on, or a startup failure | Nothing, unless you pass `beforeExit`: a guard exit skips every finalizer |

`McpTelemetry.make` covers both rows with one build of your telemetry layer. Hand it the layer and a `flush` effect
you write with your exporter's flusher. It returns two things:

- `layer` goes into the server's layer. The server's scope releases it on a normal shutdown, which drains the exporter.
- `beforeExit`, a plain `() => Promise<void>`, goes to the guard. It runs your `flush` on the same build.

## The worked example

`server.ts`:

```ts
import { McpStdio, McpTelemetry, McpToolkit } from "@effected/mcp-kit"
import * as NodeStdio from "@effect/platform-node/NodeStdio"
import { Effect, Layer, Schema } from "effect"
import { Tool, Toolkit } from "effect/ai"
import { FetchHttpClient } from "effect/http"
import { Otlp, OtlpExporter, OtlpSerialization } from "effect/observability"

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

const Telemetry = Otlp.layerFromConfig({
  resource: { serviceName: "my-server", serviceVersion: "1.0.0" },
}).pipe(Layer.provide(OtlpSerialization.layerJson), Layer.provide(FetchHttpClient.layer))

// One build of the exporter, shared by the server and the guard's flush.
export const telemetry = McpTelemetry.make({
  layer: Telemetry,
  flush: OtlpExporter.Flusher.use((flusher) => flusher.flush),
})

const ServerLayer = McpStdio.layer({ name: "my-server", version: "1.0.0", registrations: ToolsLayer })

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

## Why one build, and why the helper

The guard needs a plain function, because the Effect runtime may be what crashed, while a telemetry layer exposes its
flush only inside the context it was built in. Never build `Telemetry` twice, once in `Main` and once for the flush.
Each build makes its own exporter with its own queue, and the second one's flush drains nothing the server's spans
went to.

The helper builds the layer once, outside the server's launch, and shares that context with both. Building it there
is also why a hand-rolled version goes wrong: see [keeping the wire clean](#keeping-the-wire-clean).

What `beforeExit` does, beyond running your `flush`:

- **It never builds the layer.** Before the server's layer starts building, no span can have reached it, so it does
  nothing. A build still running is awaited.
- **It never releases the layer.** The server keeps serving while the guard waits, and the process is about to exit.
- **It does nothing after a normal shutdown**, whose release already drained the exporter.
- **It never rejects.** A failed build, or a `flush` that fails or dies, still resolves it, and the failure is written
  once to stderr.
- **A call made while a flush is running shares that flush.**

Bind the result to a `const` at module level, and give it one server.

## The `beforeExit` contract

- It runs on every exit the guard makes, before `exit(1)`: a crash the policy exits on, and a startup failure.
- A crash the policy only logs runs nothing.
- The guard waits for it to settle, or for 2 seconds, whichever comes first.
- A function that throws, rejects or never settles still exits. The guard writes one line to stderr:
  `<label>: beforeExit failed: …` or `<label>: beforeExit timed out after 2 seconds`.
- A second crash while it runs exits at once.
- The last registration wins.
- **The server keeps serving while it runs.** Keep it to a flush: never close resources, answer clients or write to
  stdout from it.

## Keeping the wire clean

Stdout is the JSON-RPC wire. The exporter posts over HTTP and writes nothing to stdout itself. When a collector is
unreachable, it logs `Disabling exporter for 60 seconds` through the context it was built in:

- **Inside `Main`, under `McpStdio.launch`, that context already routes logs to stderr.** A layer you pass to
  `Layer.provide` directly needs nothing more.
- **Built once for sharing, it runs outside the launch.** Without `References.LogToStderr`, that warning lands on
  stdout, and the client reads a malformed frame. Nothing in the types catches the omission. `McpTelemetry.make`
  provides it to the build, the flush and the release, so use the helper rather than a `ManagedRuntime` of your own.

A logger you add must write to stderr too. Never install `Logger.consoleJson`, `Logger.consoleLogFmt` or
`Logger.consoleStructured`, which write through `console.log` whatever `LogToStderr` says.
