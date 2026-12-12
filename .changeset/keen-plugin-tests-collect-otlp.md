---
"@effected/plugin": minor
---

## Features

### `OtlpCollector` in `@effected/plugin/testing`

`OtlpCollector` is a real OTLP/HTTP JSON collector on a loopback port, for a test whose program exports from another process: a CLI, an MCP server or a language server started as a child, pointed at `collector.endpoint` through `OTEL_EXPORTER_OTLP_ENDPOINT`. `OtlpCollector.make` serves on the `HttpServer` the test provides, such as `NodeHttpServer.layerTest` from `@effect/platform-node`, for the life of the scope.

* `spans` and `logs` read what arrived at `/v1/traces` and `/v1/logs`, in arrival order, with every attribute flattened to its plain value. `requests` reads every request as it arrived.
* `spansUntil` and `logsUntil` wait for an export to arrive. They check the predicate at once and again on every request, never on a timer, and fail with `OtlpCollectorTimeout` once the timeout passes. The timeout is real time, so a test that waits on a child's export runs under `it.live`.
* `OtlpCollector.ancestorNames` and `ancestors` walk the collected spans' `parentSpanId` links, as `SpanCapture.ancestors` does in process.
* A gzip-compressed body is decoded. A body that is not JSON, such as protobuf, is answered `400` and kept nowhere.
* `OtlpCollectorTimeout`, `OtlpCollectorUntilOptions` and the `OtlpExportedSpan`, `OtlpExportedLog` and `OtlpAttributes` types are exported with it.

Start the child with `PATH`, `OTEL_EXPORTER_OTLP_ENDPOINT` and what the test names, never a spread of the test process's environment, whose `OTEL_*` variables would point it elsewhere.
