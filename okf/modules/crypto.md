---
type: Module
title: "@effected/crypto"
description: HMAC, message digests, constant-time comparison and AWS SigV4 request signing over core Mac and Digest in R, with no node imports, plus HttpRedaction, the kit's one credential scrub for kept HTTP errors.
status: draft
x-okfit-kind: package
resource: ../../packages/crypto
x-okfit-layer: L1
tags:
  - architecture
  - security
  - bundle
sources:
  - id: owner
    resource: conversation with the repository owner
    author: human:spencerbeggs
    last_modified: 2026-10-22T00:00:00Z
  - id: core-crypto
    resource: ../../.repos/effect/packages/effect/src/crypto/index.ts
    title: "Core effect/crypto: Digest and SecureRandom, plus the keyed Mac, Signature, Cipher, Aead, Kdf, KeyAgreement and KeyWrap services, all @stability unstable"
  - id: core-digest
    resource: ../../.repos/effect/packages/effect/src/crypto/Digest.ts
    title: "Digest.Digest: digest and digestHex with error channel never; layerWebCrypto dies on a SHA digest without crypto.subtle"
  - id: core-mac
    resource: ../../.repos/effect/packages/effect/src/crypto/Mac.ts
    title: "Mac.Mac: generateKey, sign and a constant-time verify that rejects other lengths; Mac.key refuses an empty key with InvalidKey; layerWebCrypto dies without crypto.subtle"
  - id: actions-sigv4
    resource: https://github.com/spencerbeggs/effected/blob/e8990d4f/packages/github-actions/src/internal/sigv4.ts
    title: "The retired github-actions SigV4 copy: session token, per-segment path encoding, explicit now, node:crypto createHmac"
  - id: intake-sigv4
    resource: https://github.com/savvy-web/build/blob/main/intake/src/s3/SigV4.ts
    title: "The intake SigV4 copy: canonical query, caller-supplied payload hash, EMPTY_PAYLOAD_HASH, encodeRfc3986Path"
  - id: intake-hmac
    resource: https://github.com/savvy-web/build/blob/main/intake/src/vendors/hmac.ts
    title: "Intake's HMAC helpers and its hashed secretsEqual"
generated:
  by: "claude-code/opus-5.5"
  at: 2026-12-27T04:40:19Z
x-okfit-integrity:
  generated:
    body: 9b80ad1338cb75e1
---

# `@effected/crypto`

`@effected/crypto` holds the keyed cryptographic primitives the kit needs: HMAC sign and verify, constant-time comparison, and AWS Signature Version 4 request signing, plus `Hash`, the unkeyed digest counterpart to `Hmac.sign`. It exists because two SigV4 implementations and an HMAC helper set were written independently, one in [`github-actions`](github-actions.md) and two in the `savvy-web/build` intake service, all on `node:crypto`, and because the inbound verifiers in [`webhooks`](webhooks.md) need the same HMAC on runtimes with no `node:crypto`.[^owner][^actions-sigv4][^intake-sigv4][^intake-hmac]

## Tier and dependencies

Boundary tier, with no `node:` import under `src/`, so it runs on Node, browsers and Cloudflare workerd, matching [`jwt`](jwt.md). The one runtime dependency is [`@effected/telemetry`](telemetry.md), which itself depends only on `effect`; `peerDependencies` is `effect` alone. That keeps it at the bottom of the layer graph (its own layer in `lib/configs/layers.json`, below every package that depends on it, `jwt` included). The backend split is its own decision: [keyed operations come from core `Mac`, digests from core `Digest`, both in `R`](../decisions/crypto-backends.md). The libsodium sealed box that GitHub's secrets API needs is not here and does not come here: [`github` carries it as copied `@noble` primitives](../decisions/sealed-box-primitives-copied.md), and a second consumer would get a new package rather than a subpath of this one.

## Core-owned list

