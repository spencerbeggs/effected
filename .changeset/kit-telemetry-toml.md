---
"@effected/toml": minor
---

## Breaking Changes

### Span names carry the `effected.toml` prefix

Every span this package emits is renamed from `Module.operation` to `effected.toml.Module.operation`: `Toml.parse` is now `effected.toml.Toml.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.toml.`; nothing else in the name changed.
