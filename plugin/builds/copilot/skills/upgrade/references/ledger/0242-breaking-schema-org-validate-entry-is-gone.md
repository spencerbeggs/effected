---
id: "0242"
title: "schema-org: the ./validate entry is gone, and Conformance and Vocabulary are on the root and on subpaths of their own"
kind: breaking
shows: typed
applies:
  "@effected/schema-org": ">=0.19.0"
detect: ["@effected/schema-org/validate([^A-Za-z0-9_-]|$)"]
exclude: ["*.md"]
---

- `@effected/schema-org/validate` no longer resolves, and there is no alias for it. The typecheck, the bundler and Node each fail on the import (`ERR_PACKAGE_PATH_NOT_EXPORTED`).
- Import `Conformance` and `Vocabulary` from `@effected/schema-org`, or each from its own subpath, `@effected/schema-org/Conformance` and `@effected/schema-org/Vocabulary`. Check the names against the installed `.d.ts`.
- The issues a graph gets, their order, their messages and the vocabulary release are unchanged.
- The old entry also gave the graph types (`NodeRef`, `Person`, `JsonLdNode` and the rest) as types only. Import those from the root too, where they are values.
- The vocabulary table is about 73 KB. A bundler still leaves it out of a consumer that uses neither module. Code that runs unbundled now loads it with the root, so a program that only builds documents imports `@effected/schema-org/JsonLdDocument`, which does not reach it.
- No pattern finds a specifier put together at run time, or a path alias that maps to `validate.js` inside the package. Search for `schema-org` in the build and test configuration too.
- No other package of the kit re-exports these names.
