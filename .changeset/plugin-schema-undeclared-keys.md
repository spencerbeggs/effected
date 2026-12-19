---
"@effected/ai-plugins": minor
---

## Features

* The schemastore reference covers `StructWithAdditional`, for a struct plus any other key that holds a given shape, and has a recipe for validating an instance against a JSON Schema document in a test.
* The `effect` skill's excess-keys page has a recipe that accepts a document and still names the keys it ignored, and the issue-diagnostics page opens with the core formatter for path and message pairs.

## Bug Fixes

* The excess-keys page no longer says that any rest on a struct switches excess checking off. A rest keyed by a pattern still rejects every key the pattern does not match, and a nested struct stays strict on its own.
