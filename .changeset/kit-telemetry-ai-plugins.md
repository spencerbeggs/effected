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

### Upgrade ledger entries for this release

The `upgrade` skill's ledger gains nine entries, so a consumer's upgrade finds what this release changed in its own code:

* Every live GitHub layer requires an `HttpClient`, and the `fetch` options are removed
* `Action.run` releases its layer after the failure report, and a failing release only warns
* `ProcessGuardControl` has a new required `useBeforeExit` member
* Every kit span is renamed to `effected.<package>.<Module>.<operation>`
* Span attributes and log annotations move to `effected.<package>.<snake_case>` keys
* The kit's HTTP clients send no trace context to third-party hosts
* Credentials embedded in git config keys are masked (security)
* memfs `realPath` resolves `.` and `..` over the resolved path, as the host does
* The new telemetry surfaces to adopt: the carriers' tracer slots, trace levels, the crash flush and the kit's metrics
