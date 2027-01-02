---
type: Decision
title: One GitHub Actions OIDC claims class, ActionsOidc.Claims in @effected/github
description: "github-actions' wire-shaped OidcClaims is removed; the runner token issuer and the provenance builder read github's ActionsOidc.Claims, the same class the verifier returns."
status: stable
tags:
  - architecture
  - github
sources:
  - id: owner
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2026-10-22T00:00:00Z
  - id: oidc-claims
    resource: ../../packages/github-actions/src/OidcTokenIssuer.ts
    title: "OidcClaims: snake_case wire names, ids as strings, no sub or aud"
  - id: actions-oidc-claims
    resource: ../../packages/github/src/ActionsOidc.ts
    title: "ActionsOidc.Claims: camelCase, integer ids, actor required, encodeKeys to the wire"
generated:
  by: "claude-code/opus-5.5"
  at: 2027-01-02T10:29:44Z
x-okfit-integrity:
  generated:
    body: f0bf9a38aa257d0e
  verified:
    by: human:spencer
    at: 2027-01-02T16:26:27Z
    content: d6e01fda80a68267
    resources:
      '../../packages/github-actions/src/OidcTokenIssuer.ts': 34e056f5cbd7df55
      '../../packages/github/src/ActionsOidc.ts': 7b1905bece40c97f
verified:
  - by: human:spencer
    at: 2026-10-23T01:00:25Z
  - by: human:spencer
    at: 2026-12-31T01:25:58Z
  - by: human:spencer
    at: 2027-01-02T16:26:27Z
---

# One GitHub Actions OIDC claims class, ActionsOidc.Claims in @effected/github

## Context

Two classes described the same GitHub Actions ID token. [`github-actions`](../modules/github-actions.md)' `OidcClaims` kept the wire's snake_case names and its string ids, omitted `sub` and `aud`, and fed the SLSA provenance builder.[^oidc-claims] [`github`](../modules/github.md)' `ActionsOidc.Claims` is camelCase with integer ids, requires `actor`, `sub` and `aud`, and maps back to the wire through `Schema.encodeKeys`.[^actions-oidc-claims] A consumer that both minted and verified a token held two types for one fact.

## Decision

`OidcClaims` is removed. `OidcTokenIssuer.claims` decodes through the `ActionsOidc.ClaimsFromWire` codec and returns it, and `ActionsProvenance` reads its camelCase fields, rendering the integer ids back to strings where the provenance statement wants them. `github-actions` already depends on `github`, so no edge is added.[^owner]

## Alternatives rejected

- **Keep both.** No cost today, but every new claim lands twice and the two drift.
- **Move the class into `@effected/oidc`.** It is GitHub's vocabulary, not OIDC's; the package stayed provider-free, as [`jwt`'s OpenID Connect modules](oidc-in-jwt.md) do now.
- **Keep `OidcClaims` as the survivor.** Its string ids and missing `sub`/`aud` are the weaker type, and it is the class with fewer readers.

## Consequences

Breaking for `github-actions`: `OidcClaims` leaves the public API, and `OidcTokenIssuer.layerFor` and `unsignedTokenFor` take `ActionsOidc.Claims`, so a test double must now supply `actor`, `sub` and `aud`. The provenance output must stay byte-identical, which its existing test pins.

[^owner]: conversation with the repository owner
[^oidc-claims]: `../../packages/github-actions/src/OidcTokenIssuer.ts`
[^actions-oidc-claims]: `../../packages/github/src/ActionsOidc.ts`
