---
"@effected/bun": minor
---

## Breaking Changes

### Span names carry the `effected.bun` prefix

Every span this package emits is renamed from `Module.operation` to `effected.bun.Module.operation`: `BunLockDocument.parse` is now `effected.bun.BunLockDocument.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.bun.`; nothing else in the name changed.
