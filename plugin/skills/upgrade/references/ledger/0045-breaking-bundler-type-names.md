---
id: "0045"
title: "bundler: PortableTsconfig comes from tsconfig-json, and two types are renamed"
kind: breaking
shows: typed
applies:
  "@effected/bundler": ">=0.16.0"
detect: ["[{, ](PortableTsconfig|ResolvedTsconfig|ExtractOptions|ResolvedCompilerOptions)[ ,}].*from ['\"]@effected/bundler['\"]"]
exclude: ["*.md"]
closes: ["#1835"]
changesets: ["bundler-duplicated-type-names"]
---

- `@effected/bundler` no longer exports `PortableTsconfig`. Import it from `@effected/tsconfig-json`, which `resolvePortableTsconfig` now returns. Its two fields are `readonly` and its `$schema` is a literal, so remove any code that mutates the result or builds one with another `$schema`.
- `ResolvedCompilerOptions` is removed. Write `Record<string, unknown>` where you named it.
- `ResolvedTsconfig` from the bundler is `DtsResolvedTsconfig`, and `ExtractOptions` is `ExtractEntriesOptions`. Both keep their shape. Rename each import and use.
- `ResolvedTsconfig` from `@effected/tsconfig-json` and `ExtractOptions` from `@effected/github-actions` keep their names.
- The pattern finds single-line imports. Read every multi-line import from `@effected/bundler` for the four names.