Core's `effect/crypto` declares `Digest` (a one-shot digest over bytes already in memory) and `SecureRandom` (random bytes, numbers, UUIDv4/v7, ULID), and keyed services as well: `Mac`, `Signature`, `Cipher`, `Aead`, `Kdf`, `KeyAgreement` and `KeyWrap`.[^core-crypto] A digest is always core's `Digest.Digest`, required in `R`; `Hash` adds only the message and output shape `Hmac` already has, never a second backend. Its error channel is `never`: `Digest.layerWebCrypto` builds without `crypto.subtle` and a SHA digest then dies.[^core-digest] Hex, base64 and base64url are `effect/encoding`; time is a caller-supplied instant, never `Date.now()`. Every HMAC is core's `Mac.Mac`, required in `R`, and every byte comparison is core's `Mac.timingSafeEqual` or `Mac.verify`; on the WebCrypto layer a runtime with no `crypto.subtle` dies, as with `Digest`.[^core-mac] What this package owns beyond that is the input and output shape core lacks (`Redacted` keys, string and multi-part messages, hex and base64 encodings, an undecodable signature answering `false`, for `Hmac` and `Hash` alike), secret blinding and the SigV4 algorithm. A streamed digest (hashing a file without holding it in memory) is out of scope: no WebCrypto primitive hashes a stream, which is why `github-actions` keeps `node:crypto` for `digestFile`.

## Modules

| File | Responsibility |
| --- | --- |
| `src/SigV4EncodingError.ts` | the caller-input tagged error for a SigV4 method, host, path, query key or value, or header name or value holding a lone UTF-16 surrogate, carrying `component` and an optional `subject` |
| `src/SigV4PathError.ts` | the caller-input tagged error for a SigV4 path with a `.` or `..` segment, carrying `path` and `segment` |
| `src/internal/hmac.ts` | the one unspanned HMAC primitive over `Mac.key` and `Mac.Mac`, shared by `Hmac` and SigV4's key derivation |
| `src/internal/encoding.ts` | the one pair of output-encoding helpers (`bytes`, `hex`, `base64`, `base64url`), shared by `Hmac` and `Hash` |
| `src/Hmac.ts` | `Hmac.sign` and `Hmac.verify` for SHA-256 and SHA-512 |
| `src/Hash.ts` | `Hash.digest` over core `Digest` for MD5, SHA-1, SHA-256, SHA-384 and SHA-512 |
| `src/ConstantTime.ts` | `ConstantTime.equal` and `ConstantTime.secretsEqual` |
| `src/SigV4.ts` | `SigV4Signed`, `SigV4.canonicalize`, `SigV4.signingKey`, `SigV4.sign`, `SigV4.encodePath`, `SigV4.EMPTY_PAYLOAD_HASH`, `SigV4.UNSIGNED_PAYLOAD` |
| `src/Fingerprint.ts` | `Fingerprint.of`, `Fingerprint.canonicalizeResult` and `Fingerprint.decide`: drift-detection fingerprints |
| `src/DriftDecision.ts` | the `DriftDecision` union of `DriftApply`, `DriftUnchanged` and `DriftDetected` |
| `src/HttpRedaction.ts` | `HttpRedaction`: credential-free copies of core `HttpClientError`, request and response values, for keeping as a `cause` |
| `src/FingerprintError.ts` | the caller-input tagged error for a value with no canonical JSON form, carrying `path` and `detail` |
| `src/StableJson.ts` | `StableJson.encode` and `StableJson.maxDepth`: one canonical JSON text per JSON value, for an identity or a cache key |
| `src/StableJsonError.ts` | the caller-input tagged error for a value with no stable JSON text, carrying `path` and `detail` |
| `src/Sha256Hex.ts` | `Sha256Hex`: the branded schema of a SHA-256 digest as 64 hex digits, decoded to lower case |
| `src/internal/canonical.ts` | the one sorted-key walk, under two rule sets: the drift rules `Fingerprint` uses and the strict rules `StableJson` uses |
| `src/index.ts` | root entrypoint, re-exporting by name only |

The package follows the [module-per-concept layout](../conventions/module-per-concept-layout.md). Grouped statics are classes, never `as const` objects, per [no barrel re-exports](../conventions/no-barrel-re-exports.md).

## Behaviour

