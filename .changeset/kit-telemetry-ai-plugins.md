---
"@effected/ai-plugins": minor
---

## Features

### New `telemetry` skill

A new skill teaches an application on the kit how to export its traces, metrics and logs: installing a tracer at the carrier (`CliRuntime.main`'s `telemetry` layer and `CliEnv`'s `trace` level, `McpTelemetry.make` with `McpGuardedServer.beforeExit`, `Action.run`'s layer), the OTLP environment variables for endpoints, headers and sampling, keeping exporter output off an MCP server's stdout, and reading the kit's span names, attribute keys, metrics and their closed tag values.

### Updated pages

* The observability, CLI, MCP and actions pages describe the `effected.<package>.<Module>.<operation>` span names, attribute keys, the `Debug` detail spans, the kit's metrics and that the kit's HTTP clients send no trace context
* The GitHub and actions references show the GitHub client on Effect's `HttpClient`, with the removed `fetch` options and the new `HttpClient` requirement
* The `effected-packages` skill gains a generated span index: one page per package listing its spans, levels, attribute keys and metrics
