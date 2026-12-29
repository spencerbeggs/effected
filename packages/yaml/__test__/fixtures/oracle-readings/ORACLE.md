# Readings of what the kit writes

- Oracle: `yaml@2.9.1`, `parseDocument` with its defaults, then `toJS`.
- Authored 2026-12-29 in a scratch script outside the test run. The package is no dependency of this suite.
- `reads` is what the oracle read from the text beside it, so the text is known to be readable by more than the kit's own reader.
- `indent.json`: each value written at an `indent` and `indentSequences`, and written into a list by an edit.
- `block-scalar-end.json`: each header over zero to three blank lines, the text after a format, and after an edit that sets `b` to 2. The oracle read all three alike but for that `b`.
- `flow-comments.json`: each nested flow collection with a comment, the text a format gives, and what the oracle read from both, which was the same.
- When the writer's layout changes on purpose, read the new text with the oracle before you change a row. Never fill `reads` from the kit's own reader.
