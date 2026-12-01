---
"@effected/toml": minor
---

## Breaking Changes

Parsing now refuses a raw lone surrogate in a document and fails with the new `LoneSurrogate` code, which `TomlLexErrorCode` gains. A document that parsed before with a lone surrogate now fails, and an exhaustive `switch` over `TomlLexErrorCode` must handle the new code.

## Features

* `TomlInsertTableOptions.comments` accepts `"next"` or `"anchor"` to choose where comments attach when a table is inserted
