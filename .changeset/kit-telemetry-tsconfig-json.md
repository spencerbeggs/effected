---
"@effected/tsconfig-json": minor
---

## Breaking Changes

### Span names carry the `effected.tsconfig_json` prefix

Every span this package emits is renamed from `Module.operation` to `effected.tsconfig_json.Module.operation`: `TsconfigLoader.load` is now `effected.tsconfig_json.TsconfigLoader.load`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.tsconfig_json.`; nothing else in the name changed.
