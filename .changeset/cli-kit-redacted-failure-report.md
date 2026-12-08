---
"@effected/cli-kit": minor
---

## Features

### A run span with `error.type`

`CliRuntime.main` now runs the program under one span, `effected.cli_kit.CliRuntime.main`, the parent of every span the program opens. A failed run ends it failed with `error.type` set to the failure's `_tag`, else its class name, else `_OTHER`; a plain object, whose class name `Object` names no type, is `_OTHER`. The message is never recorded. A bare `--help` and a `CliExit.set` code end the span as a success, and an interrupt sets no `error.type`. The span is left out of the failure report's span trail, which still names the program's own spans.

A trace therefore has one root per run, and a query that grouped on the program's own first span as the root must group on this one instead.

### Lazy telemetry

`MainOptions.telemetry` also accepts an effect that yields the layer, or `undefined` for none. It runs only when the layer is built, over the platform, so it reads `Config` from the run's provider and a dynamic `import()` inside it loads the exporter only for a run that asked for one. Its failure is reported as a failed layer build is.

```ts
import { CliRuntime } from "@effected/cli-kit"
import { Config, Effect, Option } from "effect"
import type { Layer } from "effect"

declare const program: Effect.Effect<void>
declare const platform: Layer.Layer<never>

// Loaded only when an endpoint is set:
const telemetry = Effect.gen(function* () {
  const endpoint = yield* Config.option(Config.String("OTEL_EXPORTER_OTLP_ENDPOINT"))
  if (Option.isNone(endpoint)) return undefined
  const { Telemetry } = yield* Effect.promise(() => import("./telemetry.js"))
  return Telemetry
})
CliRuntime.main(program, { platform, telemetry })
```

### Redacted failure report

* `CliRuntime.main` exports its failure report rebuilt from the redacted cause when its `telemetry` option is a `TelemetryRedaction.layer` from `@effected/kit`. The report is one line with no span trail, and the loggers the layer added get it instead of the error's own message. The CLI's own output keeps the full report, and every other logger gets it whole
