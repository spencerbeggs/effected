---
"@effected/npm": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.npm` prefix

Every span this package emits is renamed from `Module.operation` to `effected.npm.Module.operation`: `Manifest.decode` is now `effected.npm.Manifest.decode`. Span attributes and log annotations move to `effected.npm.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

| Old key | New key |
| :--- | :--- |
| `registry` | `effected.npm.registry` |
| `npmrc` | `effected.npm.npmrc_path` |
| `credential` | `effected.npm.credential_kind` (the kind, never the value) |
| `audience` | `effected.npm.audience` |
| `packageDir` | `effected.npm.package_dir` |
| `tarball` | `effected.npm.tarball_path` |
| `package` | `effected.npm.package_name` |
| `version` | `effected.npm.package_version` |

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

### No trace context to the registry

Registry, tarball and changelog requests no longer send `traceparent` or `b3` headers, so a trace id never leaks to a third-party host. Your application's own requests are unaffected.

## Features

* New metrics `effected.npm.http.requests` (request attempts, tagged `http.request.method` and `status_class`: `2xx` to `5xx`, `error` or `cancelled`) and `effected.npm.http.duration` (seconds per attempt, until its response headers arrive)
