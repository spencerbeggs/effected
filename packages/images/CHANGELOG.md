# @effected/images

## 0.14.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.12.1 | 0.12.2 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.14.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.12.0 | 0.12.1 |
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

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.13.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.10.0 | 0.11.0 |

## 0.13.0

### Breaking Changes

- `ImageCacheKey` now types its digest as `Sha256Hex` from `@effected/crypto` and takes its canonical JSON from `StableJson`.

- An upper-case or mixed-case digest is now accepted and lowered. It used to be rejected

- `ImageCacheKey.make({ digest })` needs a branded `Sha256Hex`, so passing a plain `string` is a type error

- The `non-json` detail of `ImageCacheKeyError` now comes from `StableJsonError`

- **Migration:** brand the digest where you build the key. A digest you did not compute yourself should go through the schema, which also lowers it. [#1716][#1716]

```ts
import { Sha256Hex } from "@effected/crypto";

const digest = Sha256Hex.make(hexFromYourHasher);
```

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | added | — | 0.10.0 |

[#1716][#1716]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1716]: https://github.com/spencerbeggs/effected/pull/1716

## 0.12.1

### Bug Fixes

#### No control character reaches a consumer's bundle as a raw byte

- A control character that the source spells as an escape can come out of a bundler as the raw byte. rolldown writes most C0 controls and DEL in a string literal raw, and from 1.5.0 its minifier writes every control in a template raw, `\0` included. A NUL byte makes git treat a committed bundle, such as a GitHub Action's `dist`, as binary, and a text lint refuses any of them.

- Every control character these packages need is now built at run time with `String.fromCodePoint`: the NUL separators of internal keys and of `git`'s `-z` input, the ESC of SGR colours and OSC 8 links, the record and unit separators of `git log` and `git stash list` output, and DEL and ETX in key handling. The strings they make are the same as before, so every key, cache key, hash input and colour sequence is unchanged. [#1682][#1682]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.12.0

### Breaking Changes

#### Span names and attribute keys carry the `effected.images` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.images.Module.operation`: `ImageBackendDirectory.get` is now `effected.images.ImageBackendDirectory.get`. Span attributes and log annotations move to `effected.images.<snake_case>` keys, or to an unprefixed OpenTelemetry semantic-convention key where one fits.

- `hit`, `format` and `namespace` are now `effected.images.hit`, `effected.images.format` and `effected.images.namespace`

- **Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute or log annotation by key must use the new names. Prefix each old span name with the package segment shown above.

### Features

- New metric `effected.images.cache.lookups`, a counter of cache lookups tagged `hit` [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.11.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

## 0.10.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.9.0

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.8.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported.

#### Digest replaces Crypto

- `ImageCacheKey.fromParams` now requires `Digest.Digest` (from `effect/crypto`) instead of `Crypto`, and `ImageCacheKeyError.reason` loses `"digest"`, which can no longer occur; a `case "digest"` stops compiling. The `./cache` entry is no longer satisfied by `NodeServices.layer` alone: add `NodeCrypto.layerDigest` beside it. Cache keys are byte-identical to before. [#1168][#1168]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.7.0

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

## 0.6.2

### Bug Fixes

- The internal cause-message helper no longer throws when an error's `message` or `cause` getter (or a proxy trap) throws; that node is read as having no message. [#1111][#1111]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1111]: https://github.com/spencerbeggs/effected/pull/1111

## 0.6.1

### Bug Fixes

- `ImageBackendError.message` joins the cause chain nearest-first with a bounded, guarded read. When the cause carries no message, the `: <detail>` suffix is omitted instead of showing `String(cause)`. [#1091][#1091]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1091]: https://github.com/spencerbeggs/effected/pull/1091

## 0.6.0

### Breaking Changes

- `ImageBackendError` has a new required field, `reason`, which is `"backend"` or `"unsupported-content-type"`. `layerDirectory` and `layerFrom` set it themselves; a hand-written `ImageBackend` or test double must pass it. [#1066][#1066]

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

## 0.1.2

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.1.1

### Maintenance

- Republished to re-verify the package's npm trusted publishing setup. No code changes. [#986][#986]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#986]: https://github.com/spencerbeggs/effected/pull/986

## 0.1.0

### Features

#### Image facts from bytes

- `ImageFacts` reads the format, MIME type and pixel dimensions of a PNG, JPEG, GIF, WebP or AVIF file straight from its header. The readers are in-house, so the package has no runtime dependency beyond `effect` and replaces `image-size` for consumers.

```ts
import { ImageFacts } from "@effected/images";
import { Result } from "effect";

declare const bytes: Uint8Array;

const result = ImageFacts.fromBytesResult(bytes);
if (Result.isSuccess(result)) {
  const { format, mimeType, width, height } = result.success;
  const file = `card.${result.success.extension}`;
}
```

- `ImageFacts.fromBytesResult` is the synchronous primitive and returns a `Result`; `ImageFacts.fromBytes` is the same read as an `Effect`.
- `mimeType` is a literal union of the five media types, and the `extension` getter returns `jpg` for `jpeg` and the format name otherwise.
- `ImageFormat` is the `png | jpeg | gif | webp | avif` union; `ImageMimeType` and `ImageExtension` are exported as types.
- Unreadable bytes fail with one `ImageParseError` whose `reason` is `unrecognized`, `truncated` or `malformed`. The readers never throw and bound every length and walk they perform.

#### Generated-image cache at `@effected/images/cache`

- `ImageCache.getOrGenerate` skips an expensive renderer, such as an Open Graph card generator, when the same parameters were already rendered.

- `ImageCacheKey.fromParams` derives a SHA-256 key from a salt and the canonical JSON of your schema-encoded parameters, using core `Crypto`. Failures are `ImageCacheKeyError`.

- `ImageCache.getOrGenerate(key, generate, { accept })` returns the bytes, their `ImageFacts` and whether it was a `hit`. Passing `accept` narrows the result's `facts.format` to the accepted formats.

- A stored entry that no longer parses, or whose format is outside `accept`, is treated as a miss and overwritten. A generated result that is empty, unparseable or outside `accept` fails with `ImageGenerateError` and is never stored.

- `ImageBackend` is the storage port: `layerDirectory` writes through a temp file and an atomic rename, `layerFrom` adapts any structurally matching store such as the `Cache` from `@effected/store`, and `layerNone` stores nothing for when caching is switched off. Failures are `ImageBackendError`. [#977][#977]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#977]: https://github.com/spencerbeggs/effected/pull/977
