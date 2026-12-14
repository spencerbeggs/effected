---
id: "0089"
title: "sbom: Sha256Digest is built on @effected/crypto's Sha256Hex, so its brand is Sha256Hex and decoding accepts and lowers upper-case hex"
kind: breaking
shows: typed
applies:
  "@effected/sbom": ">=0.24.0"
detect: ["Sha256Digest"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["solid-digests-share-hex"]
closes: [1700]
---

`Sha256Digest` in `@effected/sbom` is now built on `Sha256Hex` from `@effected/crypto`, so a digest from `sbom`, `crypto`, `images`, `runtimes` and `github-actions` is one type. `@effected/crypto` becomes a runtime dependency of `sbom`.

Check each match:

- **A type that spells the brand out** (`string & Brand<"Sha256Digest">`, or a `"Sha256Digest"` brand key) stops compiling: the brand is `"Sha256Hex"`. Use the `Sha256Digest` type or import `Sha256Hex` from `@effected/crypto`.
- **Decoding upper-case or mixed-case hex now succeeds** and answers the lower-case value. It used to fail. Drop a `toLowerCase()` added only to get past the rejection, and update a test that expects an upper-case digest to be refused.
- **The JSON Schema pattern** the schema exports is `^[0-9A-Fa-f]{64}$`, where it was `^[0-9a-f]{64}$`. A consumer of the generated schema that relied on lower case alone must read the wider pattern.

Code that only passes a digest through needs no change. Probed on 0.23.3 and the new release: decoding 64 upper-case hex digits failed before and answers the lower-case digest now. Check each shape against the installed `.d.ts`.
