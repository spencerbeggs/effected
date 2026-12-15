---
id: "0076"
title: "plugin: test a child process's OTLP export with OtlpCollector from @effected/plugin/testing instead of a hand-rolled loopback collector"
kind: adopt
shows: none
applies:
  "@effected/plugin": ">=0.11.0"
detect: ["/v1/(traces|logs)", "resourceSpans"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["keen-plugin-tests-collect-otlp"]
closes: [1615]
---

`OtlpCollector` in `@effected/plugin/testing` is a real OTLP/HTTP JSON collector on a loopback port, for a test whose program exports from another process: a CLI, an MCP server or a language server started as a child, pointed at `collector.endpoint` through `OTEL_EXPORTER_OTLP_ENDPOINT`. Nothing breaks if you keep your own.

- **`OtlpCollector.make`** serves on the `HttpServer` the test provides, such as `NodeHttpServer.layerTest` from `@effect/platform-node`, for the life of the scope. `layerTest` supplies `FileSystem`, `Path` and an `HttpClient` but not `ChildProcessSpawner`, so a test that spawns its child merges in `NodeServices.layer`. The merge builds nothing twice, because layers are memoised by reference.
- **`spans`, `logs` and `requests`** read what arrived at `/v1/traces` and `/v1/logs`, in arrival order, with every attribute flattened to its plain value. A gzip body is decoded; a body that is not JSON is answered `400` and kept nowhere.
- **`spansUntil` and `logsUntil`** check the predicate at once and on every request, never on a timer, and fail with `OtlpCollectorTimeout` once the timeout passes. The timeout is real time, so such a test runs under `it.live`.
- **`OtlpCollector.ancestorNames` and `ancestors`** walk the collected spans' `parentSpanId` links, as `SpanCapture.ancestors` does in process.

Where a test file starts a `node:http` server that answers `/v1/traces`, decodes `resourceSpans` and polls for a span, replace it with the collector. Start the child with `PATH`, `OTEL_EXPORTER_OTLP_ENDPOINT` and what the test names, never a spread of the test process's environment, whose `OTEL_*` variables would point it elsewhere.

Check each shape against the installed `.d.ts`.
