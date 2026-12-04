---
"@effected/jsonc": minor
---

## Breaking Changes

### Span names carry the `effected.jsonc` prefix

Every span this package emits is renamed from `Module.operation` to `effected.jsonc.Module.operation`: `Jsonc.parse` is now `effected.jsonc.Jsonc.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.jsonc.`; nothing else in the name changed.
