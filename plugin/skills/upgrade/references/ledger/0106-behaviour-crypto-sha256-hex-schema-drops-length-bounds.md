---
id: "0106"
title: "crypto: Sha256Hex's JSON Schema no longer carries minLength 32 and maxLength 64, so a published schema document changes on the next build"
kind: behaviour
shows: behavioural
applies:
  "@effected/crypto": ">=0.11.0"
  "@effected/sbom": ">=0.24.1"
detect: ["\"?maxLength\"?: ?64", "\"?minLength\"?: ?32"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["lean-schema-pins-pattern"]
closes: []
---

`Sha256Hex` in `@effected/crypto` (and `Sha256Digest` in `@effected/sbom`, built on it) used to publish `minLength: 32` and `maxLength: 64` beside its pattern in JSON Schema output: half the real length at the low end, because JSON Schema counts code points and JavaScript counts UTF-16 units. It now publishes the pattern alone, which pins the length. Decoding accepts and refuses the same values; an input of the wrong length now fails as a pattern mismatch instead of a length check.

Check each match:

- **A committed JSON Schema document** that contains a `Sha256Hex` field changes on the next `effected schema build` (or your own generator), and `effected schema check` reports it as drift until you rebuild and commit it.
- **A test that asserts the generated schema** carries the two bounds, or that a short digest fails a length check by name, needs the new shape.
