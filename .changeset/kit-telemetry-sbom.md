---
"@effected/sbom": minor
---

## Breaking Changes

### Span names carry the `effected.sbom` prefix

Every span this package emits is renamed from `Module.operation` to `effected.sbom.Module.operation`: `Sbom.write` is now `effected.sbom.Sbom.write`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.sbom.`; nothing else in the name changed.
