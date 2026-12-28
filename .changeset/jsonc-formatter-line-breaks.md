---
"@effected/jsonc": patch
---

## Bug Fixes

- `JsoncFormatter` with no `eol` formats with the document's own line ending, so a CRLF file stays CRLF
- A bare carriage return, U+2028 and U+2029 count as line breaks when formatting, so a line comment ended by one keeps the text after it outside the comment and the output parses
- `JsoncFormatter.format` and `formatToString` accept options in the `JsoncFormattingOptionsLike` shape, without constructing a `JsoncFormattingOptions`

## Other

- With no `eol`, a document that mixes line endings can need more than one formatting pass to settle
