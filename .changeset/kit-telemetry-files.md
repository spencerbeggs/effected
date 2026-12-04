---
"@effected/files": minor
---

## Breaking Changes

### Span names carry the `effected.files` prefix

Every span this package emits is renamed from `Module.operation` to `effected.files.Module.operation`: `AtomicFile.write` is now `effected.files.AtomicFile.write`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.files.`; nothing else in the name changed.