- **`Hmac`.** The key is raw bytes or a `Redacted<string>` (UTF-8 encoded where it becomes a `Mac.key`, and `Redacted.value` read only there; `Mac.key` refuses an empty key with core's `CryptoError`, reason `InvalidKey`). The message is bytes, a string, or a list of those parts joined as bytes in order, so a prefix plus a raw body needs no caller-built buffer. Output is selected by an `encoding` option: `bytes`, `hex` (lower case), `base64` (padded) or `base64url` (unpadded). The last is what Sanity signs with. `Hmac.verify` decodes the received signature (one that does not decode answers `false`) and checks it with `Mac.verify`, which compares in constant time and answers `false` for a tag of the wrong length, so a caller never writes the comparison by hand. Both require `Mac.Mac` in `R` and return an `Effect`.
- **`Hash`** is the unkeyed counterpart to `Hmac.sign`, asked for by `savvy-web/build`'s intake, which derives three persisted archive keys from SHA-256 (Cloudflare `sha256(body)`, Coolify `sha256(window + "." + body)`, an unsafe Sanity key `sha256(utf8(key))`) and had grown a local `sha256Hex(...parts)` to encode and join the parts. `Hash.digest({ algorithm, message, encoding })` takes `HashMessage`, the same type as `HmacMessage` through the same internal joiner, and `HashEncoding`, the same encodings as `HmacEncoding` through the same internal encoder, so the two cannot drift. The result is byte-identical to `node:crypto`'s `createHash().update(a).update(b)`: each string part is encoded on its own, so a lone surrogate is `EF BF BD` and a surrogate pair split across two parts is two of them, exactly as across two `update` calls. `HashAlgorithm` is every algorithm core's `Digest` supports (`MD5`, `SHA-1`, `SHA-256`, `SHA-384`, `SHA-512`), mapped to core's algorithm by an own-property lookup; a name outside it, which only a caller bypassing the type can pass, dies as a wiring defect rather than reaching `Object.prototype`. Its error channel is `never`, as core's is; on `Digest.layerWebCrypto` a runtime with no `crypto.subtle` dies on a SHA digest while MD5 keeps working. There is no `digestHex` shorthand, because `Hmac` has no `signHex`.
- **`ConstantTime.equal(a, b)`** compares two byte arrays or two strings (as UTF-8) through core's `Mac.timingSafeEqual`: an XOR accumulator over the full length with no early return on a mismatched byte. A length mismatch returns `false`. It is pure and needs nothing in `R`. Its guarantee is best-effort, recorded in [the constant-time limitation](../limitations/constant-time-compare.md).
- **`ConstantTime.secretsEqual(expected, received)`** blinds with a fresh HMAC-SHA256 key from `Mac.generateKey`, MACs the expected side with `Mac.sign` and checks the received side with `Mac.verify`, so neither the secret's length nor a prefix match leaks. It is the comparison for a shared-secret header. It is keyed, so it sits on the `Mac` side of [the backend split](../decisions/crypto-backends.md): `Mac.Mac` in `R`, and core's `CryptoError` as its only typed failure, which only a misbehaving `Mac` layer reaches.
- **`SigV4`** is the union of both earlier copies. From `github-actions`: the optional session token as `x-amz-security-token`, per-segment path encoding that also escapes `!'()*` (which `encodeURIComponent` leaves alone and AWS does not), and the signing instant passed in. From intake: a canonical query string (key then value sorted, both RFC 3986 encoded), and a payload hash the caller may supply, so `UNSIGNED-PAYLOAD` and the precomputed empty-body hash work. `sign` returns `SigV4Signed`: the caller's headers plus every header signing added, the encoded canonical path and the canonical query string, so the caller sends `${endpoint}${path}` (and `?${query}` when non-empty) with those headers and nothing re-encodes. Every URL parser collapses a `.` or `..` segment, `%2e` spellings included, so a path holding one cannot reach the store as signed; encoding cannot fix that, since both are unreserved. So `canonicalize` and `sign` refuse a path with a segment that is exactly `.` or `..`, with `SigV4PathError` (carrying the `path` and the offending `segment`), before anything is hashed, and every caller inherits the refusal. `canonicalize` takes no HMAC, so its error channel is `SigV4PathError` alone, with `Digest.Digest` in `R`; `sign` adds core's `CryptoError` and requires `Mac.Mac` beside `Digest.Digest`. `signingKey` is HMAC only, so it requires `Mac.Mac` alone. Only the exact segments are refused: the path is unencoded, so a literal `%2e` is encoded to `%252e`, which no parser collapses. A string holding a lone UTF-16 surrogate has no UTF-8 form, so `encodeURIComponent` would throw and a `TextEncoder` would sign U+FFFD: `canonicalize` and `sign` check the method, host, path, every query key and value and every header name and value with `isWellFormed()` (a string `body` is not checked: it is hashed as the UTF-8 bytes `fetch` sends) and fail with `SigV4EncodingError` (`component` is `method`, `host`, `path`, `query-key`, `query-value`, `header-name` or `header-value`; `subject` is the query key or header name when there is one), so both gain it in their error channel. `encodePath` stays pure and does not normalise. `canonicalize` and `signingKey` are exported so tests pin them against AWS's own documented examples rather than against this implementation.

- **`Fingerprint`** is three-way drift detection for reconciling declared config against a remote, asked for by `reposets`. The canonicalisation is the contract: object keys sorted by UTF-16 code units at every depth, array order preserved, and `undefined` object members dropped so absent and undefined fingerprint alike; numeric-like keys sort lexicographically (`"10"` before `"2"`); otherwise it follows `JSON.stringify` (a `Date` written as its ISO string, an `undefined` array element written `null`). Only a `Date`'s `toJSON` is honoured: any other object that is not an array or plain object, Effect data types such as `Option` and `HashMap` included, is refused, because their `toJSON` is a debug rendering and no stable contract. A value with no faithful JSON form (a `bigint`, function, symbol, non-finite number, cycle, throwing getter, or non-plain object) is refused with `FingerprintError` rather than coerced, because a silent coercion makes drift detection blind; a throw that is not about the value (a Proxy trap) propagates as a defect, and only a stack overflow becomes the `nested too deeply` refusal. It is a separate canonicaliser from `@effected/jsonc`'s `JsoncFingerprint` on purpose: that one is RFC 8785, which refuses `undefined`, and crypto takes no runtime dependency. The digest is SHA-256 through core `Digest.Digest`, required in `R`, so it runs on Node and Workers alike and cannot fail with a typed error. `StableJson` is the same walk under strict rules, for a text where no two different values may coincide (`@effected/images`' cache key, `@effected/github-actions`' `CacheKey.digest` over an object): no object's `toJSON` is taken, so a `Date` is refused like any non-plain object; an `undefined` array element is refused rather than written `null`; and nesting past 256 levels is refused (`StableJson.maxDepth`), so hostile input bounds the work. It replaced the private copy `@effected/images` carried. It is not named `CanonicalJson` because `@effected/schemastore` exports a `CanonicalJson` that keeps insertion order, and an import of the wrong one would key a cache on key order. `Fingerprint.decide` is pure: no baseline is `Apply`; a live fingerprint that departed from the applied one is `Drift`, even when the desired value also changed, since that is when a user most wants to be told before anything is overwritten; a changed desired value is otherwise `Apply`; else `Unchanged`.

- **`HttpRedaction`** exists because core's `HttpClientError` keeps the live request, `authorization`, `cookie` and `proxy-authorization` headers included, as a plain readable field, and redacts them only when rendering (`toJSON`, inspect). A kit error that keeps such an error as its `cause` lets a custom logger, a serializer or any consumer that walks the object read the token. `HttpRedaction.cause(cause)` is the one call every kit site makes where it keeps a cause: an `HttpClientError`, a bare reason, a request or a response becomes a copy, a `SyntaxError` becomes one that quotes nothing, and anything else passes through by identity, unless it cannot be looked into at all: a proxy whose `in` throws may still answer a read of its request, so it is replaced, not handed back. The copy keeps the method, the URL with userinfo and sensitive query and fragment values replaced by `REDACTED` (core's own query list, the SigV4 presigned set, Azure SAS `sig`, `token`, `*_token`, `api_key`, `client_secret`, `secret`, `password`, `code`), the status, and the response headers minus `set-cookie` and `cookie`. Sensitive request header values (`authorization`, `proxy-authorization`, `cookie`, `x-api-key`, `private-token` and the `x-*-token` / `x-*-api-key` / `x-*-signature` family) read `REDACTED`. Bodies are dropped. A nested foreign cause (the `TypeError` a fetch rejects with) is rebuilt on the same prototype with its message and stack passed through `HttpRedaction.text`, keeping primitive fields such as `code` and dropping object-valued ones. A `SyntaxError`, nested or bare, is replaced rather than passed through `text`: `JSON.parse` quotes the body it refuses (V8 about ten characters or the whole of a short one, JavaScriptCore a whole word), so a token answered where JSON was expected would ride in the cause's message and stack. The copy reads `invalid JSON`, with the position when the engine gave one (`invalid syntax` when the original message does not mention JSON), and keeps V8's fixed `Unexpected end of JSON input` and the stack's frames; a stack that does not start with the error's own header is dropped, because its text cannot be told from its frames. `HttpRedaction.text` is linear in its input, since an error body is attacker-sized: URLs are found by a hand scan rather than the quadratic `scheme://` regex it replaced, and a `Bearer`/`Basic`/`token` scheme matches in any case but its value is replaced only when it reads as a credential (a digit, `_`, `+`, `/` or `=`, or an uppercase letter after the first character), so prose such as "invalid token provided by" survives. It lives here, rather than in a package of its own, because every HTTP-speaking kit package (`npm`, `runtimes`, `jwt`, `github-actions`) can take a regular dependency on this one without a cycle, it is pure and imports nothing beyond core `effect/http`, and the SigV4 query set it strips belongs beside `SigV4`. Its response stand-in is a body-less WebAPI `Response`, which workerd and Node both provide.

