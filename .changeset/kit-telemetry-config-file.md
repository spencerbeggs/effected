---
"@effected/config-file": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.config_file` prefix

Every span this package emits is renamed from `Module.operation` to `effected.config_file.Module.operation`: `ConfigFile.loadFrom` is now `effected.config_file.ConfigFile.loadFrom`. Span attributes and log annotations move to `effected.config_file.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

* `ConfigFile.read`'s `path` attribute is now the semantic-convention key `file.path`
* `readAll`'s `paths` list is replaced by a count, `effected.config_file.path_count`

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.
