---
"@effected/jwt": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.jwt` prefix

Every span this package emits is renamed from `Module.operation` to `effected.jwt.Module.operation`: `JwksResolver.fetch` is now `effected.jwt.JwksResolver.fetch`. Span attributes and log annotations move to `effected.jwt.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

* `jwt.issuer` is now `effected.jwt.issuer`, recorded without userinfo, query or fragment, and as `(unparsable)` when it is not a URL with a host
* `jwt.jwks.keys` and `jwt.jwks.dropped` are now `effected.jwt.key_count` and `effected.jwt.dropped_key_count`
* The JWKS fetch span now declares the `Debug` level

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

### No trace context to issuers

Discovery and JWKS requests no longer send `traceparent` or `b3` headers, so a trace id never leaks to a third-party issuer.

## Features

* New metrics `effected.jwt.http.requests` (request attempts, tagged `http.request.method` and `status_class`: `2xx` to `5xx`, `error` or `cancelled`) and `effected.jwt.http.duration` (seconds per attempt, until its response headers arrive)
* New metric `effected.jwt.verify.outcomes`, a counter of JWS and JWT verifications tagged `outcome`: `valid`, `malformed`, `unsupported_algorithm`, `bad_signature`, `unknown_key` (a token naming a key the set does not hold), `key_unavailable` (the key set could not be fetched), `expired`, `not_yet_valid`, `invalid_claims` or `other`
