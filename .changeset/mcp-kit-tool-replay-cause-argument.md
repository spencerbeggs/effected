---
"@effected/mcp-kit": minor
---

## Features

### `loggers` on `McpTelemetryOptions`

`McpTelemetry.make` builds the telemetry layer outside the server's launch, so a logger that layer adds by merging with the installed ones (core's OTLP logger does) merges with Effect's default loggers, never the server's. Provided beneath `McpStdio.layer`, that set replaces a logger the server installs below it: with `OTEL_LOGS_EXPORTER=otlp` set, the server's own stderr logger is gone, and the tracer logger turns each line logged inside a span into a span event.

Pass the server's loggers as `loggers` and the layer's set is those loggers plus the ones it adds. Every logger must write to stderr: stdout is the wire. Omitted, nothing changes.

## Bug Fixes

* `ToolReplay` logs a failed lookup or store with the cause as the log call's own cause argument and the tool name as a log annotation, instead of nesting both inside the message, so a `TelemetryRedaction` layer's redaction reaches the cause

## Documentation

* `McpTelemetry.layer` documents that a build failure stops the server before it serves and that `McpStdio.launch` reports it on stderr. Core's `Otlp.layerFromConfig` dies when an `OTEL_*` value does not parse: to serve without export instead, recover in the layer you pass with `Layer.catchCause`, falling back to `OtlpExporter.layerFlusher`
