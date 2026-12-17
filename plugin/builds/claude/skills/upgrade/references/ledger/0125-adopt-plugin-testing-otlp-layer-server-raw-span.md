---
id: "0125"
title: "plugin/testing: OtlpCollector.refusingEndpoint() reads the server layer from context, and OtlpExportedSpan.raw is typed"
kind: adopt
shows: none
applies:
  "@effected/plugin": ">=0.13.0"
detect: ["refusingEndpoint\\(", "\\.raw as "]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["steady-otlp-server-layer"]
closes: [1730, 1731]
---

Two additions to `@effected/plugin/testing`. Nothing breaks if you keep your current calls.

- **Where a test provides `NodeHttpServer.layerTest` for `OtlpCollector.with` and also calls `OtlpCollector.refusingEndpoint(NodeHttpServer.layerTest)`**, provide `OtlpCollector.layerServer(NodeHttpServer.layerTest)` in its place and call `OtlpCollector.refusingEndpoint()` with no argument. The layer provides everything `layerTest` does, so `with` and `make` are unchanged, and the no-argument form builds and closes a server from the same layer, so the connection is still refused. Bind the layer to a `const` once and drop the second `NodeHttpServer` import if nothing else uses it.
- **Where a test casts `span.raw`** to a hand-written OTLP JSON type to read `parentSpanId`, `traceState`, `links`, `flags`, `events` or `status`, drop the cast: `raw` is now `OtlpRawSpan`, with every OTLP span field optional and attribute values typed as `OtlpKeyValue` / `OtlpAnyValue`.

Check each shape against the installed `.d.ts`.
