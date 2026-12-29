---
name: telemetry
description: >-
  Use when adding OpenTelemetry or OTLP export to an application on the @effected kit: wiring an exporter into a CLI,
  an MCP server, a Language Server or a GitHub Action, flushing traces before exit, quieter traces, or which spans and metrics the kit
  emits for dashboards and alerts.
---

# Telemetry for an application on the kit

The kit's libraries emit spans and a small set of metrics through Effect core's ambient tracer and metric registry.
They never install a tracer or an exporter. Your application decides whether any of it leaves the process: it owns
the tracer, the exporter, sampling and the trace level.

The exporter is core's `effect/observability`: `Otlp.layerFromConfig`, `Otlp.layerJson`, `Otlp.layerProtobuf` and
`Otlp.layer`. They ship in `effect`, so you add no dependency. Each needs an `HttpClient`. Every one of them provides
`OtlpExporter.Flusher`, which drains all three signals at once.

## Where the layer goes

Each carrier that starts a process takes your telemetry layer in one place:

- A CLI and an action release it after the failure report, before the process ends.
- An MCP server and a Language Server release it when the server's scope closes.
- The release is the exporter's final flush.

| Carrier | Where the layer goes | Page |
| :-- | :-- | :-- |
| `@effected/cli-kit` | `CliRuntime.main(program, { telemetry })`: a layer, or an effect that answers one, for an exporter loaded only when asked for | [cli.md](references/cli.md) |
| `@effected/mcp-kit` | `McpTelemetry.make({ layer, flush })`: its `layer` under the server, its `beforeExit` to `McpGuard.run` | [mcp.md](references/mcp.md) |
| `@effected/lsp` | `ProcessTelemetry.make({ layer, flush })` from `@effected/kit`: its `layer` into the program under `LspStdio.launch`, its `beforeExit` to `guard.useBeforeExit` under `ProcessGuard.run` | [lsp.md](references/lsp.md) |
| `@effected/github-actions` | `Action.run(program, { layer })` | [actions.md](references/actions.md) |

`@effected/app` starts no process and takes no telemetry layer. `@effected/kit` starts none either: its
`ProcessTelemetry` is the helper for a server you launch yourself, and its `TraceLevel.layerFromEnv` reads a trace
level from an environment variable for any entry point.

## Rules

- **Install the tracer and the exporter at the carrier, and nowhere else.** A library module never imports
  `effect/observability` or `@opentelemetry/*`. Binding a library to one backend binds every consumer to it.
- **Export only when an endpoint is configured.** Use `Otlp.layerFromConfig`. It reads the standard `OTEL_*` variables
  through `Config`, and with no endpoint it installs a flusher and no exporter. A CLI then makes no network call.
- **`Otlp.layerFromConfig` needs two variables per signal:** an endpoint (`OTEL_EXPORTER_OTLP_ENDPOINT`), and
  `OTEL_TRACES_EXPORTER`, `OTEL_METRICS_EXPORTER` or `OTEL_LOGS_EXPORTER` set to `otlp`. The exporter variables have no
  default, so an endpoint alone exports nothing, and the layer reports no error.
- **Put a vendor collector's key in `OTEL_EXPORTER_OTLP_HEADERS`, never in code.** `Otlp.layerFromConfig` reads it,
  and the per-signal `OTEL_EXPORTER_OTLP_TRACES_HEADERS` form, as `name=value` pairs separated by commas. Core percent-decodes
  each value and trims nothing. Write a comma in a value as `%2C` and a `%` as `%25`. Put no space after a separating
  comma.
- **Wire a stdio server's telemetry through `McpTelemetry.make` (MCP) or `ProcessTelemetry.make` (a Language Server,
  or any server under `ProcessGuard`).** Stdout is the wire. The helper keeps the exporter's own logs on stderr, and
  it gives the crash guard a flush of the same exporter.
- **Pass `resource.serviceName` in code.** With neither it nor `OTEL_SERVICE_NAME` set, building the exporter dies.
- **Keep the carrier's logger.** Core's OTLP logger merges with the loggers already installed. Never pass
  `loggerMergeWithExisting: false`, which replaces the CLI's, the MCP server's or the action's own logger. In a stdio
  server, `McpTelemetry.make` and `ProcessTelemetry.make` build the layer on a runtime of their own, where the installed
  loggers are Effect's defaults: pass the server's own as their `loggers` option.
- **Decide what a malformed `OTEL_*` value does.** `Otlp.layerFromConfig` dies when one does not parse, which fails
  the run or keeps the server from starting. Recover with `Layer.catchCause` to run without export: each carrier page
  shows how.
- **End the process through the carrier.** A `process.exit` inside the program skips the release, and the buffered
  spans are lost. In a CLI, exit non-zero with `CliExit.set(code)` and succeed.

## Practices

- Name your own spans `Module.operation`, without the `effected.` prefix. [Reading](references/reading.md) has the
  naming rules.
- Set the resource attributes (service name, version, environment) in the application, never in a library, which
  cannot know them.
- Leave the trace level at `All` in development, and raise it to `Info` in production if the trace is noisy. Each
  carrier page says where the level goes. Give every entry point of one application the same trace-level variable.