- **`Sha256Hex`** is the one schema of a SHA-256 digest written as hex, asked for in issue #1700 because `images`, `github-actions` and `runtimes` each kept a private regex and disagreed on case, while `sbom`'s `Sha256Digest` sits in the integrated tier where a boundary package cannot reach it. Decoding accepts 64 hexadecimal digits in either case and lowers them; encoding writes lower case; the decoded value is branded `Sha256Hex`. A `sha256:` prefix, surrounding whitespace and any other length are refused, not trimmed. It is composed from core parts only: `isBetweenLength(64, 64)` and an `isPattern` on the encoded side, `SchemaTransformation.toLowerCase()` across, and a lower-case `isPattern` plus the brand on the decoded side, so `make` and `Schema.is` accept only the lower-case form. It is pure and needs nothing in `R`; core's `Digest.digestHex` already writes lower case, so its output decodes unchanged. It ships no `parseResult` twin: the sync callers the [sync-primitive policy](../conventions/sync-primitive-policy.md) serves use core's `Schema.decodeUnknownResult` and `decodeUnknownOption` on the schema itself.
- **Asynchrony.** On `Mac.layerWebCrypto` every HMAC, and on `Digest.layerWebCrypto` every SHA digest, is truly asynchronous: a test that forks `Hmac.sign`, `Hmac.verify`, `Hash.digest`, `secretsEqual` or `SigV4.sign` and then adjusts `TestClock` can race or hang, and needs a latch or an `Effect.yieldNow` loop.

