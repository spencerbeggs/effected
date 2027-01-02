# @effected/crypto

## 0.12.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.12.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.12.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Bug Fixes

- **Security:** `HttpRedaction.cause` and `HttpRedaction.error` no longer pass along a JSON parse error's quote of the response body, which could be a token. A `SyntaxError` is replaced by one that quotes nothing, usually `invalid JSON` with the position when the engine gives one
- `HttpRedaction.cause` and `HttpRedaction.error` no longer throw on an aborted or timed-out request (`AbortError`, `TimeoutError`) or on a value that cannot be read, which had turned a typed failure into a defect [#1839][#1839]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1839]: https://github.com/spencerbeggs/effected/pull/1839

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.11.0

### Bug Fixes

- `Sha256Hex` no longer publishes `minLength: 32` and `maxLength: 64` in its JSON Schema. Core's length check wrote half the real length (JSON Schema counts code points, JavaScript counts UTF-16 units), so every consumer's document carried a loose and misleading bound. The pattern alone pins the length, and an input of the wrong length now fails as a pattern mismatch. A package that publishes a document containing `Sha256Hex` sees it change on the next `effected schema build` [#1727][#1727]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.10.0

### Features

#### `Sha256Hex`

- A branded schema for a SHA-256 digest as 64 hexadecimal characters. It accepts either case and decodes to lower case, so two spellings of one digest compare equal after decoding. The `Sha256Hex` type is the brand, for APIs that should not take an arbitrary string.

#### `StableJson.encode` and `StableJsonError`

- `StableJson.encode(value)` returns a `Result` holding strict, key-sorted JSON, or a `StableJsonError` naming the path and the reason when the value cannot be encoded, such as a `Date` or a cycle. Object keys sort, `undefined` properties drop, and anything that is not plain JSON is refused rather than coerced. `Fingerprint` behaves as before. [#1716][#1716]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1716]: https://github.com/spencerbeggs/effected/pull/1716

## 0.9.0

### Breaking Changes

#### Span names and attribute keys carry the `effected.crypto` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.crypto.Module.operation`: `Fingerprint.of` is now `effected.crypto.Fingerprint.of`. Span attributes and log annotations move to `effected.crypto.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

- `algorithm`, `region` and `service` are now `effected.crypto.algorithm`, `effected.crypto.region` and `effected.crypto.service`

- **Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above. [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.8.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

## 0.7.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.6.0

### Features

#### `Hash.digest`

- The digest counterpart to `Hmac.sign`, over core `Digest.Digest` in `R`. It takes the same messages as `Hmac.sign` (bytes, a string, or a list of either, joined in order) and the same encodings, and it cannot fail. `algorithm` is `MD5`, `SHA-1`, `SHA-256`, `SHA-384` or `SHA-512`. The output is byte-identical to `createHash(...).update(a).update(b)` from `node:crypto`, on both the WebCrypto and the Node digest layers.

```ts
import { Hash } from "@effected/crypto";

const archiveKey = (window: number, body: Uint8Array) =>
  Hash.digest({ algorithm: "SHA-256", message: [`${window}.`, body], encoding: "hex" });
// Effect<string, never, Digest>
```

- MD5 and SHA-1 are broken for collision resistance, so use them only to match an existing protocol or checksum. [#1250][#1250]

### Bug Fixes

- `SigV4.sign` and `SigV4.canonicalize` fail with the new `SigV4EncodingError` on a lone surrogate instead of dying. Its `component` field names where the surrogate was: `path`, `query-key`, `query-value`, `header-name`, `header-value`, `method` or `host` [#1295][#1295]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1250]: https://github.com/spencerbeggs/effected/pull/1250

[#1295]: https://github.com/spencerbeggs/effected/pull/1295

## 0.5.0

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.4.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported.

#### Digest replaces Crypto

- Effect 4.1 removed the root `Crypto` service, so `SigV4.canonicalize`, `SigV4.sign` and `Fingerprint.of` now require `Digest.Digest` (from `effect/crypto`) in `R` where they required `Crypto`. They no longer fail with `PlatformError`, so a `catchTag("PlatformError")` on these effects stops compiling. `SigV4.signingKey` is unchanged. Provide `Digest.layerWebCrypto` (any WebCrypto runtime) or `NodeCrypto.layerDigest` from `@effect/platform-node`. Hashes are byte-identical to before.

#### HMAC runs on core Mac, and core's CryptoError replaces this package's

- Every HMAC now goes through core's `Mac.Mac` (from `effect/crypto`), required in `R`: `Hmac.sign`, `Hmac.verify`, `ConstantTime.secretsEqual` and `SigV4.signingKey` require `Mac.Mac`, and `SigV4.sign` requires `Mac.Mac` beside `Digest.Digest`. Provide `Mac.layerWebCrypto` with `SecureRandom.layerWebCrypto` (any WebCrypto runtime) or `NodeCrypto.layerMac` from `@effect/platform-node`. Tags and SigV4 signatures are byte-identical to before.

- `CryptoError` and `CryptoErrorReason` are removed. The error channel is core's `CryptoError` from `effect/crypto`; its tag is still `"CryptoError"`, but `reason` is a tagged object (`InvalidKey` for an empty key) rather than the strings `"unsupportedRuntime"` and `"key"`.

- A runtime with no `crypto.subtle` no longer fails with `unsupportedRuntime`: on `Mac.layerWebCrypto` the HMAC dies, as a digest already did.

- `Hmac.verify` and `ConstantTime.secretsEqual` compare through `Mac.verify`, and `ConstantTime.equal` through `Mac.timingSafeEqual`; `ConstantTime.equal` still takes strings and needs nothing in `R`. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.3.0

### Features

- `HttpRedaction` copies HTTP errors with credentials removed, for libraries that keep a request or response as an error cause. It keeps the method, URL, status and headers, replaces the values of `authorization`, cookies and token-style headers with `REDACTED`, redacts URL userinfo and signed-URL query values, and drops the body. `@effected/npm`, `@effected/runtimes`, `@effected/jwt`, `@effected/github` and `@effected/github-actions` use it.

### Bug Fixes

#### Security

- `HttpRedaction.text` runs in linear time. Its URL scan was quadratic on a long run of scheme characters with no `://` (80 KB took seconds), which a large server-sent error body could use to stall the event loop.
- `Bearer`, `Basic` and `token` credentials are matched in any case, so a lowercase `bearer …` no longer survives. A value is redacted only when it reads as a credential, so prose such as "invalid token provided by" is left as written. [#1151][#1151]

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.2.1

### Refactoring

- Exports that carry statics now declare real signatures instead of `typeof` the local value, so the published declarations and API docs show them. There is no runtime or call-shape change. [#1101][#1101]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1101]: https://github.com/spencerbeggs/effected/pull/1101

## 0.2.0

### Features

#### Fingerprints and drift decisions

- `Fingerprint` supports reconciling declared configuration against a remote resource. Closes #355.

- `Fingerprint.of(value)` gives the SHA-256 fingerprint of a JSON-shaped value as 64 lowercase hex characters. Keys are sorted at every depth, array order is kept, and `undefined` members are dropped. It requires core's `Crypto.Crypto`.

- `Fingerprint.canonicalizeResult` returns the canonical JSON text that `of` hashes, as a `Result`.

- `Fingerprint.decide({ applied, live, desired })` turns three fingerprints into a `DriftDecision`: `Apply` (`DriftApply`), `Unchanged` (`DriftUnchanged`) or `Drift` (`DriftDetected`, carrying `applied` and `live`).

- A value with no canonical JSON form, such as a bigint or a cycle, fails with `FingerprintError`, whose `path` points at the offending member. [#1098][#1098]

```ts
import { Fingerprint } from "@effected/crypto";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const a = yield* Fingerprint.of({ name: "main", rules: ["a", "b"] });
  const b = yield* Fingerprint.of({ rules: ["a", "b"], name: "main" });
  return a === b; // true: key order is not drift
});
```

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1098]: https://github.com/spencerbeggs/effected/pull/1098

## 0.1.1

### Other

- Patch release to verify OIDC publishing with GitHub.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.1.0

### Features

#### New package: `@effected/crypto`

- HMAC signing and verification, constant-time comparison and AWS Signature Version 4 request signing, built on WebCrypto with no `node:` import, so they run on Node and Cloudflare Workers alike. `Hmac` signs and verifies messages, `ConstantTime` compares secrets and MACs without leaking where they differ, and `SigV4` signs requests for S3-compatible stores. A missing WebCrypto runtime or a rejected key fails as `CryptoError`; a SigV4 path with a `.` or `..` segment, which a URL would collapse before sending, fails as its own `SigV4PathError` so a caller can recover from it. HMAC, including the keyed blinding `ConstantTime.secretsEqual` uses, comes from WebCrypto and needs nothing in `R`; the SigV4 payload hash goes through core `Crypto`, which `SigV4.canonicalize` and `SigV4.sign` require in `R`. [#1051][#1051]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1051]: https://github.com/spencerbeggs/effected/pull/1051
