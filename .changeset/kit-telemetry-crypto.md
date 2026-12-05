---
"@effected/crypto": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.crypto` prefix

Every span this package emits is renamed from `Module.operation` to `effected.crypto.Module.operation`: `Fingerprint.of` is now `effected.crypto.Fingerprint.of`. Span attributes and log annotations move to `effected.crypto.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

* `algorithm`, `region` and `service` are now `effected.crypto.algorithm`, `effected.crypto.region` and `effected.crypto.service`

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.
