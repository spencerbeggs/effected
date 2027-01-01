---
id: "0244"
title: "lsp: LspTestFailure is LspTestError, its tag included"
kind: breaking
shows: behavioural
applies:
  "@effected/lsp": ">=0.18.0"
detect: ["(^|[^A-Za-z0-9_]|[\\\\][bnrt])LspTestFailure([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- The error that `LspProbe.initialize` and the reads of an `LspProcess` fail with, from `@effected/lsp/testing`, is `LspTestError`. Its `_tag` and its schema identifier are `"LspTestError"`. Its fields, its reasons, its messages and `messageWithOutput()` are unchanged.
- Replace `"LspTestFailure"` in every string as well as the class in code: `Effect.catchTag("LspTestFailure", ...)`, a key of `catchTags`, `error._tag === "LspTestFailure"`, `instanceof LspTestFailure`, a type such as `Effect.Effect<void, LspTestFailure>`, and an import.
- A stale tag is not always a compile error. A `_tag` comparison on a value typed `unknown`, a tag inside a regular expression, or a tag matched in a test's expected text compiles and never matches again.
- The pattern finds the name on any line of code, whatever the position. It does not find the tag written in parts, such as `"Lsp" + "TestFailure"`, or in a Markdown file.
- The module layout of the package changed in the same release, so the class is imported as `LspTestError` from `@effected/lsp/testing` and read as `LspTestError.LspTestError`. Entry 0247 has the table.
- No other package of the kit fails with this error. `McpTestFailure` in `@effected/mcp-kit/testing` is another class and keeps its name.
