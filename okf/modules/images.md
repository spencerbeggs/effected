---
type: Module
title: "@effected/images"
description: Image facts read from bytes with one typed parse failure, plus a generated-image cache keyed by a Schema-encoded parameter object.
status: draft
x-okfit-kind: package
resource: ../../packages/images
x-okfit-layer: L1
tags:
  - architecture
  - performance
generated:
  by: "okfit/claude-code"
  at: 2026-12-27T04:40:19Z
x-okfit-integrity:
  generated:
    body: 592bedb903d7bdee
---

# `@effected/images`

`@effected/images` reads format, MIME type and pixel dimensions from image bytes, with the parse failure typed once, and offers a cache that answers "have I already generated an image from these parameters?" so a build stops re-running an expensive renderer on every run.

## Tier and dependencies

Boundary tier: the `./cache` surface does IO with `FileSystem` and `Path` in `R`, so the package is boundary. `peerDependencies` is `effect` alone. It has two runtime dependencies: [`@effected/telemetry`](telemetry.md), for the guarded `causeMessage` read, and [`@effected/crypto`](crypto.md) (`workspace:^`, a regular dependency rather than a peer because a brand is a type, not a shared instance), for the `Sha256Hex` schema the cache key and the directory backend validate digests with; it has no third-party runtime dependency. [`@effected/store`](store.md) and [`@effected/memfs`](memfs.md) are devDependencies for tests only, and `@effect/platform-node` is a devDependency supplying `NodeCrypto.layer` for tests. No published declaration names a store type; see [the structural port decision](../decisions/image-backend-is-a-structural-port.md). The format readers are in-house, per [the in-house readers decision](../decisions/image-formats-read-in-house.md).

## Subpath layout

| Subpath | Exports | Surface |
| --- | --- | --- |
| `.` | `ImageFacts`, `ImageFormat`, `ImageParseError`; types `ImageExtension`, `ImageMimeType` | pure, no IO |
| `./cache` | `ImageCache`, `ImageCacheKey`, `ImageCacheKeyError`, `ImageBackend`, `ImageBackendError`, `ImageGenerateError` | boundary |

The package follows the [module-per-concept layout](../conventions/module-per-concept-layout.md): one `src/<Concept>.ts` per exported concept, only the two entrypoints re-export, and engines live in `src/internal/`.

## API

- `ImageFormat` is the literal union `png | jpeg | gif | webp | avif`.
- `ImageFacts` is a `Schema.Class` with `format`, `mimeType` (derived from `format` by the readers, stored so it survives encode and decode), and positive-integer `width` and `height` as stored in the file. `mimeType` is a `Schema.Literals` of the five media types, built from the internal `MIME_TYPES` table so the two cannot drift; its union is exported as `ImageMimeType`. The `extension` getter returns the conventional file extension (`ImageExtension`: `jpg` for `jpeg`, the format name otherwise), read from the internal `EXTENSIONS` table, the only format-to-extension mapping in the package. It is a getter, not a field, so it is absent from the encoded form. Its return type is written as a literal union rather than named, because a named alias would be one more root symbol the `./cache` self-reference reaches; `ImageExtension` is derived from the getter instead. `ImageFacts.fromBytesResult` is the engine and `ImageFacts.fromBytes` is derived from it.
- `ImageParseError` is a tagged error with `reason` of `unrecognized`, `truncated` or `malformed` and an optional `format` once a signature matched. A consumer expresses its policy as one `catchTag`.
- `ImageCacheKey.fromParams(schema, params, { salt, namespace })` encodes `params` through the schema, serializes them canonically (keys sorted recursively), and digests `salt`, a NUL byte and the canonical text. The key carries `digest`, `salt` and `namespace`; the namespace becomes the backend tag and is not part of the digest. `salt` is the caller's generator identity, so a template change bumps it and every old key misses. `ImageCacheKeyError.reason` is `encode` or `non-json`; core's digest cannot fail with a typed error, so there is no digest reason.
- `ImageBackend` is the port: `get(key)` and `set({ key, value, contentType?, tags? })`, failing with `ImageBackendError`, whose required `reason` is `backend` (the store underneath failed) or `unsupported-content-type` (a `set` the directory backend has no extension for). `backend` names the source rather than file IO because `layerFrom` wraps any source failure under it. `layerDirectory` stores `<directory>/<key>.<ext>` through a temp file and rename, accepts and ignores `tags`, decodes every key through `@effected/crypto`'s `Sha256Hex`, so an upper- or mixed-case key is lowered and names the same file as its lower-case spelling (before issue #1700 it was refused), and treats a key that is not 64 hex digits as a defect so a key can never become a path traversal. `layerDirectory` derives its content-type-to-extension mapping from `EXTENSIONS`. `layerNone` is a `Layer.Layer<ImageBackend>` whose `get` always misses and whose `set` discards: "the cache is off", so a consumer keeps one `getOrGenerate` code path. `layerFrom` adapts any structurally matching service.
- `ImageCache.getOrGenerate(key, generate, { accept? })` returns `{ bytes, facts, hit }`. It is generic in `const F extends ImageFormat`, defaulting to every format, so `ImageCacheResult<F>` types `facts.format` as the accepted formats; `GetOrGenerateOptions<F>` carries the same parameter. A hit whose stored bytes no longer parse, or whose format is outside `accept`, is treated as a miss and overwritten. A generator result that is empty, unparseable or outside `accept` fails with `ImageGenerateError` and nothing is stored. Backend errors are surfaced, never swallowed, and the generator's own error passes through untouched.

