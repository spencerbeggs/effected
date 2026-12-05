---
"@effected/webhooks": minor
---

## Breaking Changes

### Span names and attribute keys carry the `effected.webhooks` prefix

Every span this package emits is renamed from `Module.operation` to `effected.webhooks.Module.operation`: `GitHub.verify` is now `effected.webhooks.GitHub.verify`. Span attributes and log annotations move to `effected.webhooks.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

* `webhook.preset`, `webhook.outcome` and `webhook.verified_by` are now `effected.webhooks.preset`, `effected.webhooks.outcome` and `effected.webhooks.verified_by`
* A successful verification records the outcome `valid` (was `verified`); a rejection records its reason, as before

**Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

## Features

* New metric `effected.webhooks.verify.outcomes`, a counter of verifications tagged `outcome`: `valid`, the rejection reason, or `other`
