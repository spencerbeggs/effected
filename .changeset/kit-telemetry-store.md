---
"@effected/store": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.store` prefix

Every span this package emits is renamed from `Module.operation` to `effected.store.Module.operation`: `Cache.get` is now `effected.store.Cache.get`. Span attributes and log annotations move to `effected.store.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

* `migrator_table`, `adopted_count` and `imported_count` are now `effected.store.migrator_table`, `effected.store.adopted_count` and `effected.store.imported_count`
* The migration keys `migration_id`, `migration_name`, `latest_migration_id` and `latest_migration_name` are unchanged, so they still match the records of Effect's SQL `Migrator`
* The degraded-cache warning no longer annotates a rendered `cause`: the annotation is the semantic-convention `error.type` (the failure's tag), and the cause travels as the log record's own cause

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

## Features

* New metric `effected.store.cache.lookups`, a counter of cache lookups tagged `hit`
