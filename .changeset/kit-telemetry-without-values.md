---
"@effected/kit": minor
---

## Breaking Changes

### A carrier's tracer no longer receives live values

`ProcessTelemetry.make` now strips the exit each span ends with before your tracer sees it, for every span, whichever library opened it. A success carries no value. A failure carries, in place of each error, a plain record of its name, message, stack trace and `reason` tag. An exit that is only an interruption is unchanged, and so is what core's OTLP exporter sends.

A span ends with its effect's exit, so a tracer that recorded exits could keep a token, a file's text, or the request headers of a failed HTTP call.

**Migration:** a tracer wired through a carrier can no longer use `instanceof`, `_tag` or custom fields on a span's error, or read a success value. Read the name, message or `reason` tag instead. A test that passes `SpanCapture.layer` as a carrier's telemetry sees the stripped exits.

### `TelemetryRedaction` drops success values

A successful span that passes through `TelemetryRedaction.layer` or `TelemetryRedaction.tracer` now ends with no value.

**Migration:** code that read a span's result from such a tracer must record it as an attribute where the span is opened.

## Features

- `TelemetryRedaction.withoutValues(layer)` applies the same stripping to a tracer you install without a carrier. A tracer that `TelemetryRedaction` already wraps is left alone, so your redactor still reads the program's own error

## Bug Fixes

- `TelemetryRedaction.layer` and `TelemetryRedaction.tracer` now keep the tag of an error's `reason`, so core's exporters still send `effect.error.reason`
