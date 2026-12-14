---
id: "0090"
title: "images: ImageCacheKey's digest is a branded Sha256Hex, so ImageCacheKey.make needs a branded digest, and decoding accepts upper-case hex"
kind: breaking
shows: typed
applies:
  "@effected/images": ">=0.13.0"
detect: ["ImageCacheKey\\.make\\(", "new ImageCacheKey\\(", "ImageCacheKeyError"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["tidy-casing-hashes-agree"]
closes: [1700]
---

`ImageCacheKey` in `@effected/images/cache` now types `digest` as `Sha256Hex` from `@effected/crypto`, and takes its canonical JSON from `@effected/crypto`'s `StableJson`.

Check each match:

- **`ImageCacheKey.make({ digest, ... })` or `new ImageCacheKey(...)` with a plain `string` digest** stops compiling. Brand it with `Sha256Hex.make(hex)` where you computed it yourself, or decode it through the schema where it came from elsewhere, which also lowers it. Keys from `ImageCacheKey.fromParams` need no change.
- **Decoding a stored key with an upper-case or mixed-case digest now succeeds** and lowers it. It used to fail. A test that expects that rejection must change.
- **The `non-json` detail of `ImageCacheKeyError`** now comes from `StableJsonError`. A test or a message match on its old text must change; match on the error's fields instead.

Probed on 0.12.1 and the new release: decoding a key with 64 upper-case hex digits failed before and answers the lower-case digest now. Check each shape against the installed `.d.ts`.
