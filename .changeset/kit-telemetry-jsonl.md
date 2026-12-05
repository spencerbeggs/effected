---
"@effected/jsonl": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.jsonl` prefix

Every span this package emits is renamed from `Module.operation` to `effected.jsonl.Module.operation`: `Journal.append` is now `effected.jsonl.Journal.append`. Span attributes and log annotations move to `effected.jsonl.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

* The append span's `event` attribute is now `effected.jsonl.event_tag`; it holds the event's tag, never its data
* `effected.jsonl.journal_id` keeps its key

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.
