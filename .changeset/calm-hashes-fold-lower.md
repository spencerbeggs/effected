---
"@effected/crypto": minor
---

## Features

### `Sha256Hex`

A branded schema for a SHA-256 digest as 64 hexadecimal characters. It accepts either case and decodes to lower case, so two spellings of one digest compare equal after decoding. The `Sha256Hex` type is the brand, for APIs that should not take an arbitrary string.

### `StableJson.encode` and `StableJsonError`

`StableJson.encode(value)` returns a `Result` holding strict, key-sorted JSON, or a `StableJsonError` naming the path and the reason when the value cannot be encoded, such as a `Date` or a cycle. Object keys sort, `undefined` properties drop, and anything that is not plain JSON is refused rather than coerced. `Fingerprint` behaves as before.
