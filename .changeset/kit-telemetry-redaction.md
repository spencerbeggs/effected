---
"@effected/kit": minor
---

## Features

### `TelemetryRedaction`

Core's OTLP tracer exports a failed span's error message as its status message and as an `exception` event, with the stack trace. Core's OTLP logger exports the same for a log line that carries a cause. Those messages often name an absolute path, such as a config file or a repository root, and a stack trace names the install location. `TelemetryRedaction.layer` wraps the telemetry layer you hand a carrier and rewrites each error before an exporter reads it. By default it exports the error's name alone.

```ts
import { CliRuntime } from "@effected/cli-kit"
import { TelemetryRedaction } from "@effected/kit"
import type { Effect, Layer } from "effect"

declare const program: Effect.Effect<void>
declare const platform: Layer.Layer<never>
// The application's exporter: core's `Otlp.layerFromConfig` over an `HttpClient`, say.
declare const exporter: Layer.Layer<never>

CliRuntime.main(program, { platform, telemetry: TelemetryRedaction.layer(exporter) })
```

Pass `{ failure }` to rewrite the name, message and stack yourself. The redactor runs once per error, and one that throws exports the name alone.

* A successful span, an interrupted one, and everything else the tracer reads (names, parents, attributes, events, links, timing, sampling) pass through untouched
* Only the loggers the layer adds are rewritten: the carrier's own logger keeps the full cause
* A log line's own message is not rewritten, so log a cause as its own argument (`Effect.logError("text", cause)`), never inside the message
* `TelemetryRedaction.tracer` wraps a tracer instead of a layer, `TelemetryRedaction.cause` rewrites a cause the way the exporting loggers see it, and `TelemetryRedaction.nameOnly` is the default redactor
* `TelemetryRedaction.current` reads the redactor in force, and `TelemetryRedaction.exportAs` sets what the layer's loggers export for a log line in place of its own message: for a carrier that logs a report built from a failure
* The `TelemetryFailure`, `TelemetryFailureReplacement`, `TelemetryRedactionOptions` and `TelemetryRedactor` types are exported
