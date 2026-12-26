---
id: "0040"
title: "bundler: the JsxConfig schema class is JsxBuildConfig"
kind: breaking
shows: typed
applies:
  "@effected/bundler": ">=0.16.0"
detect: ["JsxConfig[^A-Za-z].*@effected/bundler\""]
exclude: ["*.md"]
closes: ["#1822"]
changesets: ["bundler-build-config-error-rename"]
---

- `@effected/bundler` renames the schema class for the `jsx` table of `effected.toml` from `JsxConfig` to `JsxBuildConfig`, with its Schema identifier. Rename the import. Also read every multi-line import from `@effected/bundler`, which the pattern does not find.
- `@effected/tsconfig-json`'s `JsxConfig` and the bundler's `ResolvedJsxConfig` keep their names. No `effected.toml` key and no generated schema document changes.
