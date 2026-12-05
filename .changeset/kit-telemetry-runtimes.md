---
"@effected/runtimes": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.runtimes` prefix

Every span this package emits is renamed from `Module.operation` to `effected.runtimes.Module.operation`: `BunResolver.resolve` is now `effected.runtimes.BunResolver.resolve`. Span attributes and log annotations move to `effected.runtimes.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

* `owner` and `repo` are now `effected.runtimes.github_owner` and `effected.runtimes.github_repo`
* `runtime` is now `effected.runtimes.runtime`, and `range` is `effected.runtimes.version_range`

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

### No trace context to release hosts

The release-feed requests no longer send `traceparent` or `b3` headers, so a trace id never leaks to a third-party host. Your application's own requests are unaffected.

## Features

* New metrics `effected.runtimes.http.requests` (request attempts, tagged `http.request.method` and `status_class`: `2xx` to `5xx`, `error` or `cancelled`) and `effected.runtimes.http.duration` (seconds per attempt, until its response headers arrive), plus `effected.runtimes.http.retries`
