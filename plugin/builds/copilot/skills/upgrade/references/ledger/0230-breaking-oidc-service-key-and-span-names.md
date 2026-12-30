---
id: "0230"
title: "oidc: the IdentityToken service key, the two Oidc span names and their attributes carry jwt instead of oidc"
kind: breaking
shows: behavioural
applies:
  "@effected/jwt": ">=0.15.0"
  "@effected/github": ">=0.47.2"
  "@effected/github-actions": ">=0.48.0"
  "@effected/sbom": ">=0.26.0"
detect: ["effected[.]oidc([^A-Za-z0-9_]|$)", "@effected/oidc/IdentityToken"]
exclude: ["*.md"]
---

- The modules of `@effected/oidc` moved to `@effected/jwt` (entry 0229), and every name they give at run time moved with them:

| What | Old | New |
| --- | --- | --- |
| Service key | `@effected/oidc/IdentityToken` | `@effected/jwt/IdentityToken` |
| Span | `effected.oidc.Oidc.verify` | `effected.jwt.Oidc.verify` |
| Span | `effected.oidc.Oidc.decodeUnverified` | `effected.jwt.Oidc.decodeUnverified` |
| Span attribute | `effected.oidc.issuer` | `effected.jwt.issuer` |
| Span attribute | `effected.oidc.audience` | `effected.jwt.audience` |

- The spans reach you through `ActionsOidc.verify` of `@effected/github` and `OidcTokenIssuer.claims` of `@effected/github-actions` too, with no import of the old package in your code.
- No compiler error marks any of these. Change each hit in a test, a dashboard, an alert or a sampling rule. Query both names for as long as you keep traces from before the upgrade.
- `effected.jwt.issuer` is also the attribute the JWKS spans of `@effected/jwt` record, so filter on the span name as well when you want only the two `Oidc` spans.
- No pattern finds a name built from parts, or a query kept outside the repository.
