---
type: Gotcha
title: An MCP server's telemetry layer built outside its launch writes exporter logs to stdout, the JSON-RPC wire
description: A telemetry layer an MCP server shares with its crash-guard flush is built in a ManagedRuntime outside McpStdio's LogToStderr scope, so the exporter's own warnings go through the default logger to stdout and corrupt the protocol channel; McpTelemetry.make exists to provide LogToStderr there.
status: draft
resource: ../../packages/mcp-kit/src/McpTelemetry.ts
stale_after: "2027-03-04T00:00:00Z"
tags:
  - observability
  - architecture
sources:
  - id: mcp-telemetry
    resource: ../../packages/mcp-kit/src/McpTelemetry.ts
  - id: effect-internal
    resource: ../../.repos/effect/packages/effect/src/internal/effect.ts
  - id: otlp-exporter
    resource: ../../.repos/effect/packages/effect/src/observability/OtlpExporter.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-04T22:19:25Z
x-okfit-integrity:
  generated:
    body: 2c753b9841dd5715
---

# An MCP server's telemetry layer built outside its launch writes exporter logs to stdout

## What you see

An MCP stdio server under `McpGuard.run` wires its exporter so the crash
guard can flush it: it builds the telemetry layer once in a
`ManagedRuntime`, shares that build into the server's layer, and hands the
guard a `beforeExit` that runs the exporter's flush. Spans arrive and the
server answers its first requests, so the wiring looks right.

## What you conclude

That the server's stdout carries only JSON-RPC frames, since
`McpStdio.layer` already runs the server under `References.LogToStderr`.

## What is true

`LogToStderr` holds only inside the server's launch. The `ManagedRuntime`
is a root fiber of its own, outside that scope, and core's default logger
writes with `console.log` unless the fiber's `LogToStderr` is
set.[^effect-internal] Whatever the exporter logs while it builds, exports,
flushes or shuts down goes to stdout; core's exporter logs a warning when
it disables itself after a failed export, for example when the collector
is unreachable.[^otlp-exporter] A client reads that line as a corrupt
frame. Nothing in the types flags it.

`McpTelemetry.make({ layer, flush })` in `@effected/mcp-kit` closes the
trap: it provides `LogToStderr` to the layer's build, to `flush` and to its
own reports, and shares the one build between the server's layer and
`McpGuardedServer.beforeExit`.[^mcp-telemetry] Use it rather than
hand-rolling the runtime. A logger the telemetry layer installs itself
must still write to stderr: `Logger.consoleJson`, `Logger.consoleLogFmt`
and `Logger.consoleStructured` write through `console.log` whatever
`LogToStderr` says.

[^effect-internal]: `.repos/effect/packages/effect/src/internal/effect.ts` —
    the default logger picks `console.error` only when `LogToStderr` is set.
[^otlp-exporter]: `.repos/effect/packages/effect/src/observability/OtlpExporter.ts`
    — the "Disabling exporter for 60 seconds" warning.
[^mcp-telemetry]: `packages/mcp-kit/src/McpTelemetry.ts` — `make` and the
    class remarks.
