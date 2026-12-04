---
"@effected/semver": minor
---

## Breaking Changes

### Span names carry the `effected.semver` prefix

Every span this package emits is renamed from `Module.operation` to `effected.semver.Module.operation`: `Comparator.parse` is now `effected.semver.Comparator.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.semver.`; nothing else in the name changed.
