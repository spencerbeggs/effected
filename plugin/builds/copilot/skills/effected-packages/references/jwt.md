# @effected/jwt

Sign and verify compact JWS tokens, validate JWT claims, import keys, and resolve verification keys from an issuer's JWKS, and verify OpenID Connect ID tokens. It also declares `IdentityToken`, the contract a runtime serves workload identity tokens through. A thin layer over core `effect/jose`, which does every signature, key import and claim check, so it runs anywhere WebCrypto does: Node, browsers and Cloudflare workerd. It has no `node:` import, `@effected/crypto`, `@effected/http` and `@effected/telemetry` as its only runtime dependencies, and `effect` is the only peer.

**Reach for core `effect/jose` directly** when you verify against a key you already hold or one fixed HTTPS JWKS URL (`Jwks.layerRemote`), sign with a PKCS#8 key, or need HMAC or JWE. Reach for this package when you need what core lacks: OIDC discovery across issuers with a pluggable (KV-backable) cache, PKCS#1 GitHub App keys or one-line PEMs, the safer verification defaults below, or `TestIssuer`.

## Import

```ts
import { IdTokenClaims, Jwk, JwksResolver, JwksStore, Jws, Jwt, JwtError, JwtKey, Oidc } from "@effected/jwt";
import * as IdentityToken from "@effected/jwt/IdentityToken"; // reaches only `effect`
import { TestIssuer } from "@effected/jwt/testing";
```

Every export is a namespace, so the services are `JwksResolver.JwksResolver`, `JwksStore.JwksStore` and `IdentityToken.IdentityToken`, the schemas `Jwk.Jwk`, `Jwk.Jwks` and `IdTokenClaims.IdTokenClaims`, and the error class `JwtError.JwtError`. Each module of the root is a subpath too (`import * as Jwt from "@effected/jwt/Jwt"`): an esbuild consumer imports one to drop the modules and members it does not use. `TestIssuer` has no subpath of its own.

**Requirements**: signing and verifying (`Jws.sign`/`verify`, `Jwt.sign`/`verify`, `JwtKey.generate`, `TestIssuer`) require core's `Signature` service in `R`. Provide it once at the edge: `Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto))` from `effect/crypto`. Key import, `Oidc.decodeUnverified` and `IdentityToken` need no service. For `JwksResolver` (and so `Oidc.verify`), also provide an `HttpClient` (for example `FetchHttpClient.layer`) and `JwksStore.layerMemory`, or a KV-backed store on a Worker.

## Core API

