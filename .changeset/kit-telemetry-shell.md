---
"@effected/shell": minor
---

## Breaking Changes

### Span names carry the `effected.shell` prefix

Every span this package emits is renamed from `Module.operation` to `effected.shell.Module.operation`: `ShellSyntax.parseEffect` is now `effected.shell.ShellSyntax.parseEffect`. The new names are unique across the kit, so a trace shows which package a span came from.

**Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.shell.`; nothing else in the name changed.
