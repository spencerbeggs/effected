---
id: "0112"
title: "glob: a compiled GlobPattern exposes its options and a stable key, replacing a cache key built from the source and options by hand"
kind: adopt
shows: none
applies:
  "@effected/glob": ">=0.27.0"
  "@effected/app": ">=0.48.0"
  "@effected/cli-kit": ">=0.42.0"
  "@effected/config-file": ">=0.42.0"
  "@effected/lockfiles": ">=0.35.0"
  "@effected/tsconfig-json": ">=0.31.0"
  "@effected/walker": ">=0.38.0"
  "@effected/xdg": ">=0.35.0"
detect: ["Map<string, GlobPattern>", "\\.source[^;]*JSON\\.stringify\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["fine-patterns-key-well", "breaking-floor-effected-app", "breaking-floor-effected-cli-kit", "breaking-floor-effected-config-file", "breaking-floor-effected-lockfiles", "breaking-floor-effected-tsconfig-json", "breaking-floor-effected-walker", "breaking-floor-effected-xdg"]
closes: [1695]
---

A compiled `GlobPattern` in `@effected/glob` now exposes `options`, the `GlobPatternOptions` it was compiled with (empty for a pattern built with `make`, decoded, or compiled with none), and `key`, a stable string naming its source and effective options. Two patterns with the same source and effective options share a key whatever order the options were written in and whether a default was spelled out, so `{ dot: false }` keys as no options. Nothing breaks if you keep your own.

- **Where code keys a `Map` or cache of compiled patterns** by a string it builds from the source and a `JSON.stringify` of the options, key it by `pattern.key`. Treat the format as opaque and compare it whole.
- **Where code carries the options beside a compiled pattern** only to read them back, read `pattern.options`.

`@effected/glob` 0.27.0 leaves its version line, and `app`, `cli-kit`, `config-file`, `lockfiles`, `tsconfig-json`, `walker` and `xdg` peer on it, so each of their releases beside it requires glob 0.27.0: move them in the same install.

Check each shape against the installed `.d.ts`.
