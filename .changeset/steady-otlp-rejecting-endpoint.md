---
"@effected/plugin": minor
---

## Features

### `OtlpCollector.rejectingEndpoint`

`@effected/plugin/testing` gains an OTLP endpoint that rejects every export, for a test of a program whose exporter cannot deliver. It serves on the `HttpServer` provided in context, for the life of the current scope, and answers every request `404` with no body: a status an OTLP exporter does not retry, so the export fails on its first attempt. The connection is accepted, because an exporter fails on the response, not on the connect.

`OtlpCollector.refusingEndpoint(server)` is unchanged and stays the way to get a refused connection.

### `OtlpExportedSpan.raw` is typed

`OtlpExportedSpan.raw` was `unknown` and is now `OtlpRawSpan`, a span object with the OTLP/JSON field names, every field optional. Its attributes are `OtlpKeyValue` values holding an `OtlpAnyValue`. All three types are exported from `@effected/plugin/testing`, so a test reads `span.raw.status?.code` or `span.raw.traceState` with no cast.
