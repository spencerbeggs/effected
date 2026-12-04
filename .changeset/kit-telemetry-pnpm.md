---
"@effected/pnpm": minor
---

## Breaking Changes

### Span names carry the `effected.pnpm` prefix

Every span this package emits is renamed from `Module.operation` to `effected.pnpm.Module.operation`: `OverrideKey.parse` is now `effected.pnpm.OverrideKey.parse`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.pnpm.`; nothing else in the name changed.
