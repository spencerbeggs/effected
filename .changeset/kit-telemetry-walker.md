---
"@effected/walker": minor
---

## Breaking Changes

### Span names carry the `effected.walker` prefix

Every span this package emits is renamed from `Module.operation` to `effected.walker.Module.operation`: `Walker.confineRelative` is now `effected.walker.Walker.confineRelative`.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name.

## Features

* New metric `effected.walker.walk.entries`, the directory entries one top-level walk visited
