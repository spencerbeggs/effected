# @effected/sbom

## 0.26.0

### Breaking Changes

#### `SigstoreSigner` signs through your `HttpClient`

- The signer is now the package's own code over WebCrypto and Effect's `HttpClient`, in place of `@sigstore/sign` and `@sigstore/bundle`.

- `SigstoreSigner.layer` and `SigstoreSigner.layerWith(options)` require `IdentityToken | HttpClient`; they required `IdentityToken` alone. Provide any `HttpClient`; in a GitHub Action the runtime's client serves it.

```ts
import * as IdentityToken from "@effected/jwt/IdentityToken";
import { SigstoreSigner } from "@effected/sbom";
import { Layer, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";

const signing = SigstoreSigner.layer.pipe(
  Layer.provide(IdentityToken.layerStatic(Redacted.make(process.env.OIDC_TOKEN ?? ""))),
  Layer.provide(FetchHttpClient.layer),
);
```

#### Options

- `SigstoreSignerOptions.signer` is removed with no replacement. A test provides an `HttpClient` that answers as Fulcio and Rekor do.
- `SigstoreSignerOptions.witnesses` is removed. Replace `witnesses: []` with `transparencyLog: false`. A custom witness, such as a timestamp authority, has no replacement.

#### Failures

- `SigningError.cause` is a tagged failure holding a sentence, or Effect's `TimeoutError`, in place of `@sigstore/sign`'s error, so code that reads `cause.code` must match on `SigningError.kind`. The tags under `cause` are for reading, not matching.
- `SigningError.kind` names the step that was running: a token that is not a JWT, or has no subject, fails with `certificate` where it failed with `identity`.
- `sign` fails after 60 seconds by default, with `TimeoutError` as the cause. Set `timeout` to change the limit.
- A Rekor entry without an inclusion proof fails with `transparencyLog`.
- A certificate that does not hold the generated key, or is larger than 16 KiB, fails with `certificate`.

#### Network behavior

- A redirect from Fulcio or Rekor is refused. Do not provide a client wrapped in `HttpClient.followRedirects`, which would send the identity token wherever an answer names.
- The signer no longer reads the `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY` variables itself. Behind a proxy, provide an `HttpClient` that uses it.
- The `User-Agent` is the runtime's default.

#### Dependencies

- `@sigstore/sign` and `@sigstore/bundle` are no longer installed with the package. If you import either without declaring it, add it to your own dependencies.

### Features

