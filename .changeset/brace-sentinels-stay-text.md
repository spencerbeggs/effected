---
"@effected/glob": patch
---

## Bug Fixes

### Brace expansion's sentinels hold no control character

Brace expansion marks an escaped `\{`, `\}`, `\,`, `\.` or `\\` with a sentinel while it scans, and each sentinel used to open and close with NUL. rolldown 1.5.0, minifying, writes a template's `\0` escape as a raw NUL byte, so an action that bundled `@effected/glob` carried NUL bytes in its committed `dist`. Git then treats the bundle as binary and hides its diff from review, and a text lint refuses the file. The sentinels now open and close with U+E000, a private-use code point that is text whether a bundler writes it raw or escaped. Each still carries its random part, so no input can forge one, and every expansion answers as before.
