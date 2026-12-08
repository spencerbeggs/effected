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
- **One malformed `OTEL_*` value kills the run.** `Otlp.layerFromConfig` turns a config value that does not parse into a
  defect when the layer builds: an endpoint that is not a URL, even with no `OTEL_<SIGNAL>_EXPORTER` set, or a number
  variable such as `OTEL_BSP_SCHEDULE_DELAY` that is not a number. The run then prints a defect report and the program
  never runs. To run without export instead, recover in the layer, as [below](#a-bad-otel-value).
- **The layer is released after the program ends and its failure is reported**, and before `main`'s effect completes.
  Every span the program opened, a failing one included, has ended by then. The release drains the exporter for up to
  its `shutdownTimeout`, 3 seconds by default.
- **A failure while releasing it changes nothing.** `main` logs it at `Debug` and keeps the run's output and exit code.
- **The layer sits inside the CLI's logger.** Core's OTLP logger merges with it by default, so a run logs to both.
- **An unreachable collector does not fail the run.** Each signal's exporter that fails writes a line to stderr,
  `Disabling exporter for 60 seconds`. It writes another each time it fails again after those 60 seconds. The exit code stays the program's. At exit, the final flush can hold the
  process for up to its `shutdownTimeout`, 3 seconds by default.

## The run span

`main` runs the program under one span, `effected.cli_kit.CliRuntime.main`, the parent of every span the program
opens:

- **A failure ends it failed with `error.type` set**, so a dashboard counts failures by kind with no root span of your
  own. The value is the failure's `_tag`, else its class name (`TypeError`), else `_OTHER`, a plain object's
  included. It is never the message.
- **A usage error sets `error.type` to `ShowHelp`.** A bare `--help`, which exits 0, ends the span as a success.
- **An exit through `CliExit.set(code)` ends it as a success**, because the program succeeded. An interrupt sets no
  `error.type`.
- **`env.trace` applies to it.** At a level above `Info` the span is unsampled, and so is every span beneath it.
- **The failure report's span trail leaves it out.** The trail names the spans the program itself opened.

A root span you open yourself, as the example does with `MyTool.run`, does appear in that trail: a failure reports
`in: MyTool.run › …`, because the span is defined in your own files. That is the program's own span, kept by the
default `spans: "app"`. Leave it out if the trail reads better without it, or pass `env.spans: "off"` to drop the
trail.

## Loading the exporter only when it is asked for

`telemetry` also takes an effect that answers the layer, or `undefined` for none. `main` runs it only where it would
build the layer, over the platform, so it reads `Config` from the run's provider. A dynamic `import()` inside it keeps
`effect/observability` out of a run that has no endpoint:

```ts
import { Config, Effect, Option } from "effect"

// telemetry.ts holds the `Telemetry` layer from the worked example.
const telemetry = Effect.gen(function* () {
  const endpoint = yield* Config.option(Config.String("OTEL_EXPORTER_OTLP_ENDPOINT"))
  if (Option.isNone(endpoint)) return undefined
  const { Telemetry } = yield* Effect.promise(() => import("./telemetry.js"))
  return Telemetry
})

CliRuntime.main(program, { platform, telemetry })
```

A failure of the effect is reported as a failed build is, and the program does not run.

## A bad OTEL value

Recover in the layer you pass, with core's `Layer.catchCause`, to warn and run without export:

```ts
const Telemetry = Otlp.layerFromConfig({
  resource: { serviceName: "mytool", serviceVersion: VERSION },
}).pipe(
  Layer.provide(OtlpSerialization.layerJson),
  Layer.catchCause((cause) =>
    Layer.effectDiscard(Effect.logWarning("telemetry is off: an OTEL_ variable did not parse", cause)),
  ),
)
```

The warning goes through the CLI's logger, on stderr. A layer that also needs `OtlpExporter.Flusher` falls back to
`Layer.merge(OtlpExporter.layerFlusher, …)` instead, as a server's does ([mcp.md](mcp.md)).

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