## The sync rule

Every surface that does no IO ships a `*Result` sync primitive and derives its `Effect` form from it, adding only the span; surfaces that do IO are `Effect` only. This is the [sync-primitive policy](../conventions/sync-primitive-policy.md) applied package-wide, named `*Result` and never `*Sync`. `ImageBackend` and `ImageCache` cannot be sync because the platform `FileSystem` is async underneath. `ImageCacheKey.fromParams` is `Effect`-only with `Digest.Digest` in `R`, which is outside the rule by the policy's own test, and no sync caller is lost since a key exists only to be handed to `getOrGenerate`.

## Core primitives

Verdict at the site, per [the require-in-R default](../conventions/require-in-r-default.md): the key digest adopts core `Digest.digestHex(Digest.sha256, ...)` with `Digest.Digest` (`effect/crypto`) in `R`, and `effect/encoding/Hex` for the hex form. It passes the three shape checks. It is not a sync site, because its only consumer, `getOrGenerate`, is effectful. It is not a stream, because the input is a short canonical string. Hex is only encoded, never decoded. `NodeServices.layer` provides `FileSystem` and `Path` but no crypto, so a Node application wires the `./cache` surface with `NodeServices.layer` plus a digest layer (`Digest.layerWebCrypto` or `NodeCrypto.layerDigest`). Core `Digest` is marked `@stability unstable`, so a change to it surfaces at an Effect advance. Canonical JSON is `@effected/crypto`'s `StableJson.encode` (sorted keys, undefined members dropped, any `Date`, class instance, non-finite number or `undefined` array element refused, nesting capped at 256), which replaced the package's private copy: core has none, `@effected/schemastore`'s `CanonicalJson` is a file formatter that preserves insertion order and never sorts keys, and `Fingerprint`'s drift rules accept a `Date` and write an `undefined` array element as `null`, which would let two different params share a key. A hand-rolled SHA-256, `node:crypto` and Effect's `Hash` were rejected. Core `PersistedCache` and `KeyValueStore` were also considered as the storage backend and rejected; see [the backend decision](../decisions/image-backend-is-a-structural-port.md).

## Build and the self-reference

Cache-side modules name root types through a type-only `import type * as Images from "@effected/images"` and import runtime values relatively, the `cli-kit` and `jsonl` pattern, with `dtsExternals` set so `cache.d.ts` refers to the root's types. The bundler's second API Extractor pass resolves that self-reference to the package's built declarations, so a clean build reports 0 warnings; the [deprecated gotcha](../gotchas/self-reference-api-extractor-pass-looks-clean-when-it-crashes.md) records the earlier `ae-wrong-input-file-type`. `effected.toml` carries one narrow suppression for it besides the house `_base` one: `ae-forgotten-export` for exactly three messages, the `Images` namespace and the two root types the self-reference reaches, `ImageFacts` and `ImageParseError`, reported against `cache.d.ts`. Only the `Images` entry appears in `issues.json`'s `suppressed` array; the other two carry no file or line and are not listed once suppressed, yet a cold build with the pattern narrowed to `Images` reports both as ciFatal warnings, so all three alternatives are load-bearing. A new named root type reachable from `./cache` would surface as a fourth; keep such types structural or derived rather than widening the pattern.

## Observability

Spans are `effected.images.<Module>.<operation>`. `ImageCache.getOrGenerate`
annotates `effected.images.hit` and counts each lookup in
`effected.images.cache.lookups`, tagged `hit` (`src/internal/metrics.ts`).

## Hardening

Per the [input-hardening standards](../conventions/input-hardening-standards.md), readers bounds-check every offset and length, never throw, carry a step budget on the JPEG segment walk and the AVIF box walk, and allocate nothing in proportion to a length read from the input. In the AVIF reader only a top-level box may be `truncated`; a nested box that overruns its complete parent is `malformed`. The directory backend rejects inherited object keys as content types with `Object.hasOwn`.

## Excluded

SVG (no intrinsic pixel size), BMP, ICO, TIFF, HEIC, JPEG XL, EXIF orientation, any image transformation, and cache eviction or TTL in the directory backend. A remote image check (`./remote`, `HttpClient` in `R`) is anticipated and out of scope for the first release; the layout leaves room for it. Dependencies and tiers follow the [dependency policy](../conventions/dependency-policy.md).

## Dogfood consumers

[tsdoctor](../consumers/tsdoctor.md) adopts `ImageFacts` in its bundle-asset sizing (sync) and its Open Graph service (Effect), and [systems](../consumers/systems.md) adopts `ImageFacts` and `ImageCache` with the directory backend in its generated Open Graph image writer; both drop `image-size`. A store-backed wiring for systems is the follow-on.
