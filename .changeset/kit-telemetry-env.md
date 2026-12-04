---
"@effected/env": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.env` prefix

Every span this package emits is renamed from `Module.operation` to `effected.env.Module.operation`: `InnermostAgent.resolve` is now `effected.env.InnermostAgent.resolve`. Span attributes and log annotations move to `effected.env.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

* `agents` (a count) is now `effected.env.agent_count`

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.
