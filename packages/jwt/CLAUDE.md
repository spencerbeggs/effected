# CLAUDE.md — @effected/jwt

JWS, JWT, JWK and JWKS sign and verify, safe for Cloudflare Workers: a thin layer over core `effect/jose`, which owns every signature, key import, segment codec and claim check. It also holds the OpenID Connect modules: `Oidc`, `IdTokenClaims` and the `IdentityToken` issuer contract.

**Design doc:** `@./okf/modules/jwt.md` — load before changing behavior; it is the contract this package implements. Why the OpenID Connect modules live here → `@./okf/decisions/oidc-in-jwt.md`.

## Dependencies and IO

`effect` is the only peer. **The three runtime dependencies are `@effected/telemetry`** (pure, on `effect` alone), **`@effected/crypto`** (WebCrypto-only, no `node:` import, workerd-safe; for `HttpRedaction`, which scrubs a kept fetch cause) **and `@effected/http`** (no `node:` import; `ResponseBody.readLimitedText` reads a discovery document or JWKS under the 1 MiB cap), **and there is no `node:` import anywhere under `src/`.** Add no other dependency. **No crypto engine lives here**: never call `crypto.subtle`, build DER, keep an algorithm table or encode segments — delegate to core `effect/jose` / `effect/crypto`, and translate its `JoseError` in `src/internal/jose.ts`. Signing and verifying require core's `Signature` service in `R`; tests provide it from `__test__/crypto.ts` with `layer(CryptoLive, { buildPerTest: true })` (per-test, so each test keeps its own `TestClock`). Tests may use `node:crypto`; `src/` may not.

## Rules

- Every asymmetric algorithm core implements (RS/PS/ES 256-512, EdDSA); never HMAC, which a published key must not select. `alg: "none"` is never accepted. The algorithm comes from the key, never the token header.
- Keep only what core does not do: discovery-backed `JwksResolver` / `JwksStore`, PKCS#1 and escaped-newline PEM, the verification defaults, `JwtError` routing, `TestIssuer`. When core gains one of these, delete the kit's copy.
- Private key material is `Redacted`; read it only at the import call.
- Time is read from `Clock`, never `Date.now()`.
- The index is ten `export * as` lines, each module also a subpath (`"./*"`), per `okf/conventions/module-shape.md`. `./testing` lists `TestIssuer` from `src/testing/`, and nothing the index reaches may import it. `__test__/surface.test.ts` pins every module's members, the service keys and the error tags.
- `JwtError` is declared in `src/internal/jwtError.ts` and re-exported by name; internal callers build one with its `make`.
- **`src/IdentityToken.ts` imports nothing but `effect`**, so `@effected/sbom` links no JWT code through the subpath. `__test__/reachability.test.ts` and the built-package test hold it.
- `Oidc.verify` refuses an empty audience before any network call, and looks the key up for the configured issuer, never the token's own `iss`. `Oidc.decodeUnverified` and `Jws.decodeUnverifiedResult` check nothing: never use either to authorize.
- No provider-specific claims here: GitHub's stay in `@effected/github`.

```bash
pnpm vitest run packages/jwt        # from the repo root
pnpm build --filter @effected/jwt
```

Tests live in `__test__/`, use `@effect/vitest` with `assert.*` (never `expect`).
