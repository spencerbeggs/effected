---
"@effected/cli-kit": minor
---

## Breaking Changes

### `CliRuntime.main` no longer hands its tracer live values

The tracer of the `telemetry` layer passed to `CliRuntime.main` now receives a stripped exit for every span. A success carries no value. A failure carries, in place of each error, a plain record of its name, message, stack trace and `reason` tag. An exit that is only an interruption is unchanged.

**Migration:** a tracer wired this way can no longer use `instanceof`, `_tag` or custom fields on a span's error, or read a success value. Read the name, message or `reason` tag instead. A test that passes `SpanCapture.layer` as `telemetry` sees the stripped exits. To redact the remaining text too, wrap the layer in `TelemetryRedaction.layer` from `@effected/kit`.