- Sample at the collector, or with `OTEL_TRACES_SAMPLER` and `OTEL_TRACES_SAMPLER_ARG`, never by deleting spans. A
  missing span reads as work that never ran.
- Never record content, tokens or filesystem paths in your own attributes. The kit records none, and an exporter ships
  every attribute off the machine.
- A successful span's exit holds the value its effect produced, and a failed span's exit holds the live error. The
  kit's own spans end without their success value; yours do so when you seal them. Core's OTLP exporter sends no value. A tracer in the
  layer you hand a carrier receives neither: a success ends with no value, and a failure with each error's name,
  message, stack and reason tag in place of the error. Before you install a tracer or a bridge that records results
  without a carrier, or in another layer, wrap its layer in `TelemetryRedaction.withoutValues` from `@effected/kit` and
  read [what a span's exit holds](references/reading.md#what-a-spans-exit-holds).
- A failed span exports its error's message as its status message, and the message and stack trace again as an
  `exception` event; a log line that carries a cause exports them too. Both often name an absolute path. Wrap the
  layer you hand the carrier in `TelemetryRedaction.layer` from `@effected/kit` to export each error's name alone, or
  pass `{ failure }` to rewrite the message and stack yourself. A CLI's failure report is exported rebuilt from the
  redacted error, and the CLI's own output keeps it whole. A cause logged inside a span, which core's
  `tracerLogger` writes onto the span as an event, is exported redacted too. Any other log line's own message is not
  rewritten, so log a cause as its own argument (`Effect.logError("text", cause)`), never inside the message. A CLI
  on `@effected/cli-kit` still prints the reason on stderr, as `text: reason`.
- No kit span receives a child's output. Every span over a subprocess ends with an empty token for its value and, on
  failure, a stand-in error without the output: `effected.commands.*`, `effected.git.Git.*` and the git fixtures, the
  `github-actions` installer, cache and artifact spans, `LspProbe.initialize`, `npm`'s `Manifest.resolve`,
  `package-json`'s `Package.resolve`, `Bundler.build`, and the `workspaces` spans over a hook replay or a git read. The
  kit's errors keep a child's output off `message` too, on a field such as `stderr`, and render its tail with
  `messageWithOutput()`. A span of your own that returns the output, or that encloses a kit call and can see its
  error, hands it to your exporter: a veil protects only the span that applies it. `OutputVeil` from
  `@effected/commands` ends a span of yours with a stand-in while the caller keeps the real value and error; pass
  `OutputVeil.commandStandIn`, `Git.standIn` or `CatalogResolver.standIn` as the stand-in.
- Seal every span that can end with data, as the kit does: put `SpanSeal.seal` from `@effected/telemetry` last inside the
  span, `Effect.fn("Module.operation")(body, SpanSeal.seal)`. The caller gets the value, and a failure still reaches the
  exporter.
- A log line emitted inside a span is an event of that span, so it reaches your exporter: never put a child's output
  in an `Effect.log*` line emitted inside a span, `messageWithOutput()` included. The kit's own lines hold none (`@effected/git`'s Debug
  transcript gives stream sizes, not text). Write a child's output through `Console` instead, as
  `ActionLogger.command` does.
- Give the GitHub packages a plain `HttpClient` such as `FetchHttpClient.layer`. They retry by their own policy, so
  a retrying client multiplies the attempts and skews the retry metrics.
- Keep trace-context headers off third-party hosts. While a tracer is live, core's `HttpClient` sends `traceparent`
  and `b3` on every request, so set `HttpClient.TracerPropagationEnabled` to `false` for those clients. The kit's own
  HTTP clients already send none. [Reading](references/reading.md) shows how.
- In an MCP server or a Language Server, keep `beforeExit` to a flush. The server keeps serving while it runs.
- In an action, a telemetry layer that fails to release does not fail the run. The step prints one `::warning::`
  and keeps its exit code.

## Pages

| Page | Load when |
| :-- | :-- |
| [cli.md](references/cli.md) | Wiring telemetry into a CLI on `CliRuntime.main`, loading the exporter only when an endpoint is set, counting failed runs by `error.type`, or setting a CLI's trace level from an environment variable |
| [mcp.md](references/mcp.md) | Wiring telemetry into an MCP server, keeping its own logger beside the OTLP logger, surviving a malformed `OTEL_*` value, or flushing it before `McpGuard` ends the process after a crash |
| [lsp.md](references/lsp.md) | Wiring telemetry into a Language Server on `@effected/lsp` or any server under `ProcessGuard`, flushing it before the guard ends the process, giving each request or notification a span of its own with `LspTrace`, or reading its trace level from an environment variable |
| [actions.md](references/actions.md) | Wiring telemetry into a GitHub Action on `Action.run`, or setting an action's trace level |
| [reading.md](references/reading.md) | Building a dashboard or alert on the kit's spans and metrics, quietening its trace, naming your spans, testing them, or installing a tracer that records a span's result |

The effect skill's [OTLP export page](../effect/references/observability/otlp-export.md) covers what core's exporter
and HTTP spans do on their own: export intervals, URL redaction and trace-context propagation.
