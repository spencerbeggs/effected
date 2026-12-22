---
id: "0136"
title: "glob: a portion that is exactly ?() or *() is literal text, and unescape removes adjacent bracket escapes"
kind: behaviour
shows: behavioural
applies:
  "@effected/glob": ">=0.27.2"
detect: ["(^|[\"'`/])[?*][(][)]([\"'`/]|$)", "GlobPattern\\.unescape"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["glob-minimatch-11-0-21"]
---

`@effected/glob` follows minimatch 11.0.21, which changes a few answers. None is visible to the compiler.

- **Where a pattern has a path portion that is exactly `?()` or `*()`**, it matches only that text. To match any name that ends in `()`, write `*\(\)`.
- **Where you call `GlobPattern.unescape`** on text with adjacent bracket escapes, every escape is removed: `[*][?]` gives `*?`, where it gave `*[?]`. Drop a workaround that unescaped twice.
- **Where you set `optimizationLevel: 2`**, check the tests that cover `.` and `..` in patterns or paths, and win32 `//./` device paths.
