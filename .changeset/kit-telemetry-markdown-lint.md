---
"@effected/markdown-lint": minor
---

## Breaking Changes

### Span names carry the `effected.markdown_lint` prefix

Every span this package emits is renamed from `Module.operation` to `effected.markdown_lint.Module.operation`: `MarkdownLint.lint` is now `effected.markdown_lint.MarkdownLint.lint`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.markdown_lint.`; nothing else in the name changed.
