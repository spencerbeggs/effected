---
id: "0028"
title: "The kit's HTTP clients send no trace context to third-party hosts"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.40.0"
  "@effected/jwt": ">=0.13.0"
  "@effected/npm": ">=0.37.0"
  "@effected/runtimes": ">=0.21.0"
detect:
  - "traceparent|[\"']b3[\"']"
exclude:
  - "**/dist/**"
changesets: ["kit-telemetry-github-actions", "kit-telemetry-jwt", "kit-telemetry-npm", "kit-telemetry-runtimes"]
---

The kit's own requests no longer send `traceparent` or `b3` headers, so a trace id never leaks to a host the application does not own. This covers the npm registry, tarball and changelog reads, the runtimes release feeds, the JWKS and discovery fetches in `@effected/jwt`, and every client in `@effected/github-actions` (cache, artifact, GitHub-cache blob store, OIDC token, tool download, detached-process readiness). `@effected/github` and `@effected/s3` already sent none.

- Your application's own requests through its own `HttpClient` are unaffected.
- A test that asserted those headers on a kit request, or a backend that joined its traces to yours through them, sees them no longer. Correlate by the kit's client spans and the `effected.<package>.http.*` metrics instead.

Nothing changes in the types.
