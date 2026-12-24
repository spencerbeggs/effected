---
"@effected/bundler": patch
---

## Bug Fixes

- `effected action build` no longer fails a strict or CI build with `BUNDLE_CONTROL_BYTES` when a bundled dependency's literal ends up holding a raw control character, as happened to any action bundling `@effected/git`. The minifier can fold `String.fromCodePoint(30)` back into a literal holding the raw byte, which no source change could prevent
- Bundles now spell every control character other than tab, newline and CR, and DEL, in a string, an untagged template or a regular expression as a `\xNN` escape, and the source map is adjusted to match. A regular expression that held the raw byte matches the same text, but its `source` now shows the escape
- `BUNDLE_CONTROL_BYTES` now reports only what cannot be escaped, a comment or the text of a tagged template, and its message and hint say how to fix each