## Errors

The package defines no crypto error of its own: a keyed failure is core's `CryptoError` (`effect/crypto`), routed on its `reason` (`InvalidKey` for an empty HMAC key) and not re-exported under the kit's name. It is a wiring defect, which a caller turns into a defect with `orDie`; core's `message` names the module and method, never the key. A runtime with no `crypto.subtle` on the WebCrypto layers is not a failure at all: the effect dies. A SigV4 path with a `.` or `..` segment is caller input, which a caller plausibly recovers from on its own, so it is its own tag, `SigV4PathError`, with required `path` and `segment` fields that its `message` names, per [per-reason tagged errors](../decisions/github-actions-per-reason-tagged-errors.md): a caller recovers with `catchTag("SigV4PathError", ...)` and lets `CryptoError` die without branching on `reason`. A SigV4 component holding a lone surrogate is caller input as well, so it is `SigV4EncodingError` (`component`, optional `subject`). A value `Fingerprint` cannot canonicalise is caller input too, so it is `FingerprintError` with `path` and `detail`, recovered with `catchTag("FingerprintError", ...)`. Malformed input to a verifier is not this package's error: `Hmac.verify` answers `false`, and the [`webhooks`](webhooks.md) presets turn that into their own typed reasons.

## Observability

Named `Effect.fn` spans on `Hmac.sign`, `Hmac.verify`, `SigV4.sign` and `Fingerprint.of`. `HttpRedaction` is pure and total and carries none. `Hash.digest` carries none either: it cannot fail, so it is not a fallible boundary. No key, secret or signature is ever annotated; the algorithm and the SigV4 region and service are.

