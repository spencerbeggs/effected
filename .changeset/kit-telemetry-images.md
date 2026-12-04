---
"@effected/images": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.images` prefix

Every span this package emits is renamed from `Module.operation` to `effected.images.Module.operation`: `ImageBackendDirectory.get` is now `effected.images.ImageBackendDirectory.get`. Span attributes and log annotations move to `effected.images.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

* `hit`, `format` and `namespace` are now `effected.images.hit`, `effected.images.format` and `effected.images.namespace`

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

## Features

* New metric `effected.images.cache.lookups`, a counter of cache lookups tagged `hit`
