---
"@effected/plugin": minor
---

## Breaking Changes

### `OtlpCollector.requests[].url` is the target as received

`url` used to have its query string stripped. It is now the request target as received, a path plus any query string (an OTLP exporter sends none). The new `path` field is the path alone, with no query string.

**Migration:** filter requests on `path`, not `url`.

## Features

### Richer OTLP capture from `@effected/plugin/testing`

* `OtlpExportedSpan` gains `resource` (the exporting resource's attributes, such as `service.name`), `kind` (an `OtlpSpanKind`), `startTimeUnixNano`, `endTimeUnixNano` and `raw`, the span's object exactly as the decoded payload carried it
* `OtlpRequest` and `OtlpSpanKind` are now exported types of the entry
* `OtlpCollector.refusingEndpoint(server)` answers an OTLP endpoint URL that refuses connections, for a test of a program whose exporter cannot reach its collector. It builds the server in a memo map of its own, reads the port the system gave it, and closes the server before it answers, so a connection is refused at once on every platform
