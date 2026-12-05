---
id: "0055"
title: "UntrustedText.block, revealed and marker, and line options that keep spacing or reveal characters"
kind: adopt
shows: none
applies:
  "@effected/kit": ">=0.20.0"
detect:
  - "UntrustedText\\.(line|verbatim)\\("
  - "\\\\p\\{C[cf]\\}"
exclude:
  - "**/__test__/**"
  - "*.md"
closes: [1583]
changesets: ["kit-untrusted-text-treatments"]
---

Consider these where the search finds `UntrustedText.line` called once per line of a multi-line text, a wrapper that restores spacing `line` collapsed, or a hand-written class that strips control and format characters. The defaults of `UntrustedText.line` and `UntrustedText.verbatim` are unchanged. Check each against the installed package's `.d.ts`.

- `UntrustedText.line(text, { whitespace: "preserve" })` keeps a line's inner runs of spaces, for column-aligned text. Line breaks and tabs still become a space each, and the result is still one line.
- `UntrustedText.block(text, options)` treats multi-line text: line feeds and CR LF line ends are kept, nothing is collapsed, trimmed or capped, and private-use code points and U+2800 are kept. It replaces a split, a `line` per piece and a join.
- `invisible: "reveal"` on `line` or `block` writes each character the default would remove or replace as an ASCII marker, `<U+202E>`, so a reader sees it was there. `block` also takes `invisible: "keep"` for text the program vouches for.
- `escapes: "reveal"` marks the control characters of an escape sequence, and `spaces: "reveal"` marks a space that is not U+0020 but draws like one.
- `UntrustedText.revealed(text, options)` returns the same result in pieces, kept text and each marker apart with its code point, for a renderer that paints the markers.
- `UntrustedText.marker(codePoint)` gives the marker text for one code point.
- `Fmt.sanitize` in `@effected/cli-kit` now runs `UntrustedText.block`, so the earlier advice that it leaves invisible characters alone no longer holds; that change has its own entry.
