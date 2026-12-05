---
"@effected/lsp": minor
---

## Breaking Changes

### Span names carry the `effected.lsp` prefix

Every span this package emits is renamed from `Module.operation` to `effected.lsp.Module.operation`: `LspFrame.decode` is now `effected.lsp.LspFrame.decode`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.lsp.`; nothing else in the name changed.
