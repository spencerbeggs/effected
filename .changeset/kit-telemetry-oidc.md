---
"@effected/oidc": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.oidc` prefix

Every span this package emits is renamed from `Module.operation` to `effected.oidc.Module.operation`: `Oidc.decodeUnverified` is now `effected.oidc.Oidc.decodeUnverified`. Span attributes and log annotations move to `effected.oidc.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

* `issuer` and `audience` are now `effected.oidc.issuer` and `effected.oidc.audience`
* The issuer is recorded without userinfo, query or fragment, and as `(unparsable)` when it is not a URL with a host

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.
