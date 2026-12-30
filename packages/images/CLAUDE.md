# CLAUDE.md — @effected/images

Image facts (format, MIME type, pixel dimensions) read from bytes with one typed
parse failure, plus a generated-image cache: `getOrGenerate` skips an expensive
renderer when the same parameters were already rendered.

**Design doc:** `@./okf/modules/images.md` — load before changing behavior; it is
the contract this package implements.

## Dependencies and IO

`effect` is the only peer. **Two runtime dependencies, `@effected/crypto`
(`workspace:^`, for its `Sha256Hex.Sha256Hex` schema) and `@effected/telemetry` (for
`CauseMessage.fromUnknown`), no other `@effected/*` edge, no
third-party runtime dependency, and no `node:` import anywhere under `src/`** (`TextEncoder` is
a global). `@effected/store`, `@effected/memfs` and `@effect/platform-node` are
devDependencies for tests only; no `src/` file imports them and no published
`.d.ts` names a store type. Never add `image-size` or any image library — the
readers are in-house. The key digest is core `Digest.digestHex(Digest.sha256, ...)`
with `Digest.Digest` (`effect/crypto`) in `R`; never `node:crypto`, never a hand-rolled hash.

## Modules

The root index holds one namespace line per module, and each module is also a
subpath (`@effected/images/<Module>`).

- `ImageFacts` — `ImageFacts`, `ImageParseError`, `decode`, `decodeResult`, and
  the types `Extension` and `MimeType`. Pure, no IO.
- `ImageFormat` — the format literal. `src/internal/formats.ts` holds the two
  tables, `EXTENSIONS` and `MIME_TYPES`; every extension and media type in the
  package, `ImageFacts.mimeType`'s schema and `layerDirectory`'s file names
  included, is read from them.
- `ImageCacheKey`, `ImageBackend`, `ImageCache` — the cache. They need
  `FileSystem`, `Path` and `Digest.Digest` in `R`; a Node app provides
  `NodeServices.layer` plus a digest layer (`Digest.layerWebCrypto` or
  `NodeCrypto.layerDigest`) — `NodeServices.layer` carries no crypto.

An error lives in the module that raises it. Engines and the format tables live
under `src/internal/`; only `index.ts` re-exports. The span
`effected.images.ImageFacts.fromBytes` belongs to `ImageFacts.decode`: leave its
spelling as it is.

## The sync rule

A surface with no IO and `R = never` ships a `*Result` primitive and derives its
`Effect` form with `Effect.fromResult`, adding only a span
(`ImageFacts.decodeResult` / `decode`). IO surfaces and
`ImageCacheKey.fromParams` (`Digest.Digest` in `R`) are `Effect` only. Never name a sync form `*Sync`.
The key constructor is `ImageCacheKey.fromParams`.

## Reader hardening

Readers never throw. Every length and offset is bounds-checked before it is
read, the JPEG segment walk and the AVIF box walk carry a step budget, and
nothing is allocated in proportion to a length read from the input. A PNG may
declare width up to 2^31-1; larger is `malformed`, never a `Schema` construction
throw. Segment payloads are skipped by length, so an EXIF thumbnail's own SOF
cannot be mistaken for the main image. A sweep asserts that no prefix of a valid
file is ever reported `malformed` (a short prefix is `truncated`).

## Cache policies

- A stored hit that fails to parse, or is outside `accept`, is a miss and is overwritten.
- Generated output that is empty, unparseable or outside `accept` is never stored.
- Backend errors are surfaced, never swallowed; the generator's own error passes through.
- The directory backend writes a temp file then renames (atomic); every key decodes
  through `@effected/crypto`'s `Sha256Hex.Sha256Hex`, so an upper- or mixed-case key is
  lowered and names the lower-case key's file, and a key that is not 64 hex
  digits is a defect so a key can never traverse a path.
- The directory backend accepts and ignores `tags`.
- `ImageBackend.layerNoop` stores nothing: `get` misses, `set` discards.
- `getOrGenerate` is generic in `const F`; the runtime is the same for every `F`.
- Keys are digest-only: SHA-256 hex of `salt + NUL + canonical JSON of the encoded params`;
  `namespace` becomes the backend tag and is not hashed.

## Build

Modules import their siblings relatively, and the build publishes one `.d.ts`
per module. The package has no `effected.toml`; the bundler's default `_base`
suppression applies. A clean build reports 0 warnings. A type a public
signature names that no entry exports is an error under CI: export it, write it
structurally, or derive it (`ImageFacts.Extension` is
`ImageFacts["extension"]`).

```bash
pnpm vitest run packages/images        # from the repo root
pnpm build --filter @effected/images
```

Tests live in `__test__/`, use `@effect/vitest` with `assert.*` (never
`expect`), and take `FileSystem` from `@effected/memfs`, never `layerNoop`. Gate
a build on `dist/prod/issues.json`'s `generatedAt` postdating your last edit.
