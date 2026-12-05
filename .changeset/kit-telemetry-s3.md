---
"@effected/s3": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.s3` prefix

Every span this package emits is renamed from `Module.operation` to `effected.s3.Module.operation`: `S3Client.put` is now `effected.s3.S3Client.put`. Span attributes and log annotations move to `effected.s3.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

* `bucket` is now `effected.s3.bucket`
* The object `key` and list `prefix` are no longer recorded: `effected.s3.key_length` and `effected.s3.prefix_length` record their lengths, so object names never reach a trace

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

## Features

* New metrics `effected.s3.http.requests` (request attempts, tagged `http.request.method` and `status_class`: `2xx` to `5xx`, `error` or `cancelled`) and `effected.s3.http.duration` (seconds per attempt, until its response headers arrive)
