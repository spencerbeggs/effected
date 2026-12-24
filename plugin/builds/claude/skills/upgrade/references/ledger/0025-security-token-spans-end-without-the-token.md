---
id: "0025"
title: "jwt, github-actions: the sign and OIDC token spans end without the token"
kind: security
shows: behavioural
applies:
  "@effected/jwt": ">=0.13.5"
  "@effected/github-actions": ">=0.47.0"
detect: ["Jws\\.sign", "Jwt\\.sign", "OidcTokenIssuer", "GitHubApp"]
exclude: ["*.md", "**/__test__/**"]
changesets: ["jwt-sign-span-token", "github-actions-oidc-token-and-detached-spawn"]
---

Take both releases. The spans `effected.jwt.Jws.sign` (which a GitHub App's own JWT also passes through) and `effected.github_actions.OidcTokenIssuer.token` ended with the raw token, readable by a tracer that inspects a span's exit. Return types are unchanged.

- If a tracer or a test read the token from either span's exit, read it from the call's result.
- The OIDC token request records no HTTP client span. Re-point a dashboard or alert that keyed on that `GET` span to `effected.github_actions.OidcTokenIssuer.token`, which times the request.
- If spans from an earlier release were stored by a tracer that keeps exit values, treat the tokens in them as disclosed for their lifetime.
