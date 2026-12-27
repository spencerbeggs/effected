---
"@effected/github-actions": minor
---

## Breaking Changes

### Spans end without their success value

Every span this package opens now ends with no success value. This includes the `effected.github_actions.OidcTokenIssuer.claims` span, which until now ended with the claims on purpose. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

**Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own.

## Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | added | — | 0.1.0 |
