---
id: "0097"
title: "crypto: Sha256Hex, a branded SHA-256 hex schema that lowers either case, and StableJson.encode, strict key-sorted JSON as a Result"
kind: adopt
shows: none
applies:
  "@effected/crypto": ">=0.10.0"
  "@effected/github-actions": ">=0.45.0"
  "@effected/runtimes": ">=0.24.0"
  "@effected/sbom": ">=0.24.0"
  "@effected/images": ">=0.13.0"
detect: ["\\[(0-9a-f|0-9a-fA-F|0-9A-Fa-f|a-f0-9)\\]\\{64\\}", "canonicalJson|stableStringify|json-stable-stringify"]
exclude: ["*.md", "**/dist/**", "dist/**", "*.json"]
changesets: ["calm-hashes-fold-lower"]
closes: [1700]
---

`@effected/crypto` adds two pure schemas and functions that the kit's own digest and cache-key code now shares. `github-actions`, `runtimes`, `sbom` and `images` take and answer `Sha256Hex` after this release, which is why this entry is keyed on them too: `Sha256Hex` reaches you through any of them.

- **`Sha256Hex`** is a branded schema for a SHA-256 digest as 64 hexadecimal characters. It accepts either case and decodes to lower case, so two spellings of one digest compare equal. Replace a private `/^[0-9a-f]{64}$/` check (and the `toLowerCase()` beside it) with it, and type a field that must hold a digest as `Sha256Hex` rather than `string`. Import it from `@effected/crypto`, which a consumer that reaches it only through another kit package must declare.
- **`StableJson.encode(value)`** answers a `Result` of strict, key-sorted JSON, or a `StableJsonError` naming the path and the reason (a `Date`, a cycle, anything that is not plain JSON). Object keys sort and `undefined` properties drop. Replace a hand-written canonical or sorted-key `JSON.stringify` used for hashing or comparing.

A JSON Schema or a generated document that states the lower-case pattern is excluded from the search; decide separately whether it should widen. Check each shape against the installed `.d.ts`.
