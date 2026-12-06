# Telemetry in a CLI

`CliRuntime.main` from `@effected/cli-kit` takes your telemetry layer as its `telemetry` option. Nothing is installed
by default, so no span leaves the process until you pass one.

## The worked example

```ts
import { CliAudience, CliRuntime } from "@effected/cli-kit"
import * as NodeRuntime from "@effect/platform-node/NodeRuntime"
import * as NodeServices from "@effect/platform-node/NodeServices"
import { Effect, Layer } from "effect"
import { Command } from "effect/cli"
import { FetchHttpClient } from "effect/http"
import { Otlp, OtlpSerialization } from "effect/observability"

// Your own command tree, and your tool's version from your build.
declare const root: Command.Command<"mytool", Record<string, never>>
declare const VERSION: string

// Exports only when OTEL_EXPORTER_OTLP_ENDPOINT and OTEL_<SIGNAL>_EXPORTER=otlp are set.
// With neither set it installs no exporter, and the CLI makes no network call.
const Telemetry = Otlp.layerFromConfig({
  resource: { serviceName: "mytool", serviceVersion: VERSION },
}).pipe(Layer.provide(OtlpSerialization.layerJson))

export const main = (): void => {
  const cli = root.pipe(Command.withSharedFlags(CliAudience.flags()))
  NodeRuntime.runMain(
    CliRuntime.main(
      CliAudience.run(cli, { version: VERSION }).pipe(Effect.withSpan("MyTool.run")),
      {
        // The exporter's HttpClient comes from the platform.
        platform: Layer.mergeAll(NodeServices.layer, FetchHttpClient.layer),
        telemetry: Telemetry,
        env: {
          audienceEnvVar: "MYTOOL_AUDIENCE",
          log: { envVar: "MYTOOL_LOG_LEVEL", argv: process.argv.slice(2) },
          trace: { envVar: "MYTOOL_TRACE_LEVEL" },
        },
      },
    ),
  )
}
```

A user turns export on for one run with the standard variables:

```sh
OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318 OTEL_TRACES_EXPORTER=otlp mytool build
```

## What `main` does with the layer

- **The layer is built over `platform`.** Whatever it needs, the platform provides: here the exporter's `HttpClient`.
  The types fail when the platform lacks it. `main` builds the platform once and shares that build with the program.
- **The layer is built before the program.** A failure to build it is reported like a program failure, with the same
  rendering and exit codes. The program does not run.
- **The layer is released after the program ends and its failure is reported**, and before `main`'s effect completes.
  Every span the program opened, a failing one included, has ended by then. The release drains the exporter for up to
  its `shutdownTimeout`, 3 seconds by default.
- **A failure while releasing it changes nothing.** `main` logs it at `Debug` and keeps the run's output and exit code.
- **The layer sits inside the CLI's logger.** Core's OTLP logger merges with it by default, so a run logs to both.
- **An unreachable collector does not fail the run.** Each signal's exporter that fails writes a line to stderr,
  `Disabling exporter for 60 seconds`. It writes another each time it fails again after those 60 seconds. The exit code stays the program's. At exit, the final flush can hold the
  process for up to its `shutdownTimeout`, 3 seconds by default.

## The trace level

`env.trace` sets `Tracer.MinimumTraceLevel` for the program:

- `trace.level` sets a fixed level.
- `trace.envVar` names a variable that sets it at run time. It takes the log level's spellings: `all`, `trace`,
  `debug`, `info`, `warn` or `warning`, `error`, `fatal` and `none`, in any case.
- `trace.level` beats `trace.envVar`, which is then not read.
- Unset or empty, the ambient level stays, which is core's `All` unless your telemetry layer sets another.
- A value that is not a level is ignored with one warning.
- A level from `env.trace` beats a level the telemetry layer sets.
- The same variable means the same in a server of the same application: `TraceLevel.layerFromEnv` from
  `@effected/kit` reads it with these spellings and this rule ([mcp.md](mcp.md), [lsp.md](lsp.md)).

`MYTOOL_TRACE_LEVEL=info` drops the kit's `Debug` detail spans from the export. A span below the level is still
created. It and its children are unsampled, and the exporter leaves them out.

## Exiting

A program that calls `process.exit` ends the process before `main` releases the layer, so the buffered spans are
lost. Exit non-zero with `CliExit.set(code)` and succeed, or fail with a typed error that `main`'s exit codes map.
