---
type: Decision
title: The OpenID Connect modules live in @effected/jwt
description: "Oidc, IdTokenClaims and the IdentityToken issuer contract are modules of @effected/jwt and take its names; @effected/oidc is gone with no shim, and a consumer that needs only the contract imports the IdentityToken subpath, which reaches nothing but effect."
status: stable
x-okfit-supersedes: oidc-package-scope.md
tags:
  - architecture
  - bundle
  - security
sources:
  - id: owner
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: 2026-12-27T00:00:00Z
  - id: reachability
    resource: ../../packages/jwt/__test__/reachability.test.ts
    title: "The test that IdentityToken reaches nothing but effect"
  - id: signer
    resource: ../../packages/sbom/src/SigstoreSigner.ts
    title: "The signer that needs the contract and no JWT code"
generated:
  by: "okfit/claude-code"
  at: 2026-12-30T23:40:08Z
x-okfit-integrity:
  generated:
    body: 6a199e61a2db7db9
  verified:
    by: human:spencer
    at: 2026-12-31T02:33:24Z
    content: 1444bb6b832d66e3
verified:
  - by: human:spencer
    at: 2026-12-31T02:33:24Z
---

# The OpenID Connect modules live in @effected/jwt

## Context

`@effected/oidc` was three modules over [`jwt`](../modules/jwt.md), which already did the discovery, the key resolution and the claim checks. It was a package of its own for one reason: a consumer of the `IdentityToken` contract had to be able to take it without the JWT code, and a package had only one entry to import from. Under [the module shape](../conventions/module-shape.md) every module has a subpath of its own, so the module boundary gives what the package boundary did.

## Decision

`Oidc`, `IdTokenClaims` and `IdentityToken` are modules of `@effected/jwt`, and `@effected/oidc` is removed with no shim.[^owner] The merged code takes `jwt`'s names everywhere: the service key is `@effected/jwt/IdentityToken`, the spans are `effected.jwt.Oidc.*`, and the attribute keys sit in `jwt`'s registry. What the earlier decision said about scope stands: no provider-specific claims, and no OIDC client. GitHub's claims stay in [`github`](../modules/github.md), and signing a person in stays in [`oauth`](../modules/oauth.md).

`IdentityToken` imports nothing but `effect`. A consumer that needs only the contract, as [`sbom`](../modules/sbom.md)'s signer does,[^signer] imports `@effected/jwt/IdentityToken` and never the root. A test walks the module's imports and holds that.[^reachability]

## Alternatives rejected

- **Keep the package.** Its one remaining benefit, the light contract, comes from the subpath as well, and it cost a second manifest, release and catalog entry over three files.
- **Keep the old service key and span names.** A copy of `@effected/oidc` still installed beside the new `jwt` would then share the key, but the package name no longer exists in the kit, and the span scanner derives a span's segment from the package that opens it.
- **A shim package that re-exports `jwt`.** It would keep a retired name alive for consumers that must change their import anyway.

## Consequences

Breaking for every importer of `@effected/oidc`: the import, the service key and the span and attribute names change together. A program that mixes a layer built on the old package with a signer built on the new one finds the service missing, so `github-actions` and `sbom` move in one upgrade. A consumer that installs `jwt` for the contract alone also installs `@effected/crypto` and `@effected/http`; it bundles neither.

[^owner]: conversation with the repository owner
[^reachability]: `packages/jwt/__test__/reachability.test.ts`
[^signer]: `packages/sbom/src/SigstoreSigner.ts`
