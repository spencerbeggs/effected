---
"@effected/schemastore": minor
---

## Breaking Changes

### Span names carry the `effected.schemastore` prefix

Every span this package emits is renamed from `Module.operation` to `effected.schemastore.Module.operation`: `CanonicalJson.serialize` is now `effected.schemastore.CanonicalJson.serialize`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.schemastore.`; nothing else in the name changed.
