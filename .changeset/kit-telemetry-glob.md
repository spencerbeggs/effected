---
"@effected/glob": minor
---

## Breaking Changes

### Span names carry the `effected.glob` prefix

Every span this package emits is renamed from `Module.operation` to `effected.glob.Module.operation`: `GlobPattern.compile` is now `effected.glob.GlobPattern.compile`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.glob.`; nothing else in the name changed.
