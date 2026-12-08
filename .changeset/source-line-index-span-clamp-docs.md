---
"@effected/source": patch
---

## Documentation

* `LineIndex.spanOf` documents that each end of the range is clamped as `positionAt` clamps an offset, so a range one character at the end of the text, or on the `\r` of a `\r\n`, can come back narrower than it went in, down to zero width. The span carries no flag: `rangeOf(spanOf(range))` equals `range` exactly when neither end was clamped, which is how a caller that must not show a zero-width span detects it