- **`JwtKey`** — the importers. `fromPkcs8Pem(pem: Redacted<string>, { alg, kid? })` imports a private key as a `JwtKey.SigningKey`: PKCS#8 for any algorithm, and PKCS#1 (`BEGIN RSA PRIVATE KEY`, what github.com hands out for App keys) for `RS*`/`PS*`, converted by core in-process so it imports on workerd too. A key whose newlines arrive escaped as `\n` (a one-line environment variable) is accepted. RSA under 2048 bits, a wrong key type or an unreadable body is `key`. `fromJwk(jwk, { alg? })` imports the public half of a JWK as a `JwtKey.VerificationKey`. `generate(alg, { kid? })` makes a pair plus its public `Jwk`, for tests. `verificationOf(signing)` derives the `VerificationKey` for a `SigningKey`, under the same `alg` and `kid`, for a service that signs and verifies its own tokens from one private key: never export the private JWK through core and re-import it by hand.
- **`JwtKey.SigningKey` / `JwtKey.VerificationKey`** are core's `Jwk.PrivateKey` / `Jwk.PublicKey` (fields `algorithm`, `kid`, `key`), so they work with core `Jws`/`Jwt` too.
- **`Jwt.sign(claims, key, header?)`** → `Effect<string, JwtError.JwtError, Signature.Signature>`; the header's `alg` (and `kid`, when the key has one) come from the key, `typ` defaults to `JWT`, and claims keep their key order.
- **`Jwt.verify(token, { key, claims, issuer?, audience?, clockTolerance?, requireExpiry? })`** → `Effect<S["Type"], JwtError.JwtError, R | Signature.Signature>`. Checks the signature, then `exp` presence (required by default), `iss`, `aud` (an array containing the expected audience is accepted), `exp`, `nbf`, decodes the payload with your `claims` schema, and finally refuses a future `iat`. `key` is a `JwtKey.VerificationKey` or a function from the decoded header to one, such as `JwksResolver.forIssuer(issuer)`. Time is `Clock`'s, so `TestClock` drives it; tolerance defaults to 60 seconds. Always pass `audience` for a shared issuer such as GitHub Actions OIDC, whose one JWKS signs tokens for every relying party.
- **`Jws`** — the signature layer without claim rules: `Jws.sign(payload, key, header?)`, `Jws.verify(token, key)` → `{ header, payload }`, and `Jws.decodeUnverifiedResult(token)` (a sync `Result` whose payload must be a JSON object, for routing on `kid`/`iss` before choosing a key — never trust what it returns).
- **`JwksResolver`** — `layer` (discovery from `<issuer>/.well-known/openid-configuration`, a 1 hour TTL, a 30 second refetch interval, coalesced fetches) or `layerWith({ ttl, minRefetchInterval, fetchTimeout, jwksUri, coalesce })`. A `kid` missing from the cached set triggers one refetch, at most once per interval per issuer, so a rotation is picked up and a flood of made-up `kid`s is not. Issuers and JWKS URLs must be `https:` (localhost `http:` excepted). **Pass the issuer you expect to `forIssuer`, never one read from the token.**
- **On Cloudflare Workers, share `JwksResolver.layerUncoalesced` (the same as `layerWith({ coalesce: false })`), never `JwksResolver.layer`.** The default coalesces concurrent misses for one issuer behind a lock, so one request waits on another's fetch. workerd cancels that waiter as hung, and a cancelled waiter that was handed the lock never releases it, so every later refetch for that issuer in the isolate hangs too: two concurrent requests carrying an unknown `kid` are enough. With `coalesce: false` no caller ever waits on another: each miss fetches for itself, a caller with no usable set always fetches, and the refetch interval only turns an unknown-`kid` refetch into `unknownKid` once a set is held. Its `fetchTimeout` timer is then always the request's own. Build the resolver once per isolate over a `JwksStore` that is shared the same way. In Node tests, `TestIssuer.make({ issuer, resolver: { coalesce: false } })` gives a `layerResolver` in the same mode, so the tests run what Workers production runs.
- **`JwksStore.JwksStore`** — the cache seam (`get`/`set` with a TTL); `JwksStore.layerMemory` keeps it in process. A store's own failures never fail a verification.
- **`JwtError.JwtError`** — one tagged error (tag `JwtError`); `JwtError.Reason` is the set of reasons and `JwtError.make(reason, detail, extra?)` builds one for a double. Route on `reason`, never on `message` or `detail`: `malformed`, `unsupportedAlgorithm`, `algorithmMismatch`, `badSignature`, `unknownKid`, `expired`, `notYetValid`, `wrongIssuer`, `wrongAudience`, `claims`, `key`, `jwksFetch`. `key` covers both a key core rejects (`JoseError` `InvalidKey`) and a crypto backend that cannot use it (`CryptoFailed`, such as an unsupported algorithm). Core's `JoseError` rides on `cause`.
- **`Jwk.Jwk`, `Jwk.Jwks`, `Jws.JoseHeader`, `Jwt.RegisteredClaims`** — the schemas, decodable from the wire. Private JWK members decode to `Redacted`.

### OpenID Connect

