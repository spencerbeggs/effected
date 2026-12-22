---
"@effected/glob": patch
---

## Bug Fixes

Matching now follows minimatch 11.0.21.

- A path portion that is exactly `?()` or `*()` is literal text, like `+()` and `@()`. `*()` no longer matches `abc()`, and `hasMagic` is `false` for it
- `GlobPattern.unescape` removes every bracket escape in a run: `[*][?]` gives `*?`, not `*[?]`. It also unescapes a bracket after an escaped backslash or a line break, and one that holds an emoji or another astral character
- With `optimizationLevel: 2` and `dot`, `{.,*}/a` matches `./a` and `{..,*}/a` matches `../a`
- With `optimizationLevel: 2`, a `..` in the path removes a directory that is named `**`, so `a` matches `a/**/..`
- With `optimizationLevel: 2` on `win32`, a `//./` device path is no longer read as a UNC path, so `//share/*` does not match `//./share/x`
