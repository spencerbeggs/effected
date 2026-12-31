---
type: Module
title: "@effected/jwt"
description: Signed-token primitives (JWS, JWT, JWK, JWKS) over WebCrypto that run anywhere WebCrypto does, including Cloudflare workerd, and the kit's OpenID Connect vocabulary over them, with the IdentityToken issuer contract.
status: draft
x-okfit-kind: package
resource: ../../packages/jwt
x-okfit-layer: L1
tags:
  - architecture
  - security
  - bundle
sources:
  - id: owner
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2026-10-09T00:00:00Z
  - id: core-crypto
    resource: ../../.repos/effect/packages/effect/src/crypto/index.ts
    title: "Core effect/crypto: Digest, SecureRandom and keyed services, Signature, Mac and KeyFormat among them"
  - id: eventlog-session-auth
    resource: ../../.repos/effect/packages/effect/src/eventlog/EventLogSessionAuth.ts
    title: "Core's precedent for reading globalThis.crypto.subtle and failing when it is absent"
  - id: identity-token
    resource: ../../packages/jwt/src/IdentityToken.ts
    title: "The inverted issuer contract"
  - id: actions-oidc
    resource: ../../packages/github/src/ActionsOidc.ts
    title: "The GitHub Actions verifier over Oidc.verify"
  - id: declarations
    resource: ../../effected.toml
    title: "The kit's build defaults: declarations = modules"
generated:
  by: "okfit/claude-code"
  at: 2026-12-31T00:02:52Z
x-okfit-integrity:
  generated:
    body: 31fa486b80318a91
---

# `@effected/jwt`

`@effected/jwt` signs and verifies compact JWS tokens and validates JWT claims, imports signing and verification keys, and resolves verification keys from a remote JWKS. It exists because the kit's GitHub App authentication and GitHub Actions OIDC verification both need one shared token vocabulary. It is now a thin layer over core `effect/jose` (`Jws`, `Jwt`, `Jwk`, `Jwks`, `JoseError`) and, beneath it, `effect/crypto`'s `Signature` and `KeyFormat`: core does every signature, key import, segment codec and registered-claim check, and [what remains here](#kit-only-residue) is what core does not provide. The placement of those consumers is settled in [App auth lands in `@effected/github`](../decisions/app-auth-lands-in-github.md); how a key chooses its algorithm is settled in [the algorithm comes from the key](../decisions/jwt-algorithm-from-key.md).

## Dependencies and IO

The package runs anywhere WebCrypto does: Node, browsers and Cloudflare workerd. There is no `node:` import under `src/`, because the consumer that motivated the package is a Cloudflare Workers GitHub App (savvy-web/silk-app) with no `node:crypto`. Its three runtime dependencies are [`@effected/telemetry`](telemetry.md), `@effected/crypto` and [`@effected/http`](http.md), none with a `node:` import, so the package still runs on workerd. `crypto` supplies `HttpRedaction`, through which `JwksResolver` keeps a fetch failure's `HttpClientError` cause without the request's credentials; `http` supplies `ResponseBody.readLimitedText`, which reads a discovery document or JWKS under the 1 MiB cap, refusing an oversized declared `content-length` before reading and stopping the stream at the cap. `peerDependencies` is `effect` alone.

The package never touches `crypto.subtle`. Signing and verifying run on core's `Signature` service, which every signing or verifying operation (`Jws.sign`, `Jws.verify`, `Jwt.sign`, `Jwt.verify`, `JwtKey.generate`, `Oidc.verify`, `TestIssuer`) requires in `R` per [require services in `R`](../conventions/require-in-r-default.md); the application provides `Signature.layerWebCrypto` over `SecureRandom.layerWebCrypto` once at its edge. Key import (`JwtKey.fromPkcs8Pem`, `JwtKey.fromJwk`, and the resolver's imports) needs no service, because core imports on its `WebCrypto` reference. There is no `unsupportedRuntime` reason: the package no longer acquires WebCrypto itself, so a runtime without it fails inside core's layer or import instead.

## Core-owned list

Nothing here is re-derived from core. Compact parsing and encoding, canonical base64url, the algorithm allowlist, the signature, PEM/DER and PKCS#1-to-PKCS#8 conversion, key-strength checks, key selection from a set, and the registered-claim checks are all core `effect/jose` / `effect/crypto`. `JwtKey.SigningKey` and `JwtKey.VerificationKey` are core's `Jwk.PrivateKey` and `Jwk.PublicKey` themselves, and `Jws.JoseHeader` is core's `Jws.ProtectedHeader`, so a key from `JwtKey` works with core `Jws` and `Jwt` directly. HTTP is `effect/http` and time is `Clock`, never `Date.now()`. `src/internal/jose.ts` is the one seam: it maps core's `JoseError` onto `JwtError` and lets a key, or a function from the header to one, stand in for core's `Jwks` service so core's `verifyWithKeySet` does the work.

