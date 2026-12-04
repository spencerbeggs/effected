# Telemetry in an MCP server

`@effected/mcp-kit` has no telemetry option. Your telemetry layer goes into the server's own layer, beneath
`McpStdio.layer`, so every handler fiber sees the tracer. How the process ends decides who flushes it:

| The process ends by | What flushes the exporter |
| :-- | :-- |
| stdin closing, SIGINT or SIGTERM | The server's scope closes and finalizes the telemetry layer, which drains the exporter |
| A guard exit under `McpGuard.run`: an uncaught exception or unhandled rejection the policy exits on, or a startup failure | Nothing, unless you pass `beforeExit`: a guard exit skips every finalizer |

## The worked example

The server module builds the exporter once, in a `ManagedRuntime`, and shares that one build two ways:

- The server's layer takes the runtime's context, which holds the tracer, the OTLP logger and the flusher.
- `flush`, a plain `() => Promise<void>`, runs the flusher on that runtime for the guard.

There is one exporter and one tracer. The server's scope disposes the runtime on a normal shutdown, which drains the
exporter as a finalizer would.

`server.ts`:

```ts
import { McpStdio, McpToolkit } from "@effected/mcp-kit"
import * as NodeStdio from "@effect/platform-node/NodeStdio"
import { Effect, Layer, ManagedRuntime, References, Schema } from "effect"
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
}).pipe(
  Layer.provide(OtlpSerialization.layerJson),
  Layer.provide(FetchHttpClient.layer),
  // The runtime builds outside McpStdio.launch: route the exporter's own warnings to stderr, off the wire.
  Layer.provide(Layer.succeed(References.LogToStderr, true)),
)

// One build of the exporter, owned by this runtime.
const telemetry = ManagedRuntime.make(Telemetry)

// The server shares that build: the context carries the tracer, the logger and the flusher.
// The server's scope disposes the runtime on a normal shutdown, which drains the exporter.
const SharedTelemetry = Layer.effectContext(
  Effect.acquireRelease(telemetry.contextEffect, () => telemetry.disposeEffect),
)

const ServerLayer = McpStdio.layer({ name: "my-server", version: "1.0.0", registrations: ToolsLayer })

export const Main = ServerLayer.pipe(Layer.provide(NodeStdio.layer), Layer.provide(SharedTelemetry))

// For McpGuard's beforeExit: drain what the exporter holds. The guard bounds it at 2 seconds.
export const flush = (): Promise<void> =>
  telemetry.runPromise(OtlpExporter.Flusher.use((flusher) => flusher.flush))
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
    const { Main, flush } = await import("./server.js")
    return { layer: Main, runMain: NodeRuntime.runMain, beforeExit: flush }
  },
})
```

A server launched without the guard, with `NodeRuntime.runMain(McpStdio.launch(Main), { teardown: McpStdio.teardown })`,
needs no `flush`. There, `Layer.provide(Telemetry)` in place of the `ManagedRuntime` is enough.

## Why the runtime, and not a second layer

Never build `Telemetry` twice, once in `Main` and once for `flush`. Each build makes its own exporter with its own
queue, and the second one's flush drains nothing the server's spans went to. `Layer.effectContext` over
`telemetry.contextEffect` hands the server the context the runtime already built, so the server and `flush` talk to
the same exporter.

`flush` builds the runtime when nothing built it yet, as when `load` fails before the server's layer builds. That
build exports nothing, and the guard's 2-second bound still holds.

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

- **Inside `Main`, under `McpStdio.launch`, that context already routes logs to stderr.** Nothing more is needed.
- **In a `ManagedRuntime`, it is built outside the launch.** Without `References.LogToStderr` provided to the
  telemetry layer, as in the example, that warning lands on stdout, and the client reads a malformed frame.

A logger you add must write to stderr too. Never install `Logger.consoleJson`, `Logger.consoleLogFmt` or
`Logger.consoleStructured`, which write through `console.log` whatever `LogToStderr` says.