- **`Oidc.verify(token, { issuer, audience, claims, clockTolerance? })`** → `Effect<S["Type"], JwtError.JwtError, JwksResolver.JwksResolver | Signature.Signature | S["DecodingServices"]>`. It is `Jwt.verify` keyed through `JwksResolver.forIssuer(issuer)`: the signature against the issuer's discovered JWKS, then `exp` (required), `nbf`, `iat`, `iss` and `aud`, then the decode with `claims`. `audience` is a string or an array and is **required and non-empty**; an empty one, or an empty string among several, fails as `wrongAudience` before any network call. The key is looked up for the **configured** issuer, never the token's own `iss`.
- **`Oidc.decodeUnverified(token, claims)`** → `Effect<S["Type"], JwtError.JwtError, S["DecodingServices"]>`. `Jws.decodeUnverifiedResult` plus a schema decode, with no signature, issuer, audience or time check. For reading a token a runtime you already trust handed this process; **never for authorizing anything**. Fails `malformed` or `claims`.
- **`IdTokenClaims.IdTokenClaims`** — `Jwt.RegisteredClaims` plus `azp`, `nonce`, `auth_time`, `acr` and `amr`, every claim optional and the struct **open**, so unnamed claims survive the decode. A provider's own claims belong in a schema you pass to `verify` or `decodeUnverified`, not a subclass.
- **`IdentityToken.IdentityToken`** — the inverted issuer contract, a `Context.Service` with one member: `token(audience)` → `Effect<Redacted<string>, IdentityToken.IdentityTokenError>`. What needs *a* token (such as `@effected/sbom`'s `SigstoreSigner`) requires it; whoever can issue one provides it. Import it from `@effected/jwt/IdentityToken` when you need only the contract: that module imports nothing but `effect`, so it links no JWT code.
  - **`IdentityToken.layerStatic(token)`** answers with a token the caller already holds (`Redacted` or a string) and **ignores the audience**, so minting it for the right audience is the caller's job.
  - **`IdentityToken.makeTest(overrides?)`** / **`layerTest(overrides?)`** answer with a fixed fabricated token (a real answer, where a fabricated signature would be a lie), unlike `sbom`'s `SigstoreSigner.makeTest`, which dies.
  - In GitHub Actions, provide `@effected/github-actions`'s `ActionsIdentityToken.layer`.
- **`IdentityToken.IdentityTokenError`** — tagged error with `audience` (the one the token was requested for) and `cause`.

Both `Oidc` operations fail with `JwtError.JwtError` and add no error of their own; route on its `reason`.

## Rules the package enforces

- Every asymmetric algorithm core implements: `RS256`-`RS512`, `PS256`-`PS512`, `ES256`-`ES512`, `EdDSA` (Ed25519). HMAC is `unsupportedAlgorithm`; `alg: "none"` and any unknown algorithm are `malformed`. Neither resolves a key.
- The algorithm comes from the **key**, never the token header: a header `alg` that differs from the key's is `algorithmMismatch` and no other algorithm is attempted (an `HS256` token against an RSA key cannot be confused into HMAC).
- Private key material stays `Redacted`; it is unwrapped only at the import call, and no error echoes key bytes.
- A token string is not an identity: ECDSA signatures are malleable. Key replay detection or revocation on verified claims (`jti`, or `iss` + `sub` + `iat`), never on token text.

## Usage

```ts
import { Jwt, JwtKey, JwksResolver, JwksStore } from "@effected/jwt";
import { Effect, Layer, Redacted, Schema } from "effect";
import { SecureRandom, Signature } from "effect/crypto";
import { FetchHttpClient } from "effect/http";

// Sign: a GitHub App JWT from a PKCS#1 key.
const sign = (pem: Redacted.Redacted<string>, appId: string, nowSeconds: number) =>
  Effect.flatMap(JwtKey.fromPkcs8Pem(pem, { alg: "RS256" }), (key) =>
    Jwt.sign({ iss: appId, iat: nowSeconds - 60, exp: nowSeconds + 540 }, key),
  );

// Verify against an issuer's published keys.
const Claims = Schema.Struct({ sub: Schema.String });
const verify = (token: string) =>
  Jwt.verify(token, {
    key: JwksResolver.forIssuer("https://issuer.example"),
    claims: Claims,
    issuer: "https://issuer.example",
    audience: "my-service",
  });

const CryptoLive = Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));
const Live = Layer.merge(
  JwksResolver.layer.pipe(Layer.provide(Layer.merge(FetchHttpClient.layer, JwksStore.layerMemory))),
  CryptoLive,
);
```

```ts
// Verify an ID token; `Live` is the layer above.
import { IdTokenClaims, Oidc } from "@effected/jwt";

const signedIn = (token: string) =>
  Oidc.verify(token, { issuer: "https://accounts.example.com", audience: "my-client-id", claims: IdTokenClaims.IdTokenClaims });
```

```ts
// Supply a token you already hold to something that needs the contract.
import * as IdentityToken from "@effected/jwt/IdentityToken";
import { SigstoreSigner } from "@effected/sbom";
import { Layer } from "effect";
import { FetchHttpClient } from "effect/http";

const layer = SigstoreSigner.layer.pipe(
  Layer.provide(IdentityToken.layerStatic(process.env.OIDC_TOKEN ?? "")),
  Layer.provide(FetchHttpClient.layer),
);
```

## Testing

`@effected/jwt/testing` exports `TestIssuer.make({ issuer, alg?, kid? })` (requires `Signature`): a generated key pair, `sign(claims)` (stamps `iss`, `iat` and a ten-minute `exp` from `Clock` unless given), `layerHttpClient`, an in-memory `HttpClient` serving the issuer's discovery document and JWKS, and `layerResolver`, the real `JwksResolver` over it. Provide `layerResolver` once around the whole test when it relies on caching or a rotation. Provide `Signature` per test (`layer(CryptoLive, { buildPerTest: true })` in `@effect/vitest`): a block-level `layer` shares one `TestClock` across its tests. `TestIssuer.rotate(issuer, kid)` adds a key under a new `kid`; the resolver's refetch interval still applies, so advance the `TestClock` before verifying with it.

## Where it is used

`@effected/github` signs its App JWT with `JwtKey.fromPkcs8Pem` + `Jwt.sign`, and its `ActionsOidc.verify` is `Oidc.verify` pinned to GitHub's issuer, with `ActionsOidc.Claims` as the claims schema. Reach for those first when the token is GitHub's. `@effected/sbom`'s `SigstoreSigner` requires `IdentityToken`; `@effected/github-actions` implements it (`ActionsIdentityToken`) and reads its runner token with `Oidc.decodeUnverified`.

## Not included

HMAC (`HS*`), encrypted tokens (JWE) and private-key JWK import for signing — use core `effect/jose` (`Jwk.importSecret`, `Jwe`, `Jwk.importPrivate`) for those. Signing a person in with the authorization-code flow and PKCE is [`@effected/oauth`](oauth.md); userinfo, a session or cookie layer and non-OIDC token formats are not in the kit.
