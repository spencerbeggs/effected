---
"@effected/kit": minor
---

## Features

### `UntrustedText`

A new `UntrustedText` module renders text from outside the process into one safe line. `UntrustedText.line` bounds and cleans a value for display, `UntrustedText.verbatim` keeps it exact, and character-class predicates classify the characters it removes.

Closes #1566, with the `@effected/mcp-kit` change.
