---
"@effected/package-json": minor
---

## Breaking Changes

### Span names carry the `effected.package_json` prefix

Every span this package emits is renamed from `Module.operation` to `effected.package_json.Module.operation`: `LenientManifest.decode` is now `effected.package_json.LenientManifest.decode`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.package_json.`; nothing else in the name changed.
