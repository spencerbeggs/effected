# @effected/oidc

## 0.8.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.14.0 | 0.14.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.8.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.13.4 | 0.14.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.7.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.13.3 | 0.13.4 |

## 0.7.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.13.2 | 0.13.3 |

## 0.7.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.13.1 | 0.13.2 |

## 0.7.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.13.0 | 0.13.1 |

## 0.7.0

### Breaking Changes

#### Span names and attribute keys carry the `effected.oidc` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.oidc.Module.operation`: `Oidc.decodeUnverified` is now `effected.oidc.Oidc.decodeUnverified`. Span attributes and log annotations move to `effected.oidc.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

- `issuer` and `audience` are now `effected.oidc.issuer` and `effected.oidc.audience`

- The issuer is recorded without userinfo, query or fragment, and as `(unparsable)` when it is not a URL with a host

- **Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.12.0 | 0.13.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.6.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.11.1 | 0.12.0 |

## 0.5.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.10.0 | 0.11.0 |

## 0.5.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.9.1 | 0.10.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.4.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.8.0 | 0.9.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.3.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported.

- `Oidc.verify` now verifies on core `effect/jose` through `@effected/jwt`, and requires core's `Signature` service alongside `JwksResolver`:

```ts
import { Layer } from "effect";
import { SecureRandom, Signature } from "effect/crypto";

const CryptoLive = Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));
```

- `Oidc.decodeUnverified` needs no service, and now requires the payload to be a JSON object. The `JwtError` reasons it and `Oidc.verify` fail with follow `@effected/jwt`'s: `alg: "none"` is `malformed`, and claims are checked in core's order. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.7.0 | 0.8.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.2.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.6.0 | 0.7.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

## 0.1.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.5.0 | 0.6.0 |

## 0.1.1

### Other

- Patch release to verify OIDC publishing with GitHub.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.1.0

### Features

#### New package: `@effected/oidc`

- The OIDC identity-token contract and verification, with no provider baked in. It carries the `IdentityToken` service (with `IdentityTokenError` and `IdentityTokenShape`) that an issuer implements, the `IdTokenClaims` schema for the standard ID-token claims, and the `Oidc` module:

- `Oidc.decodeUnverified` splits a JWT and decodes its payload through a claims schema you supply, without checking the signature. Use it only where verification happens elsewhere.

- `Oidc.verify` verifies the signature and standard claims against the keys the issuer publishes through OIDC discovery, and refuses an empty audience.

- `IdentityToken` and its error type moved here from `@effected/sbom`. [#1051][#1051]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1051]: https://github.com/spencerbeggs/effected/pull/1051
