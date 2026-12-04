---
"@effected/templates": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.templates` prefix

Every span this package emits is renamed from `Module.operation` to `effected.templates.Module.operation`: `ManagedSection.syncAll` is now `effected.templates.ManagedSection.syncAll`. Span attributes and log annotations move to `effected.templates.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

| Old key | New key |
| :--- | :--- |
| `path` | `effected.templates.path` |
| `key` | `effected.templates.section_key` |
| `sections` | `effected.templates.section_count` |

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.
