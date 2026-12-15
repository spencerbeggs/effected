---
id: "0110"
title: "kit: ErrorText.withOutput renders any failure with the output its error keeps off message, replacing a hand-written messageWithOutput check"
kind: adopt
shows: none
applies:
  "@effected/kit": ">=0.24.0"
detect: ["\"messageWithOutput\"", "\\.messageWithOutput\\?\\.\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["tidy-errors-show-output"]
closes: [1689]
---

`ErrorText.withOutput(value)` in `@effected/kit` renders a failure as text with the output its error chose to keep off `message`: the value's own `messageWithOutput()` when it offers one (`GitCommandError`, `SigningFailedError`, `CommandFailedError`, `LspTestFailure` and the other kit errors that carry it), otherwise what `ErrorText.describe` renders. It reads the method by shape, and it reads an `Effect` `Cause` or `Exit` failure by failure. Nothing breaks if you keep your own.

- **Where code checks for the method itself** (`"messageWithOutput" in error`, `Predicate.hasProperty(error, "messageWithOutput")`, `error.messageWithOutput?.()`) and falls back to `describe` or `String(error)`, call `ErrorText.withOutput` instead.
- The output is not sanitised. Show it only in your own log, report or test diagnostic, never in a span or an error message a span records.

Check the shape against the installed `.d.ts`.
