---
"@effected/kit": minor
---

## Features

### `ProcessTelemetry`: one telemetry build for any stdio server and its crash guard

`ProcessTelemetry.make({ layer, flush })` shares one build of an application's telemetry layer between a server's program and `ProcessGuard`'s crash flush. Provide its `layer` beneath everything that emits spans, and pass its `beforeExit` to `guard.useBeforeExit`. A Language Server on `@effected/lsp`, or any server under `ProcessGuard.run`, now gets what an MCP server had through `McpTelemetry`:

* The exporter is built once, so the crash flush drains the exporter the server's spans went to
* The exporter's own logs go to stderr during build, flush and release, never onto the protocol's stdout
* `beforeExit` never builds the layer, never releases it and never rejects
* A second build of the layer dies with a defect naming `make`

```ts
const telemetry = ProcessTelemetry.make({ layer: Telemetry, flush })

await ProcessGuard.run({
  label: "my-lsp",
  host: process,
  load: async (guard) => {
    guard.useBeforeExit(telemetry.beforeExit)
    NodeRuntime.runMain(LspStdio.launch(serve.pipe(Effect.provide(telemetry.layer))), {
      teardown: LspStdio.teardown(process),
    })
    guard.markConnected()
  },
})
```

### `TraceLevel`: the trace level from an environment variable, for every entry point

`TraceLevel.layerFromEnv("MY_TRACE_LEVEL")` sets `Tracer.MinimumTraceLevel` from the variable, so an MCP server and a Language Server read the same variable a CLI reads through `CliRuntime.main`'s `env.trace.envVar`, with the same meaning.

* Accepted spellings, in any case: `all`, `trace`, `debug`, `info`, `warn` or `warning`, `error`, `fatal`, `none`
* Unset or empty leaves the ambient level
* A value that is not a level is ignored, with one warning on stderr
* `TraceLevel.parse`, `TraceLevel.spellings` and `TraceLevel.read` expose the pieces
