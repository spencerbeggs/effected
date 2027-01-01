---
id: "0245"
title: "lsp: LspWatchedFilesUnsupported is LspWatchedFilesUnsupportedError, its tag included"
kind: breaking
shows: behavioural
applies:
  "@effected/lsp": ">=0.18.0"
detect: ["(^|[^A-Za-z0-9_]|[\\\\][bnrt])LspWatchedFilesUnsupported([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- The failure of a refused file-watcher registration is `LspWatchedFilesUnsupportedError`. Its `_tag` and its schema identifier are `"LspWatchedFilesUnsupportedError"`. Its `capability` field and its message are unchanged.
- Replace `"LspWatchedFilesUnsupported"` in every string as well as the class in code: a `_tag` comparison, a `catchTag` or `catchTags` after `Effect.fromResult`, `instanceof`, a type such as `Result.Result<A, LspWatchedFilesUnsupported>`, and an import.
- A stale tag is not always a compile error. A `_tag` comparison on a value typed `unknown`, a tag inside a regular expression, or a tag matched in a test's expected text compiles and never matches again.
- The pattern finds the name on any line of code, whatever the position. It does not find the tag written in parts, or in a Markdown file.
- The module layout of the package changed in the same release, so the class is read as `LspWatchedFiles.LspWatchedFilesUnsupportedError`. Entry 0247 has the table.
- No other package of the kit fails with this error.
