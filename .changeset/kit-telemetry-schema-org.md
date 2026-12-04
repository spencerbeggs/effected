---
"@effected/schema-org": minor
---

## Breaking Changes

### Span names carry the `effected.schema_org` prefix

Every span this package emits is renamed from `Module.operation` to `effected.schema_org.Module.operation`: `Conformance.validate` is now `effected.schema_org.Conformance.validate`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.schema_org.`; nothing else in the name changed.
