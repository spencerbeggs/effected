# @effected/jwt

## 0.14.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Documentation

- The `SigstoreSigner` example on `IdentityToken` now provides the `HttpClient` the signer requires [#1878][#1878]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.12.1 | 0.12.2 |
| @effected/http | dependency | updated | 0.1.4 | 0.1.5 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

[#1878]: https://github.com/effected-dev/effected/pull/1878

## 0.14.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.12.0 | 0.12.1 |
| @effected/http | dependency | updated | 0.1.3 | 0.1.4 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.14.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Bug Fixes

- **Security:** the `JwtError` for a verified payload that is not JSON no longer quotes the payload in its cause [#1839][#1839]
- **Security:** the `effected.jwt.Jws.sign` span, which `Jwt.sign` also records, no longer ends with the signed token. An application that exported traces was sending every token it signed to its tracing backend, a GitHub App's JWT minted through `@effected/github` included. What `sign` returns does not change [#1819][#1819]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/http | dependency | updated | 0.1.2 | 0.1.3 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1819]: https://github.com/spencerbeggs/effected/pull/1819

[#1839]: https://github.com/spencerbeggs/effected/pull/1839

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.13.4

### Bug Fixes

- `JwksResolver` and `TestIssuer` accept `http://[::1]` as an issuer on this machine, as they do `http://localhost` and `http://127.0.0.1` [#1797][#1797]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/http | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1797]: https://github.com/spencerbeggs/effected/pull/1797

## 0.13.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/http | dependency | updated | 0.1.0 | 0.1.1 |

## 0.13.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.10.0 | 0.11.0 |

## 0.13.1

### Refactoring

- The JWKS fetch now reads its body through `@effected/http`'s `ResponseBody` and the kit's shared outbound HTTP helpers. The `JwtError` contract is unchanged
- A malformed `content-length` header on a JWKS response is now ignored, and the streamed byte cap still applies
- The JWKS fetch records a new `effected.http.ResponseBody.readLimitedText` span beneath it [#1716][#1716]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/http | dependency | added | — | 0.1.0 |

[#1716][#1716]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1716]: https://github.com/spencerbeggs/effected/pull/1716

## 0.13.0

### Breaking Changes

#### Span names and attribute keys carry the `effected.jwt` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.jwt.Module.operation`: `JwksResolver.fetch` is now `effected.jwt.JwksResolver.fetch`. Span attributes and log annotations move to `effected.jwt.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

- `jwt.issuer` is now `effected.jwt.issuer`, recorded without userinfo, query or fragment, and as `(unparsable)` when it is not a URL with a host

- `jwt.jwks.keys` and `jwt.jwks.dropped` are now `effected.jwt.key_count` and `effected.jwt.dropped_key_count`

- The JWKS fetch span now declares the `Debug` level

- **Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

#### No trace context to issuers

- Discovery and JWKS requests no longer send `traceparent` or `b3` headers, so a trace id never leaks to a third-party issuer.

### Features

- New metrics `effected.jwt.http.requests` (request attempts, tagged `http.request.method` and `status_class`: `2xx` to `5xx`, `error` or `cancelled`) and `effected.jwt.http.duration` (seconds per attempt, until its response headers arrive)
- New metric `effected.jwt.verify.outcomes`, a counter of JWS and JWT verifications tagged `outcome`: `valid`, `malformed`, `unsupported_algorithm`, `bad_signature`, `unknown_key` (a token naming a key the set does not hold), `key_unavailable` (the key set could not be fetched), `expired`, `not_yet_valid`, `invalid_claims` or `other` [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.8.0 | 0.9.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.12.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.7.0 | 0.8.0 |

## 0.11.1

### Bug Fixes

- A crypto backend that cannot use a key (an algorithm the provider does not support) fails with `JwtError` reason `key`, as a rejected key does; core now reports this case as `JoseError` `CryptoFailed`, and the error message names the backend module, method and reason

## 0.11.0

### Features

- `JwksResolver.layerWith({ coalesce: false })` builds a resolver that is safe to share between requests on Cloudflare Workers. The default resolver coalesces concurrent misses for one issuer behind a lock, so one request waits on another's fetch; workerd cancels that waiter as hung, and a cancelled waiter that was handed the lock never released it, so every later refetch for that issuer in the isolate hung too. Uncoalesced, no caller ever waits on another: each miss fetches for itself, a caller with no usable key set always fetches, the refetch interval only answers an unknown-`kid` refetch with `unknownKid` once a set is held, and of overlapping fetches the one that started last is kept, in the resolver and in the `JwksStore`, even within one millisecond. Every caller selects its key from the newest set held, so a key a newer set dropped never resolves from an older fetch that finished last. The default stays coalesced
- `JwksResolver.layerUncoalesced` is that resolver under a name, the same as `layerWith({ coalesce: false })`, so a Workers author can pick the safe layer without reading an option's docs
- `TestIssuer.make` takes `resolver`, the `JwksResolverOptions` its `resolverLayer` is built with, so a consumer's Node tests can run `{ coalesce: false }`, the mode its Workers production runs
- `JwtKey.verificationOf(signing)` derives the `VerificationKey` for a `SigningKey`, under the same algorithm and `kid`, for a service that signs and verifies its own tokens from one private key

### Bug Fixes

- `JwksResolver` writes a fetched set to the `JwksStore` only when it is the newest the resolver holds, and never over a newer set already in the store, so a store shared by several isolates (KV on Workers) is not rolled back to an older key set that refuses a rotated `kid`. The store has no conditional write, so two isolates writing at once can still race; the TTL bounds how long that lasts

### Documentation

- `JwksResolver.layer`, `layerWith`, `fetchTimeout` and `JwksStore` say that on Workers the resolver shared between requests must be uncoalesced, and that an uncoalesced fetch's timeout timer is always the calling request's own

## 0.10.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.6.0 | 0.7.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.9.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.5.0 | 0.6.0 |

## 0.9.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.4.0 | 0.5.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.8.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported.

- Signing, verifying and key generation now run on core `effect/jose` and `effect/crypto` instead of the package's own WebCrypto engine. They require core's `Signature` service: `Jws.sign`, `Jws.verify`, `Jwt.sign`, `Jwt.verify`, `JwtKey.generate`, `TestIssuer.make`, `TestIssuer.rotate` and a test issuer's `sign` all gain `Signature` in `R`. Provide it once at the edge:

```ts
import { Layer } from "effect";
import { SecureRandom, Signature } from "effect/crypto";

const CryptoLive = Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));
```

- `SigningKey` and `VerificationKey` are now types, not classes: they are core's `Jwk.PrivateKey` and `Jwk.PublicKey`. Read the algorithm from `key.algorithm` (was `key.alg`); `key.key` is core's `Signature` key, not a `CryptoKey`. A key from `JwtKey` now works with core `Jws` and `Jwt` directly.
- `JoseHeader` is core's `Jws.ProtectedHeader`: `alg` must be an algorithm core knows, and every member must be JSON.
- The `unsupportedRuntime` reason is removed from `JwtErrorReason`.
- `alg: "none"`, or any algorithm core does not know, is now `malformed` (was `unsupportedAlgorithm`). HMAC algorithms are still `unsupportedAlgorithm`, and neither resolves a key.
- `Jws.decodeUnverified` requires a JSON-object payload.
- In a resolved key set, a key whose `use` is not `sig` never matches, so it is now `unknownKid` (was `key`). A token without `kid` matches when exactly one key fits its algorithm, not only when the set holds one key, and a `kid` matching several keys is `unknownKid`.
- `Jwt.verify` checks claims in core's order: `iss` and `aud` before `exp` and `nbf`, then a future `iat` after the payload schema. A token failing several checks can report a different reason. Time is compared in whole seconds.
- `JwtError.detail` text is core's wording where core produced the failure.

### Features

- Every asymmetric algorithm core implements is supported: `RS256`-`RS512`, `PS256`-`PS512`, `ES256`-`ES512` and `EdDSA` (Ed25519). `JwtAlgorithm` widens to match, `Jwk` accepts `kty: "OKP"`, and `fromPkcs8Pem` reads PKCS#1 for `PS*` as well as `RS*`.
- `JwksResolver` imports each key of a fetched set once, instead of once per verification. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.3.0 | 0.4.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.7.0

### Bug Fixes

#### Security

- The `JwtError` `jwksFetch` cause keeps a redacted copy of the request, so no credential is readable from a failed JWKS fetch. `@effected/jwt` now depends on `@effected/crypto`. [#1151][#1151]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.2.1 | 0.3.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.6.0

### Breaking Changes

#### Class form

- `Jws`, `Jwt`, `JwtKey` and `TestIssuer` (from `@effected/jwt/testing`) are now classes with a private constructor and static members instead of typed const objects. Call shapes and `Object.keys` are unchanged. What a caller can observe:

- `typeof` is `"function"` instead of `"object"`, and `JSON.stringify` returns `undefined` instead of `"{}"`.

- `typeof Jws` and the others are class-constructor types, so a hand-built object double typed as one no longer type-checks.

### Bug Fixes

- `JwksResolver` maps a non-UTF-8 JWKS body and a discovered `jwks_uri` that is not a URL through `Effect.try`, with the same `reason`, `detail` and `cause` as before. [#1066][#1066]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.5.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.4.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.3.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.2.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.1.1

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.1.0

### Features

#### JWS, JWT, JWK and JWKS over WebCrypto

- `@effected/jwt` signs and verifies JSON Web Signatures and Tokens, models JSON Web Keys, and resolves keys from a JWKS endpoint. It is built on WebCrypto with no `node:` imports, so it runs on Node and on Cloudflare workerd.

- RS256 and ES256 are the supported algorithms, and the algorithm is taken from the key rather than from the token header.

- A token whose `alg` is outside that set is refused before any key is resolved, and a token carrying `crit` is refused.

- RSA keys must be at least 2048 bits and EC keys must be P-256.

- PEM keys are accepted as PKCS#1 or PKCS#8, including PEM text whose line breaks arrive as escaped `\n`.

- Every failure is a single `JwtError` with a `reason` you can route on.

#### Key resolution with `JwksResolver`

- `JwksResolver` fetches and caches a remote key set and selects the key for a token.

- Storage goes through the `JwksStore` seam, so the cache can live in memory or in a store you provide.

- Entries honour a TTL, refetches are rate-limited, and the fetch has a timeout.

- Discovery is https-only.

#### Test issuer at `@effected/jwt/testing`

- `TestIssuer` mints keys and signed tokens, and serves a matching key set, so tests can exercise verification without a network or a real identity provider. [#984][#984]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#984]: https://github.com/spencerbeggs/effected/pull/984
