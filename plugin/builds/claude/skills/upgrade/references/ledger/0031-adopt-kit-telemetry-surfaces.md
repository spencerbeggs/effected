---
id: "0031"
title: "Telemetry surfaces: carrier tracer slots, trace levels, a crash flush and kit metrics"
kind: adopt
shows: none
applies:
  "@effected/cli-kit": ">=0.37.0"
  "@effected/mcp-kit": ">=0.19.0"
  "@effected/kit": ">=0.18.0"
  "@effected/github-actions": ">=0.40.0"
changesets: ["kit-telemetry-cli-kit", "kit-telemetry-mcp-kit"]
---

Consider these where the project wires its own tracer or exporter, or hand-rolls the same thing. The plugin's `telemetry` skill shows each one wired; check each against the installed package's `.d.ts`.

- `CliRuntime.main` takes a `telemetry` layer in `MainOptions`: built once per run over `platform`, released after the failure report so the exporter's last flush runs. Move a tracer provided around `main` into it.
- `CliEnv` takes `trace: { level?, envVar? }`, which sets core's minimum trace level for the run, so the kit's `Debug` detail spans can be left unsampled.
- `McpTelemetry.make({ layer, flush })` returns `{ layer, beforeExit }` for an MCP server: it keeps exporter output off stdout, and `McpGuardedServer`'s new `beforeExit` flushes the failing request's spans before a crash exit.
- `ProcessGuardControl.useBeforeExit` registers that flush for any guarded process.
- `Action.run`'s `layer` is the slot for an action's tracer: it is released after the failure report.
- The kit emits metrics under `effected.<package>.*`: spawn counts and durations (`commands`, `git`, `github-actions`), HTTP requests and durations (`github`, `jwt`, `npm`, `runtimes`, `s3`), cache lookups (`images`, `store`), verification outcomes (`jwt`, `webhooks`), build durations and issues (`engine`) and walk entries (`walker`). Build dashboards on them instead of on span counts.
