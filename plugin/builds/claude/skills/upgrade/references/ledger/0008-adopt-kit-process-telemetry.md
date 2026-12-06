---
id: "0008"
title: "kit: ProcessTelemetry shares one telemetry build between a server under ProcessGuard and its crash flush"
kind: adopt
shows: none
applies:
  "@effected/kit": ">=0.21.0"
detect: ["useBeforeExit\\("]
exclude: ["*.md"]
changesets: ["kit-process-telemetry-trace-level", "breaking-floor-effected-mcp-kit"]
---

If a server launched under `ProcessGuard.run` (a Language Server on `@effected/lsp`, or any stdio server of your own) exports telemetry, wire it through `ProcessTelemetry.make({ layer, flush })` from `@effected/kit`, as an MCP server does through `McpTelemetry.make`. Provide the result's `layer` to the program beneath every layer that emits spans, and pass its `beforeExit` to `guard.useBeforeExit`.

Replace any of these hand-rolled shapes:

- a `beforeExit` hook that builds the telemetry layer a second time to flush it: that flushes a second exporter, which holds none of the server's spans;
- a server that skips the crash flush because no helper existed;
- a `ManagedRuntime` over the telemetry layer built outside the server's launch without `References.LogToStderr`: the exporter's own logs then reach stdout, which the protocol owns.

Check the installed `@effected/kit` `.d.ts` for the exact shape. The kit's minor release also lifts `@effected/mcp-kit`'s peer floor on `@effected/kit`, so move both together.