## Testing

SigV4 is pinned to the AWS documented worked examples (the `AKIAIOSFODNN7EXAMPLE` key pair on 2013-05-24), lifted from intake's suite, plus the `github-actions` suite's canonical-request assertions. `Hash` is pinned byte for byte to `node:crypto`'s `createHash` over a fixture table (empty parts, lone and split surrogates, mixed bytes and strings) for every algorithm and encoding on both `Digest.layerWebCrypto` and `NodeCrypto.layerDigest`, and to the three intake archive keys as literals. HMAC is pinned to the RFC 4231 test vectors on `Mac.layerWebCrypto`, with a cross-check on `NodeCrypto.layerMac`; SigV4's documented examples run on both families. `ConstantTime.equal` is property-tested to agree with byte equality. `HttpRedaction` is tested by walking every string reachable from the redacted error through own properties (`Headers` and `UrlParams` included) as well as its renderings, with a positive control that the same walk finds the planted credentials on core's own error; each consuming package repeats that walk on its own error type. Fixtures carry a provenance README per [fixtures carry provenance](../conventions/fixtures-carry-provenance-readme.md).

## Consumers

- [`npm`](npm.md), [`runtimes`](runtimes.md) and [`jwt`](jwt.md): `HttpRedaction.cause` on every kept HTTP cause.
- [`github-actions`](github-actions.md): `S3BlobStore.layer` signs with `SigV4`, requiring `Mac.Mac` and `Digest.Digest`, which `ActionRuntime.layer` provides from `NodeCrypto`; `internal/sigv4.ts` is deleted. `OidcTokenIssuer`, the Twirp results client, the S3 `BlobStore` and `ToolInstaller.download` keep HTTP causes through `HttpRedaction.cause`, and `ToolInstallerError.subject` is the URL through `HttpRedaction.url`.
- [`images`](images.md): `ImageCacheKey.digest` is a `Sha256Hex` field, and `ImageBackend.layerDirectory` decodes every key through it.
- [`sbom`](sbom.md): `Sha256Digest` is `Sha256Hex` with statics that strip a `sha256:` prefix, so an in-toto subject digest lowers upper case like every other digest site.
- [`webhooks`](webhooks.md): every preset verifies through `Hmac` and `ConstantTime`, so every preset requires `Mac.Mac`.
- `savvy-web/build` intake: its S3 archive signs with `SigV4`, replacing `src/s3/SigV4.ts`, and its verifiers move onto `webhooks`. Its content-hash delivery ids can move onto `Hash.digest`, replacing `src/vendors/hash.ts`.

[^owner]: conversation with the repository owner
[^core-crypto]: `.repos/effect/packages/effect/src/crypto/index.ts`
[^core-digest]: `.repos/effect/packages/effect/src/crypto/Digest.ts`
[^core-mac]: `.repos/effect/packages/effect/src/crypto/Mac.ts`
[^actions-sigv4]: <https://github.com/spencerbeggs/effected/blob/e8990d4f/packages/github-actions/src/internal/sigv4.ts>
[^intake-sigv4]: <https://github.com/savvy-web/build/blob/main/intake/src/s3/SigV4.ts>
[^intake-hmac]: <https://github.com/savvy-web/build/blob/main/intake/src/vendors/hmac.ts>
