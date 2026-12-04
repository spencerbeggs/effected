---
"@effected/engine": minor
---

## Breaking Changes

### Span names carry the `effected.engine` prefix

Every span this package emits is renamed from `Module.operation` to `effected.engine.Module.operation`: `ActionInit.write` is now `effected.engine.ActionInit.write`. The per-item `Runner.syncFile` and `Runner.syncCatalog` spans now declare the `Debug` level.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name.

## Features

* New metrics `effected.engine.build.duration` (seconds per build run, tagged `outcome`: `ok`, `failed` or `cancelled`) and `effected.engine.build.issues` (issues in a run's final report, tagged `severity`: `error`, `warning` or `suppressed`)