- New `SigstoreSignerOptions`: `fulcioBaseUrl` and `rekorBaseUrl` (trailing slashes are ignored), `transparencyLog` (default `true`) and `timeout` (default 60 seconds, retries included)
- A lost connection, a 5xx, a 408 and a 429 are retried twice
- New metrics `effected.sbom.http.requests`, `effected.sbom.http.duration` and `effected.sbom.http.retries`. No HTTP client span is opened and no trace context is sent
- A refusal's code and message appear in the failure, unless the message repeats the identity token (or a whole segment of it) or the signed payload as text, base64, base64url or hex
- The package's main entry reaches no Node module, and signs on any runtime with WebCrypto and an `HttpClient`
- The bundle JSON is unchanged [#1878][#1878]

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.12.1 | 0.12.2 |
| @effected/jwt | dependency | updated | 0.14.1 | 0.14.2 |
| @effected/package-json | dependency | updated | 0.38.1 | 0.38.2 |
| @effected/spdx | dependency | updated | 0.23.1 | 0.23.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/http | dependency | added | — | 0.1.5 |

[#1878][#1878]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

[#1878]: https://github.com/effected-dev/effected/pull/1878

## 0.25.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.12.0 | 0.12.1 |
| @effected/oidc | dependency | updated | 0.8.0 | 0.8.1 |
| @effected/package-json | dependency | updated | 0.38.0 | 0.38.1 |
| @effected/spdx | dependency | updated | 0.23.0 | 0.23.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.25.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/oidc | dependency | updated | 0.7.4 | 0.8.0 |
| @effected/package-json | dependency | updated | 0.37.0 | 0.38.0 |
| @effected/spdx | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.24.9

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.36.1 | 0.37.0 |

## 0.24.8

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/oidc | dependency | updated | 0.7.3 | 0.7.4 |
| @effected/package-json | dependency | updated | 0.36.0 | 0.36.1 |

## 0.24.7

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.35.13 | 0.36.0 |

## 0.24.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.35.12 | 0.35.13 |

## 0.24.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.35.11 | 0.35.12 |

## 0.24.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.35.10 | 0.35.11 |

## 0.24.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/oidc | dependency | updated | 0.7.2 | 0.7.3 |
| @effected/package-json | dependency | updated | 0.35.9 | 0.35.10 |

## 0.24.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.35.8 | 0.35.9 |

## 0.24.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/oidc | dependency | updated | 0.7.1 | 0.7.2 |
| @effected/package-json | dependency | updated | 0.35.7 | 0.35.8 |

## 0.24.0

### Breaking Changes

#### `Sha256Digest` is now `@effected/crypto`'s `Sha256Hex`

- `Sha256Digest` is built on `Sha256Hex` from `@effected/crypto`, so a digest from this package and one from the crypto and images packages are the same type. `@effected/crypto` is a new runtime dependency.

- Decoding accepts upper-case or mixed-case hex and lowers it. It used to reject it

- The brand is `"Sha256Hex"`, not `"Sha256Digest"`. Code that spelled the brand out must use `Sha256Hex`

- The exported JSON Schema pattern is `^[0-9A-Fa-f]{64}$`, where it was `^[0-9a-f]{64}$`

- **Migration:** nothing to change for code that only passes digests through. A checksum file that prints upper-case hex now decodes to the same lower-case value the kit computes, so drop any `toLowerCase()` you added to work around the rejection. A consumer of the JSON Schema that relied on lower case only must read the wider pattern. [#1716][#1716]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/oidc | dependency | updated | 0.7.0 | 0.7.1 |
| @effected/package-json | dependency | updated | 0.35.6 | 0.35.7 |
| @effected/crypto | dependency | added | — | 0.10.0 |

[#1716][#1716]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1716]: https://github.com/spencerbeggs/effected/pull/1716

## 0.23.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.35.5 | 0.35.6 |

## 0.23.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.35.4 | 0.35.5 |

## 0.23.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.35.3 | 0.35.4 |

## 0.23.0

### Breaking Changes

#### Span names carry the `effected.sbom` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.sbom.Module.operation`: `Sbom.write` is now `effected.sbom.Sbom.write`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.sbom.`; nothing else in the name changed. [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/oidc | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/package-json | dependency | updated | 0.34.0 | 0.35.0 |
| @effected/spdx | dependency | updated | 0.21.0 | 0.22.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.22.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/oidc | dependency | updated | 0.5.1 | 0.6.0 |
| @effected/package-json | dependency | updated | 0.33.3 | 0.34.0 |
| @effected/spdx | dependency | updated | 0.20.0 | 0.21.0 |

## 0.21.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.32.3 | 0.33.0 |

## 0.21.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/oidc | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/package-json | dependency | updated | 0.31.2 | 0.32.0 |
| @effected/spdx | dependency | updated | 0.19.0 | 0.20.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.20.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.30.0 | 0.31.0 |

## 0.20.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.29.0 | 0.30.0 |

## 0.20.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/oidc | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/package-json | dependency | updated | 0.28.0 | 0.29.0 |
| @effected/spdx | dependency | updated | 0.18.0 | 0.19.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.19.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/oidc | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/package-json | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/spdx | dependency | updated | 0.17.0 | 0.18.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.18.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/oidc | dependency | updated | 0.1.2 | 0.2.0 |
| @effected/package-json | dependency | updated | 0.26.1 | 0.27.0 |
| @effected/spdx | dependency | updated | 0.16.1 | 0.17.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

## 0.17.0

### Features

- New public interface type `Sha256DigestStatics` describes the statics on `Sha256Digest`. The statics-carrying exports are now declared with it, so the API docs show real signatures instead of `typeof` aliases. [#1101][#1101]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.25.2 | 0.26.0 |
| @effected/spdx | dependency | updated | 0.16.0 | 0.16.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1101]: https://github.com/spencerbeggs/effected/pull/1101

## 0.16.0

### Breaking Changes

- `SigstoreSigner.makeTest().sign` now dies when the returned effect runs, rather than throwing synchronously when `sign` is called. The message is unchanged. Tests that asserted a synchronous throw must run the effect and assert on the defect. [#1091][#1091]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.25.0 | 0.25.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1091]: https://github.com/spencerbeggs/effected/pull/1091

## 0.15.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/oidc | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/package-json | dependency | updated | 0.24.1 | 0.25.0 |

## 0.15.0

### Breaking Changes

- `IdentityToken`, `IdentityTokenError` and `IdentityTokenShape` are no longer exported from `@effected/sbom`. They moved to `@effected/oidc`, which now owns the OIDC identity-token contract; `SigstoreSigner` still consumes it. Change the import: [#1051][#1051]

```ts
import { IdentityToken, IdentityTokenError } from "@effected/oidc";
```

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/oidc | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/package-json | dependency | updated | 0.24.0 | 0.24.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1051]: https://github.com/spencerbeggs/effected/pull/1051

## 0.14.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/spdx | dependency | updated | 0.15.0 | 0.16.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.13.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/spdx | dependency | updated | 0.14.0 | 0.15.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.12.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/spdx | dependency | updated | 0.13.0 | 0.14.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.11.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.20.2 | 0.21.0 |
| @effected/spdx | dependency | updated | 0.12.1 | 0.13.0 |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.10.2

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.20.1 | 0.20.2 |
| @effected/spdx | dependency | updated | 0.12.0 | 0.12.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.10.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/spdx | dependency | updated | 0.11.0 | 0.12.0 |

## 0.10.0

### Breaking Changes

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.
- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:
  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.19.1 | 0.20.0 |
| @effected/spdx | dependency | updated | 0.10.0 | 0.11.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.9.1

### Bug Fixes

- JSON Schemas derived from this package's schemas carry their string `pattern` again. Effect's JSON Schema export emits a `Schema.isPattern` check as `pattern` only when its regular expression has the `u` flag, and without it the pattern was dropped silently, leaving a bare `{ "type": "string" }`. Decoding was never affected. Every pattern in the package now has the `u` flag, which does not change what it accepts. [#866][#866]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.19.0 | 0.19.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#866]: https://github.com/spencerbeggs/effected/pull/866

## 0.9.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.18.1 | 0.19.0 |
| @effected/spdx | dependency | updated | 0.9.0 | 0.10.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.8.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.17.0 | 0.18.0 |

## 0.8.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/spdx | dependency | updated | 0.8.0 | 0.9.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.7.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.116`

- Every package's `effect` peer moves from `4.0.0-rc.115` to `4.0.0-rc.116`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. No `@effected` API changes shape on this advance; the kit itself needed one edit (`Stream.scan` now takes a lazy initial state, met once in `@effected/jsonl`'s `Journal.projection`). A consumer that upgrades meets the rc.116 renames on its own code:

- `SchemaTransformation.make` is `makeTransformation`, and `Transformation#compose` is the dual standalone `SchemaTransformation.composeTransformation`.

- `SchemaGetter.Getter` is a tagged union exposing only `pipe`: `new SchemaGetter.Getter`, `onSome` and `onNone` are gone in favour of `SchemaGetter.map` / `compose` / `run` and `transformEffect` / `transformOptionalEffect`.

- `Stream.scan` and `Stream.scanEffect` take `() => initial`; `Stream.partition` returns `[passes, fails]`; `Stream.mapBoth` takes `onElement` / `onError`.

- `Effect.orElseSucceed` passes the error to its fallback and `Effect.isEffect` narrows to `Effect<unknown, unknown, unknown>`.

- `ByteSize.Input` string literals are checked at compile time; parse external strings with `ByteSize.fromString`.

- Arbitrary shrinking changed, so property-test replay tokens recorded at rc.115 no longer reproduce.

### Documentation

#### The Claude Code and Copilot plugins teach the rc.116 surface

- The `effect-v4-schema` transformation reference composes transformations with `SchemaTransformation.composeTransformation` and describes the `Getter` surface rc.116 left behind; the source-lookup and testing skills report rc.116 as the kit's pin and the two-copy lockfile shape the bridge now produces (`rc.115` for the toolchain, `rc.116` for the kit); the session-start briefing reports rc.116.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.15.1 | 0.16.0 |
| @effected/spdx | dependency | updated | 0.7.1 | 0.8.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | peerDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |

### Maintenance

#### The rc.115 `packageExtensions` bridge is retired

- The toolchain (`@savvy-web/tsdown-plugins`, `rolldown-pnpm-config`, `@vitest-agent/*`) has republished declaring `effect` and its `@effected/*` inputs as regular dependencies, so the workspace no longer needs the `packageExtensions` block that pinned them by hand. Its ten keys named versions no longer installed and the lockfile diff on removal was the checksum line alone. Nothing published changes; this is the workspace's own install shape. [#792][#792]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#792]: https://github.com/spencerbeggs/effected/pull/792

## 0.6.2

### Bug Fixes

- Fixes closure issues in all packages.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.15.0 | 0.15.1 |
| @effected/spdx | dependency | updated | 0.7.0 | 0.7.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.6.1

### Bug Fixes

- Every optional field on the package's public input interfaces — `SbomMetadataSource.ComponentInput`, `SbomMetadataOptions` and `CopyrightYears`, `Sbom.SbomInput` and `SbomJsonOptions`, `SigstoreSignerOptions`, and `InTotoStatement.toJson`'s options — is now typed `?: T | undefined` instead of `?: T`. Under `exactOptionalPropertyTypes: true` a caller forwarding a statically optional value (the shape `@effected/workspaces` hands out for `WorkspacePackage.version`, or a Fulcio/Rekor URL read out of config) was refused with TS2379 and had to reinvent a conditional spread at every call site. Explicit `undefined` was always a supported, meaningful input; the type now lets callers say it. Closes #664. [#701][#701]

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#701]: https://github.com/spencerbeggs/effected/pull/701

## 0.6.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.115`

- Every package's `effect` peer moves from `4.0.0-rc.112` to `4.0.0-rc.115`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. This advance is the first whose Effect changes are not source-compatible with the previous pin, so a consumer that upgrades meets the same renames the kit did:

- `SchemaTransformation.transformOrFail` and `SchemaGetter.transformOrFail` are `transformEffect`.

- The `Config` constructors are PascalCase (`Config.String`, `Config.Redacted`, `Config.Int`, `Config.Boolean`, …) and `Config.mapOrFail` is `Config.mapEffect`.

- `FileSystem.Size` and `FileSystem.SizeInput` are gone in favour of the `ByteSize` module: `File.Info.size` is a `ByteSize`, `File.seek` takes a `bigint`, `read`/`write` return a `number`.

- The fast-check bridge (`effect/testing/FastCheck`, `Schema.toArbitrary`, the `fastCheck` property-test option) is removed in favour of `effect/unstable/arbitrary/Arbitrary`; `it.effect.prop` takes `arbitrary: { runs, size, seed, … }`.

#### `@effected/schemastore` documents are open unless told otherwise

- `Schema.ToJsonSchemaOptions.additionalProperties` became `onExcessProperty: "ignore" | "error"` upstream, and its default now mirrors the decoder's: generated object schemas carry `additionalProperties: true` unless `jsonSchema: { onExcessProperty: "error" }` is passed. `StoreDocument.fromSchema` passes the option through unchanged, so a document that was closed by default at rc.112 is open by default now. Pass `onExcessProperty: "error"` to keep a closed document; a generator that silently disagreed with the decoder it is paired with would be the worse default.

#### `@effected/memfs` seeks before the start of a file fail

- `File.seek` gained a `PlatformError` channel upstream, and memfs now matches Node: a seek whose resulting position would be negative fails with `BadArgument` ("Cannot seek before the start of the file") and leaves the cursor unchanged, where it previously stored the negative position and failed on the next read. No memfs-declared type changes; the `File`/`File.Info` shape changes are Effect's own, reaching consumers through the peer.

### Documentation

#### A `Schema.Class` root is annotated on the `Struct` it wraps

- [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084), which the rc.112 notes carried as an open limitation, was closed upstream as by design: annotations passed as `Schema.Class`'s second argument sit on the class node, while the `$defs` entry is generated from the encoded fields `Struct`. Annotate that `Struct` — `Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": … }))` — and every key reaches the document. `@effected/schemastore`'s design doc and context files now state the rule instead of the limitation.

#### The Claude Code and Copilot plugins teach the rc.115 surface

- The `effect-v4-schema`, `effect-v4-testing` and `effect-v4-module-index` skills describe the native `Arbitrary` module in place of the fast-check bridge, including the migration traps met on this advance: the `size` clamp (default 10) that silently shrinks a property's string and array domains, the `-0` the generator's near-zero bias emits for an unbounded `Schema.Int` or any `Schema.Number`, which JSON and YAML cannot round-trip, and the absence of `oneof`/`constantFrom`/`array` combinators. `ByteSize` has a module-index row, the `Config` and CLI constructors are shown in their PascalCase spellings, and the session-start briefing reports rc.115 as the kit's pin. [#686][#686]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.14.1 | 0.15.0 |
| @effected/spdx | dependency | updated | 0.6.0 | 0.7.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.5.0

### Breaking Changes

#### `@effected/schemastore` no longer ships `AnnotationCarriers`

- `AnnotationCarriers` and `CarrierDepthExceededError` are removed, and the module is deleted.

- Effect `4.0.0-rc.112` ("Make JSON Schema dialect conversions preserve custom keywords") changed the Draft-07 lowering to carry unknown and custom keywords through as opaque values, in place — including across the tuple coordinate moves (`prefixItems[i]` to `items[i]`, and a trailing `items` to `additionalItems`). The post-lowering re-graft those symbols performed is therefore redundant, and **emitted documents are unchanged**.

- If you imported either symbol, delete the call: annotate a schema node and the key now reaches the document on its own.

#### `StoreDocument` and `SchemaPipeline` error channels are wider

- `StoreDocument.fromSchema`, `StoreDocument.fromSchemaResult`, and `SchemaPipeline.run` / `check` / `runOne` / `checkOne` can now fail with `UndeclaredAnnotationKeyError`. Callers matching exhaustively on the error channel need one new branch.

### Features

#### `@effected/schemastore` refuses undeclared annotation keys instead of dropping them

- `StoreDocument.fromSchema` now fails with the new `@public` `UndeclaredAnnotationKeyError` — carrying the document's `$id` and every offending key — when a caller-supplied `includeAnnotationKey` admits a key outside the declared keyword families (the vscode set, `x-taplo`, `x-tombi-*`, `x-intellij-*`, `x-ai-*`).

- Previously such keys were admitted into the Draft 2020-12 document and silently discarded by the Draft-07 lowering, so the package's compatibility guarantee was really a side effect of a dependency's behavior. Since rc.112 no longer discards them, that guarantee is now enforced by the package itself — and enforced loudly, because a caller who asks for a key and silently does not get it has no way to notice.

- Declared families are still admitted unconditionally, regardless of the caller's predicate.

```ts
// Fails: UndeclaredAnnotationKeyError, keys: ["x-custom"]
yield* StoreDocument.fromSchema(schema, {
  $id: "https://example.com/schemas/tool.json",
  jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
});
```

#### The whole kit tracks Effect `4.0.0-rc.112`

- Every package's `effect` peer moves to the new pin. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it.

### Bug Fixes

- `@effected/schemastore`: the `#/definitions` to `#/$defs` `$ref` rewrite no longer descends into declared-family annotation values. A `$ref`-shaped string inside an `x-taplo` or `x-ai-*` payload is opaque advice addressed to a language server, and was being rewritten in transit.
- A known limitation, still open upstream as [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084): a `Schema.Class`'s class-level annotations — `title` and `description` as well as the declared families — never reach the emitted document, because core generates the definition from the class's encoded AST. A hoisted `Schema.Struct` keeps its annotations. Annotate a `Schema.Struct` root instead.

### Documentation

#### The Claude Code and Copilot plugins are Effect v4 only

- The v3-to-v4 migration material is retired: the `effect-migrator` agent and the `effect-v4-construct-map` skill are removed, along with the migration framing that ran through the remaining skills. The facts underneath it are kept, restated as statements of what v4 is rather than what changed.

- The SessionStart briefing now states plainly that an agent's recall of Effect is out of date by construction, and routes it to the specialist agents or the skills rather than to a guess. It also reports whether the repo vendors Effect source at `.repos/effect` and whether that pin matches the kit's — a stale vendored tree is worse than none, because it answers confidently and wrongly.

- Several skill claims were re-measured against rc.112 and corrected, including one whose stated mitigation pointed at the wrong signal: for a zero-collection vitest run it is the `Tests: 0/0 passed` line that lies, while the exit code is honest. [#623][#623]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/spdx | dependency | updated | 0.5.0 | 0.6.0 |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.4.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/spdx | dependency | updated | 0.4.0 | 0.5.0 |

## 0.4.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.11.0 | 0.12.0 |

## 0.4.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.10.2 | 0.11.0 |

## 0.4.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.10.0 | 0.10.1 |
| @effected/spdx | dependency | updated | 0.3.0 | 0.4.0 |

## 0.4.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/spdx | dependency | updated | 0.2.0 | 0.3.0 |

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.3.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.8.0 | 0.9.0 |

## 0.3.0

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required. [#322][#322]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.7.3 | 0.8.0 |
| @effected/spdx | dependency | updated | 0.1.2 | 0.2.0 |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.2.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.7.2 | 0.7.3 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effected/package-json | dependency | updated | 0.7.2 | 0.7.3 | Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

## 0.2.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.7.1 | 0.7.2 |
| @effected/spdx | dependency | updated | 0.1.1 | 0.1.2 |

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.2.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.6.1 | 0.7.0 |

## 0.2.0

### Features

- `Package`, `Person` and `Repository` are now re-exported from
  `@effected/sbom`'s entry point, sourced from `@effected/package-json`. A
  caller can name `SbomMetadataSource.fromPackage`'s parameter type without
  adding `@effected/package-json` as an undeclared dependency:
  ```ts
  import { Package, SbomMetadataSource } from "@effected/sbom";

  const supplier = (pkg: Package) => SbomMetadataSource.fromPackage(pkg);
  ```
  `SbomMetadataSource.fromPackage`'s remarks now name `@effected/package-json`
  as the source of the `Package` type it accepts. [#191][#191]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.6.0 | 0.6.1 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#191]: https://github.com/spencerbeggs/effected/pull/191

## 0.1.0

### Features

- First release. Software supply-chain artifacts as Effect schemas: a CycloneDX
  1\.6 SBOM, the NTIA minimum-elements report, in-toto statements and SLSA
  provenance, and Sigstore DSSE signing.
  ### Generate and write an SBOM
  `Sbom.generate` and `Sbom.toJson` are total, pure functions — no CycloneDX
  library and no thrown-error surface to guard against; `Sbom.write` is the
  package's only IO, over Effect's `FileSystem`. `SbomMetadataSource` derives
  CycloneDX component data straight from a `package.json` (`fromPackage`,
  `npmPurl`, `externalReferences`), reading a manifest as a type only so a
  consumer that just wants an SBOM never links `@effected/package-json`'s IO.
  ### Signing is a separate, optional capability
  `SigstoreSigner` is the **only** module that imports `@sigstore/*` — a
  consumer that only wants an SBOM never reaches Fulcio's HTTP stack, asserted
  structurally by the package's own reachability test. `IdentityToken` supplies
  the OIDC identity token the signer needs; `SigstoreBundle` is the resulting
  DSSE bundle as a plain structural value.
  ### Attestation formats
  `InTotoStatement` and `SlsaProvenance` (SLSA Provenance v1) round out the
  attestation predicate surface; `NtiaReport` derives the seven NTIA minimum
  elements from an SBOM. [#180][#180]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/package-json | dependency | updated | 0.5.2 | 0.6.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#180]: https://github.com/spencerbeggs/effected/pull/180
