---
"@effected/engine": patch
---

## Bug Fixes

### `effected schema validate` keeps `$schema` for a union document

A document whose root is a `Schema.Union`, emitted as a root `anyOf` of `$ref`s whose branches each declare and require `$schema`, no longer has the payload's `$schema` stripped before validation. The check for a declared `$schema` now follows `anyOf` and `oneOf` members as well as `$ref` and `allOf`, so a valid payload is no longer reported as missing `$schema` in every branch.
