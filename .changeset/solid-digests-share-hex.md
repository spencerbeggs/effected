---
"@effected/sbom": minor
---

## Breaking Changes

### `Sha256Digest` is now `@effected/crypto`'s `Sha256Hex`

`Sha256Digest` is built on `Sha256Hex` from `@effected/crypto`, so a digest from this package and one from the crypto and images packages are the same type. `@effected/crypto` is a new runtime dependency.

* Decoding accepts upper-case or mixed-case hex and lowers it. It used to reject it
* The brand is `"Sha256Hex"`, not `"Sha256Digest"`. Code that spelled the brand out must use `Sha256Hex`
* The exported JSON Schema pattern is `^[0-9A-Fa-f]{64}$`, where it was `^[0-9a-f]{64}$`

**Migration:** nothing to change for code that only passes digests through. A checksum file that prints upper-case hex now decodes to the same lower-case value the kit computes, so drop any `toLowerCase()` you added to work around the rejection. A consumer of the JSON Schema that relied on lower case only must read the wider pattern.
