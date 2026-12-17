---
"@effected/plugin": minor
---

## Features

### `OtlpCollector.refusingEndpoint()` reads the server from context

`@effected/plugin/testing` gains `OtlpCollector.layerServer(serverLayer)` and the service it provides, `OtlpCollectorServer`. The layer provides everything `serverLayer` provides, so `OtlpCollector.with` and `OtlpCollector.make` work under it unchanged, and beside that it keeps `serverLayer` itself. `OtlpCollector.refusingEndpoint()`, called with no argument, reads that layer from context, builds a server from it, reads its port and closes it, and answers the URL: a connection to it is refused, as with the argument form. A test that provides `OtlpCollector.layerServer(NodeHttpServer.layerTest)` no longer names the server a second time for its unreachable-collector case.

`OtlpCollector.refusingEndpoint(server)` is unchanged.

### `OtlpExportedSpan.raw` is typed

`OtlpExportedSpan.raw` was `unknown` and is now `OtlpRawSpan`, a span object with the OTLP/JSON field names, every field optional. Its attributes are `OtlpKeyValue` values holding an `OtlpAnyValue`. All three types are exported from `@effected/plugin/testing`, so a test reads `span.raw.status?.code` or `span.raw.traceState` with no cast.
