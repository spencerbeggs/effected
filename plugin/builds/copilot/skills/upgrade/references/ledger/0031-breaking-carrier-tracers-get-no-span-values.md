---
id: "0031"
title: "kit carriers: a tracer gets no span value and no live error"
kind: breaking
shows: behavioural
applies:
  "@effected/kit": ">=0.26.0"
  "@effected/cli-kit": ">=0.45.0"
  "@effected/mcp-kit": ">=0.27.0"
  "@effected/github-actions": ">=0.47.0"
detect: ["TelemetryRedaction", "SpanCapture\\.layer", "ProcessTelemetry", "telemetry:", "ActionLogger\\.command"]
exclude: ["*.md"]
closes: ["#1818"]
changesets: ["kit-telemetry-without-values", "cli-kit-telemetry-without-values", "mcp-kit-telemetry-without-values", "github-actions-span-values-and-command-errors"]
---

A tracer in the layer handed to `ProcessTelemetry.make`, `CliRuntime.main` or `Action.run` no longer sees what a span produced. Only tests and custom tracers show the difference; OTLP output is the same.

- A successful span ends with no value. A failed span carries one plain record per error with `name`, `message`, `stack` and a `reason` tag, in place of the live error. Find every custom tracer or span processor that reads `exit.value`, or uses `instanceof`, `_tag` or a custom field on a span's error, and rewrite it to read those four fields. An interrupt-only exit is unchanged.
- A test that passes `SpanCapture.layer` as a carrier's telemetry sees the stripped exits. Capture with `SpanCapture.run` around the effect where the test needs the value or the error itself.
- `TelemetryRedaction.layer` and `.tracer` also drop success values now, and keep the `effect.error.reason` attribute. A carrier leaves such a tracer alone, so your redactor still receives the live error, once.
- A tracer you install without a carrier, or in another layer of one, still sees everything. Wrap its layer in `TelemetryRedaction.withoutValues`.
- `ActionLogger.command`: a failure's `PlatformError` shows the `display` text when you passed one, otherwise the logged command line, and its `cause` is a plain `Error` with the program and the errno `code`. Remove any read of `spawnargs`, `path` or `syscall` from that cause.
