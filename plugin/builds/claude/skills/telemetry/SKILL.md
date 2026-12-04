---
name: telemetry
description: >-
  Use when adding OpenTelemetry or OTLP export to an application on the @effected kit: wiring an exporter into a CLI,
  an MCP server or a GitHub Action, flushing traces before exit, quieter traces, or which spans and metrics the kit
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
- An MCP server releases it when the server's scope closes.
- The release is the exporter's final flush.

| Carrier | Where the layer goes | Page |
| :-- | :-- | :-- |
| `@effected/cli-kit` | `CliRuntime.main(program, { telemetry })` | [cli.md](references/cli.md) |
| `@effected/mcp-kit` | `McpTelemetry.make({ layer, flush })`: its `layer` under the server, its `beforeExit` to `McpGuard.run` | [mcp.md](references/mcp.md) |
| `@effected/github-actions` | `Action.run(program, { layer })` | [actions.md](references/actions.md) |

`@effected/kit` and `@effected/app` start no process and take no telemetry layer.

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
- **Wire an MCP server's telemetry through `McpTelemetry.make`.** Stdout is the JSON-RPC wire. The helper keeps the
  exporter's own logs on stderr, and it gives the crash guard a flush of the same exporter.
- **Pass `resource.serviceName` in code.** With neither it nor `OTEL_SERVICE_NAME` set, building the exporter dies.
- **Keep the carrier's logger.** Core's OTLP logger merges with the loggers already installed. Never pass
  `loggerMergeWithExisting: false`, which replaces the CLI's, the MCP server's or the action's own logger.
- **End the process through the carrier.** A `process.exit` inside the program skips the release, and the buffered
  spans are lost. In a CLI, exit non-zero with `CliExit.set(code)` and succeed.

## Practices

- Name your own spans `Module.operation`, without the `effected.` prefix. [Reading](references/reading.md) has the
  naming rules.
- Set the resource attributes (service name, version, environment) in the application, never in a library, which
  cannot know them.
- Leave the trace level at `All` in development, and raise it to `Info` in production if the trace is noisy. Each
  carrier page says where the level goes.
- Sample at the collector, or with `OTEL_TRACES_SAMPLER` and `OTEL_TRACES_SAMPLER_ARG`, never by deleting spans. A
  missing span reads as work that never ran.
- Never record content, tokens or resolved absolute paths in your own attributes. The kit records none, and an
  exporter ships every attribute off the machine.
- Give the GitHub packages a plain `HttpClient` such as `FetchHttpClient.layer`. They retry by their own policy, so
  a retrying client multiplies the attempts and skews the retry metrics.
- Keep trace-context headers off third-party hosts. While a tracer is live, core's `HttpClient` sends `traceparent`
  and `b3` on every request, so set `HttpClient.TracerPropagationEnabled` to `false` for those clients. The kit's GitHub
  and S3 clients already send none. [Reading](references/reading.md) shows how.
- In an MCP server, keep `beforeExit` to a flush. The server keeps serving while it runs.
- In an action, a telemetry layer that fails to release does not fail the run. The step prints one `::warning::`
  and keeps its exit code.

## Pages

| Page | Load when |
| :-- | :-- |
| [cli.md](references/cli.md) | Wiring telemetry into a CLI on `CliRuntime.main`, or setting a CLI's trace level from an environment variable |
| [mcp.md](references/mcp.md) | Wiring telemetry into an MCP server, or flushing it before `McpGuard` ends the process after a crash |
| [actions.md](references/actions.md) | Wiring telemetry into a GitHub Action on `Action.run`, or setting an action's trace level |
| [reading.md](references/reading.md) | Building a dashboard or alert on the kit's spans and metrics, quietening its trace, naming your spans, or testing them |

The effect skill's [OTLP export page](../effect/references/observability/otlp-export.md) covers what core's exporter
and HTTP spans do on their own: export intervals, URL redaction and trace-context propagation.
