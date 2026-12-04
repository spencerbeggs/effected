# Telemetry in a GitHub Action

`Action.run` from `@effected/github-actions` takes your telemetry layer in its `layer` option, beside any other
services the program needs. It has no separate telemetry option.

## The worked example

```ts
import { Action, ActionOutputs } from "@effected/github-actions"
import { Effect, Layer, Tracer } from "effect"
import { Otlp, OtlpSerialization } from "effect/observability"

// Your action's own version, from your build.
const VERSION = "1.0.0"

const program = Effect.gen(function* () {
  const outputs = yield* ActionOutputs
  yield* outputs.set("result", "done")
}).pipe(Effect.withSpan("MyAction.run"))

// The HttpClient comes from the action's own runtime, so only the serialization is provided here.
const Telemetry = Layer.mergeAll(
  Otlp.layerFromConfig({
    resource: { serviceName: "my-action", serviceVersion: VERSION },
  }).pipe(Layer.provide(OtlpSerialization.layerJson)),
  Layer.succeed(Tracer.MinimumTraceLevel, "Info"),
)

await Action.run(program, { layer: Telemetry })
```

Merge it with the action's other layers: `{ layer: Layer.mergeAll(Telemetry, ActionCache.layer) }`.

The workflow turns export on through the step's environment:

```yaml
- uses: my-org/my-action@v1
  env:
    OTEL_EXPORTER_OTLP_ENDPOINT: ${{ vars.OTEL_ENDPOINT }}
    OTEL_EXPORTER_OTLP_HEADERS: ${{ secrets.OTEL_HEADERS }}
    OTEL_TRACES_EXPORTER: otlp
```

With no endpoint, `Otlp.layerFromConfig` installs no exporter and the action makes no call to a collector.

A vendor collector's key goes in the `OTEL_HEADERS` secret as `name=value` pairs separated by commas, such as
`x-api-key=…`. Core percent-decodes each value and trims nothing. Write a comma in a value as `%2C` and a `%` as `%25`.
Put no space after a separating comma. Never put it in the action's code or in a workflow file.

## What `Action.run` does with the layer

- **The layer may require anything the action's runtime provides**, the `HttpClient` included. The exporter needs
  only the serialization from you.
- **The layer cannot fail to build.** Its error type is `never`. `Otlp.layerFromConfig` fits, because a bad setting
  in it is a defect, which `Action.run` reports like any action failure.
- **The layer is released after the program's spans end and its failure is reported**: the `::error::` line and the
  exit code. It is released before the returned promise resolves, and its finalizers receive the run's exit.
- **A release that fails does not fail the run.** The step prints one `::warning::` line,
  `Releasing the run layer failed: …`, and the exit code stays what the program made it.
- **An unreachable collector does not fail the run.** Each signal's exporter that fails shows a
  `::warning::Disabling exporter for 60 seconds` annotation. It shows another each time it fails again after those 60
  seconds. The exit code stays the program's. At the end, the final flush can hold the step for up to its
  `shutdownTimeout`, 3 seconds by default.
- **A logger the layer adds must merge with the action's.** The workflow-command logger renders `::debug::` and
  `::warning::` lines. Core's OTLP logger merges by default. A logger that replaces it loses that rendering.

## The trace level

`Action.run` sets no trace level. Provide `Tracer.MinimumTraceLevel` in the same layer, as the example does with
`Info`. Leave it out to keep core's `All`, which exports the kit's `Debug` detail spans too.

The step-debug switch (`RUNNER_DEBUG=1`) lowers the log level, not the trace level.

## Configuration in an action

`Action.run` installs a config provider that reads a name as an input first, then from the environment. An action
declares no `OTEL_*` input, so an `OTEL_*` read falls through to the step's `env:` value. Set the variables there.
