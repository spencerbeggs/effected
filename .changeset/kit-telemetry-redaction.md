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
* Only the loggers the layer adds are rewritten: the carrier's own logger keeps the full cause. A layer that adds no logger provides none. Core's `Logger.tracerLogger` writes a line logged inside a span onto that span as an event with the cause printed into `effect.cause`; the tracer rewrites that attribute through the redactor, so the event is exported redacted wherever the logger is installed. A logger of your own that writes the cause under another attribute is not recognised
* A log line's own message is not rewritten, so log a cause as its own argument (`Effect.logError("text", cause)`), never inside the message
* `TelemetryRedaction.tracer` wraps a tracer instead of a layer, `TelemetryRedaction.cause` rewrites a cause the way the exporting loggers see it, and `TelemetryRedaction.nameOnly` is the default redactor
* `TelemetryRedaction.current` reads the redactor in force, and `TelemetryRedaction.exportAs` sets what the layer's loggers export for a log line in place of its own message: for a carrier that logs a report built from a failure
* The `TelemetryFailure`, `TelemetryFailureReplacement`, `TelemetryRedactionOptions` and `TelemetryRedactor` types are exported

### `loggers` on `ProcessTelemetryOptions`

`ProcessTelemetry.make` builds the telemetry layer on a runtime of its own, outside the server's program. A logger that layer adds by merging with the installed ones, as core's OTLP logger does by default, therefore merges with Effect's default loggers and never the server's. Provided to the program, that set replaces the server's own: a server that installs `Logger.layer([Logger.consolePretty()])` loses its logger once `OTEL_LOGS_EXPORTER=otlp` is set, and the tracer logger turns each line logged inside a span into a span event.

Pass the server's loggers as `loggers` and the layer's set is those loggers plus the ones it adds. Omitted, the layer builds over Effect's default loggers as before, and a layer that adds no logger leaves the server's set in force either way.

## Documentation

* `ProcessTelemetry.layer` documents that a build failure fails the server's start, and that core's `Otlp.layerFromConfig` dies when an `OTEL_*` value does not parse. To serve without export instead, recover in the layer you pass with `Layer.catchCause`, falling back to `OtlpExporter.layerFlusher`
