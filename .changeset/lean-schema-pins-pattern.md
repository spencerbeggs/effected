---
"@effected/crypto": minor
---

## Bug Fixes

* `Sha256Hex` no longer publishes `minLength: 32` and `maxLength: 64` in its JSON Schema. Core's length check wrote half the real length (JSON Schema counts code points, JavaScript counts UTF-16 units), so every consumer's document carried a loose and misleading bound. The pattern alone pins the length, and an input of the wrong length now fails as a pattern mismatch. A package that publishes a document containing `Sha256Hex` sees it change on the next `effected schema build`
