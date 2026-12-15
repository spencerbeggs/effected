---
id: "0116"
title: "plugin: OtlpExportedSpan carries resource, kind, timestamps and raw, and OtlpCollector.refusingEndpoint answers an endpoint that refuses connections"
kind: adopt
shows: none
applies:
  "@effected/plugin": ">=0.12.0"
detect: ["resourceSpans", "startTimeUnixNano", "service\\.name", "OTEL_EXPORTER_OTLP_ENDPOINT"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["steady-otlp-tests-see-more"]
closes: [1691]
---

`@effected/plugin/testing` captures more of each exported span. Nothing breaks if you adopt none of it.

- **`OtlpExportedSpan`** gains `resource` (the exporting resource's attributes, such as `service.name`), `kind` (an `OtlpSpanKind`: `"internal"`, `"server"`, `"client"` and so on), `startTimeUnixNano` and `endTimeUnixNano` as `bigint`, and `raw`, the span object exactly as the decoded payload carried it. Where a test digs these out of `requests[].body.resourceSpans` by hand, read them from `spans`. `OtlpRequest` and `OtlpSpanKind` are now exported types.
- **`OtlpCollector.refusingEndpoint(server)`**, given the `HttpServer` layer the test uses (such as `NodeHttpServer.layerTest`), answers an OTLP endpoint URL that refuses connections at once on every platform. Where a test of an exporter that cannot reach its collector picks a closed port by hand (a fixed port, or one bound and released), point `OTEL_EXPORTER_OTLP_ENDPOINT` at it instead.

Check each shape against the installed `.d.ts`.