## Kit-only residue

What this package still owns, because core does not provide it:

- **`JwksResolver` and `JwksStore`.** Core's `Jwks.makeRemote` fetches one configured HTTPS URL into an in-memory cache. The resolver adds OIDC discovery per issuer (the discovery document's `issuer` must match exactly), many issuers behind one service, a `JwksStore` seam that a Cloudflare Worker backs with KV so isolates share a fetched set, a store-versus-own-copy freshness rule, and `http://localhost` issuers for tests. Fetches are coalesced per issuer behind a semaphore by default; `coalesce: false` drops the lock for a resolver shared between requests on Cloudflare Workers, where one request waiting on another's fetch is cancelled as hung and a cancelled waiter strands the permit (reported by savvy-web/cache, reproduced in workerd). Uncoalesced, every miss fetches for itself, a caller with no usable set is never turned away by the refetch interval, `lastAttemptMillis` never moves back and `last` never moves to an older fetch. The store write follows the same rule in both modes: a fetch is written only when it is the resolver's kept `last` and the store holds nothing newer, so a KV store shared by isolates is never rolled back to a set that refuses a rotated `kid`. The write re-checks after its store read, which suspends, so a later fetch in the same resolver cannot be overwritten either. Local order is start order (a per-resolver attempt counter), not `fetchedAtMillis`, because two uncoalesced fetches can share a millisecond. A caller selects its key from the newest set held, local or stored, never from its own fetch alone. Across isolates the race cannot be closed: `JwksStore` has no conditional write, so two isolates can interleave get and set, and the TTL bounds how long a lost race lasts. The tests pin it in Node by holding one caller's fetch forever and requiring another caller to finish, with a coalesced control that blocks. Selection and import within a fetched set are core's (`Jwks.makeLocal`, one per set, so a key is imported once per set).
- **PEM convenience.** Core's `Jwk.importPkcs8` takes PKCS#8 only and real newlines only. `JwtKey.fromPkcs8Pem` also takes PKCS#1 (GitHub App keys) through core's `KeyFormat.pkcs1`, and unescapes the one-line `\n` form an environment variable carries.
- **Verification defaults.** A 60 second clock tolerance (core's is zero), `exp` required unless `requireExpiry: false` (core makes it optional), a future `iat` always refused (core checks `iat` only under `maxTokenAge`), and a key-resolver function in place of a `Jwks` service.
- **`JwtError`.** One flat `reason` string to route on, where core nests a reason class; and a sync decode without verification, `Jws.decodeUnverifiedResult`.
- **`TestIssuer`.** Core has no test issuer.

Everything else would map one-to-one onto core, so dropping the package means a consumer re-creates the resolver, the PKCS#1 path, the defaults and the test issuer, or adopts core's narrower `Jwks.makeRemote`.

## Modules

| File | Responsibility |
| --- | --- |
| `src/JwtError.ts` | re-exports the one tagged error, its `Reason` set and `make` by name |
| `src/internal/jwtError.ts` | declares them, below every module that raises one |
| `src/internal/jose.ts` | the core seam: `JoseError` to `JwtError`, the key-to-`Jwks` shim, the asymmetric allowlist |
| `src/Jwk.ts` | the `Jwk` and `Jwks` schemas (looser than core's `PublicJwk`: a set keeps a key core cannot use instead of failing whole) |
| `src/JwtKey.ts` | `SigningKey` and `VerificationKey` (core's key types), `Algorithm`, the importers (`fromPkcs8Pem`, `fromJwk`), `generate` and `verificationOf` |
| `src/Jws.ts` | `Jws.sign`, `Jws.verify` and `Jws.decodeUnverifiedResult` over core `Jws` |
| `src/Jwt.ts` | `RegisteredClaims`, `Jwt.sign` and `Jwt.verify` over core `Jwt.verifyWithKeySet`, with this package's defaults |
| `src/JwksStore.ts` | the cache seam with its memory layer |
| `src/JwksResolver.ts` | discovery, then JWKS, then a key through core `Jwks.makeLocal`, with a rate-limited refetch |
| `src/IdentityToken.ts` | the issuer contract, with its static and test layers; imports nothing but `effect` |
| `src/IdTokenClaims.ts` | the standard ID-token claims over `RegisteredClaims` |
| `src/Oidc.ts` | `Oidc.decodeUnverified` and `Oidc.verify` over `Jws`, `Jwt` and `JwksResolver` |
| `src/index.ts` | the ten modules above it as namespaces |
| `src/testing/TestIssuer.ts` | the test issuer |
| `src/testing.ts` | `TestIssuer` as a namespace, the `./testing` entrypoint |

The package follows [the module shape](../conventions/module-shape.md): each module holds plain named exports, is a namespace on the root and has a subpath of its own, `src/internal/` is closed, and `TestIssuer` is reached through `./testing` alone. No module is subpath-only, because none reaches an optional peer; `IdentityToken` is on the root like the rest, and its lightness is a property of the subpath. `JwtError` stays a module because every module that signs, verifies or resolves raises it. `IdentityTokenError` lives in `IdentityToken`, the one module that raises it.

## Behaviour

- Algorithms are every asymmetric one core implements: `RS256`-`RS512`, `PS256`-`PS512`, `ES256`-`ES512` and `EdDSA` (Ed25519). HMAC is refused as `unsupportedAlgorithm` before any key is resolved, because a published key must never select a shared secret. `alg: "none"`, and any algorithm core does not know, fail to parse and are `malformed`. The algorithm comes from the key, never the token header; a header `alg` that differs from the key's fails as `algorithmMismatch` and no other algorithm is attempted.
- `JwtError.reason` is exactly `malformed`, `unsupportedAlgorithm`, `algorithmMismatch`, `badSignature`, `unknownKid`, `expired`, `notYetValid`, `wrongIssuer`, `wrongAudience`, `claims`, `key` or `jwksFetch`; the core `JoseError` rides on `cause`. Consumers route on `reason`, never on `message` or `detail`, whose prose is core's where core produced the failure.
- Private key material is always `Redacted` on the way in, and `Redacted.value` is read only at the import call. Core holds an imported key as bytes behind a `Signature.PrivateKey` that prints only its algorithm; it is not a non-extractable `CryptoKey`.
- A PKCS#1 (`BEGIN RSA PRIVATE KEY`) key, which is what github.com hands out for an App, is read by core's `KeyFormat.pkcs1`, re-encoded as PKCS#8 and imported for the requested RSA algorithm, so it works on workerd too. An App JWT signed this way is byte-for-byte the token the earlier WebCrypto engine produced (RS256 is deterministic).
- `Jwt.verify` checks claims in core's order: payload a JSON object (`claims`), registered-claim types (`claims`), `exp` present unless `requireExpiry: false` (`claims`), `iss` (`wrongIssuer`), `aud` (`wrongAudience`; an `aud` array containing the expected audience among others passes), `exp` (`expired`), `nbf` (`notYetValid`), the caller's schema (`claims`), then a future `iat` (`notYetValid`). Time is `Clock`'s, in whole seconds, so `TestClock` drives it; the tolerance is 60 seconds by default.
- A JWKS rotation (a `kid` absent from the cached set) triggers one refetch and then success. A second unknown `kid` within the refetch interval is `unknownKid` with no further fetch. A key whose `use` is not `sig`, whose `key_ops` lacks `verify` or whose `alg` differs never matches; a header without `kid` matches when exactly one key fits the algorithm; a `kid` matching several keys is `unknownKid`.

## OpenID Connect

The three OpenID Connect modules name the OIDC concepts over what the rest of the package does. Why they live here is [its own decision](../decisions/oidc-in-jwt.md). They hold no provider-specific claims: GitHub's stay in [`github`](github.md). Signing a person in to get tokens is [`oauth`](oauth.md)'s, and neither package depends on the other.

- **`IdentityToken`** is the inverted issuer contract: `token(audience) => Effect<Redacted<string>, IdentityTokenError>`. This package declares it and implementers ship layers: [`github-actions`](github-actions.md)' `ActionsIdentityToken` over the runner's token service, and `layerStatic` for a caller already holding a token.[^identity-token] The module imports nothing but `effect`, so a consumer of the `@effected/jwt/IdentityToken` subpath reaches nothing else, and [`sbom`](sbom.md), which needs only the contract, links no JWT code. `__test__/reachability.test.ts` pins both, per [the bundle reachability suite convention](../conventions/bundle-reachability-suite.md).
- **`IdTokenClaims`** is `RegisteredClaims` plus the OIDC Core ID-token claims (`azp`, `nonce`, `auth_time`, `acr`, `amr`). A provider's own claims extend it through a caller-supplied Schema rather than through a subclass here.
- **`Oidc.decodeUnverified(token, claims)`** is `Jws.decodeUnverifiedResult` plus a decode of the payload against `claims`. It checks no signature, and it says so in its name; it needs no service. It is for reading a token this process was handed by a trusted runtime, never for authorizing anything.
- **`Oidc.verify(token, { issuer, audience, claims, clockTolerance? })`** is `Jwt.verify` keyed through `JwksResolver.forIssuer(issuer)`. The key is always looked up for the configured issuer, never the token's own `iss`. An empty audience fails as `JwtError` `wrongAudience` before any network call, because an OIDC token verified without an audience is a token minted for anyone. `ActionsOidc` relies on that guard.[^actions-oidc]

`IdentityTokenError` (audience plus cause) is the issuer contract's failure; its audience is calling code. Both `Oidc` operations fail with `JwtError` and add no type of their own, since its `reason` union already names every way a token is rejected.

`Oidc.verify` is tested through `TestIssuer`, so discovery and JWKS resolution run for real with no network. Interrupting it aborts the key fetch through core `HttpClient`'s own per-request `AbortController`, with no wiring here; `__test__/interruption.test.ts` pins that over the real `FetchHttpClient` and a `fetch` that hangs on discovery.

## Observability

Spans are `effected.jwt.<Module>.<operation>`; the JWKS fetch,
`effected.jwt.JwksResolver.fetch`, is a `Debug` detail span. The issuer it
records (`effected.jwt.issuer`) has its userinfo, query and fragment
stripped, and one `URL` cannot parse is recorded as `(unparsable)`.
`Oidc`'s two spans also record the audience (`effected.jwt.audience`);
no span records the token. Two metric families come from `src/internal/metrics.ts`: the
JWKS and discovery requests count in `effected.jwt.http.requests` and
`effected.jwt.http.duration`, recorded by `@effected/http`'s
`HttpMetrics.instrument` until the response headers arrive, and every JWS or JWT verification that reaches
an answer counts in `effected.jwt.verify.outcomes`, tagged by a closed
`outcome` (`valid`, `malformed`, `unsupported_algorithm`,
`bad_signature`, `unknown_key`, `key_unavailable`, `expired`,
`not_yet_valid`, `invalid_claims`, `other`), the signature word shared with
`webhooks`. The rules are the
[observability standards](../conventions/observability-standards.md).

## The testing entrypoint

`./testing` exports `TestIssuer`: a generated key pair with a signer, and an in-memory `HttpClient` serving the issuer's discovery document and JWKS, so a consumer test verifies through the real `JwksResolver` with no network. `TestIssuer.rotate` adds a key under a new `kid`, served alongside the earlier ones; the resolver's refetch interval still applies, so a test under `TestClock` advances it before verifying with the new key. The issuer must be `https:` or a localhost `http:` URL, because the resolver refuses any other.

`src/testing/TestIssuer.ts` imports the modules of the root relatively, and nothing on the root imports it. The build emits one module per source file, JavaScript and declarations alike, so `TestIssuer` uses the root's own classes rather than copies: the emitted declaration of `TestIssuer` imports `../JwksResolver.js`.[^declarations] The package has no `effected.toml`, since [per-module declarations](../decisions/per-module-declarations-are-the-kit-default.md) are the kit default.

A clean build reports zero warnings. `issues.json`'s `suppressed` bucket lists the root types that `testing.d.ts` names and does not export (`JwksResolver`, `JwtError` and the types they reach). The build records those itself, with no suppression rule, because the root exports each one. A type that no entry exports still fails under CI. Whether a second entrypoint is warranted follows [the measured-cost rule](../decisions/second-published-entrypoint.md).

## Consumers

[`@effected/github`](github.md) takes a regular dependency on this package for GitHub App authentication and Actions OIDC verification, [`github-actions`](github-actions.md) for the runner's own identity token, and [`sbom`](sbom.md) for the `IdentityToken` contract alone. The first external consumer is savvy-web/silk-app. The issues driving the work are 768 (the two JWT halves), 970 (the installation token store), 975 (additive `Installation` fields) and 827 (`GitHubError.fromResponse`).

[^identity-token]: `packages/jwt/src/IdentityToken.ts`
[^actions-oidc]: `packages/github/src/ActionsOidc.ts`
[^declarations]: `effected.toml`, the workspace root's `[package.build]` table.
