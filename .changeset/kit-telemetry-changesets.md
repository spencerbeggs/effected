---
"@effected/changesets": minor
---

## Breaking Changes

### Span names carry the `effected.changesets` prefix

Every span this package emits is renamed from `Module.operation` to `effected.changesets.Module.operation`: `Changelog.entry` is now `effected.changesets.Changelog.entry`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.changesets.`; nothing else in the name changed.
