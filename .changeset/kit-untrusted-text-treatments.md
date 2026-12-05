---
"@effected/kit": minor
---

## Features

### More ways to treat untrusted text

* `UntrustedText.line` takes `whitespace: "preserve"` to keep a line's inner spacing, and `invisible`, `escapes` and `spaces` options that choose to remove, reveal or keep invisible characters, escape sequences and non-ASCII spaces
* `UntrustedText.block` sanitises multi-line text under the same options
* `UntrustedText.revealed` returns the kept text and each reveal marker as separate spans, so a renderer can paint the markers
* `UntrustedText.marker(codePoint)` gives the marker text, `<U+202E>`, for one code point
