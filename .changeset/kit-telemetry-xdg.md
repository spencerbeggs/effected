---
"@effected/xdg": minor
---

## Breaking Changes

### Span names carry the `effected.xdg` prefix

Every span this package emits is renamed from `Module.operation` to `effected.xdg.Module.operation`: `AppDirs.ensureRuntime` is now `effected.xdg.AppDirs.ensureRuntime`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.xdg.`; nothing else in the name changed.
