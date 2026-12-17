---
id: "0125"
title: "plugin/testing: OtlpCollector.rejectingEndpoint serves on the provided HttpServer, and OtlpExportedSpan.raw is typed"
kind: adopt
shows: none
applies:
  "@effected/plugin": ">=0.13.0"
detect: ["refusingEndpoint\\(", "\\.raw as "]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["steady-otlp-rejecting-endpoint"]
closes: [1730, 1731]
---

Two additions to `@effected/plugin/testing`. Nothing breaks if you keep your current calls.

- **Where an unreachable-collector test calls `OtlpCollector.refusingEndpoint(NodeHttpServer.layerTest)`** only to get an endpoint whose export fails, and the test's layer already provides `HttpServer` for `OtlpCollector.with`, use `OtlpCollector.rejectingEndpoint` instead: it reads `HttpServer` from context and answers every export `404`, which no OTLP exporter retries, so the export fails on its first attempt. Keep `refusingEndpoint(server)` where the test needs a refused connection rather than a rejected request. A server holds one handler, so do not make a collector on the same server in the same test.
- **Where a test casts `span.raw`** to a hand-written OTLP JSON type to read `parentSpanId`, `traceState`, `links`, `flags`, `events` or `status`, drop the cast: `raw` is now `OtlpRawSpan`, with every OTLP span field optional and attribute values typed as `OtlpKeyValue` / `OtlpAnyValue`.

Check each shape against the installed `.d.ts`.
