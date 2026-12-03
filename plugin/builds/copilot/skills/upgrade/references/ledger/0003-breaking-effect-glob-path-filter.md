---
id: "0003"
title: "effect: FileSystem.glob takes one PathFilter.Input; its exclude option is gone"
kind: breaking
shows: typed
applies:
  "effect": ">=4.2.0"
detect: ["\\.glob\\(", "glob: *\\("]
---

`FileSystem.glob(input, { root })` now takes a single `PathFilter.Input` (a pattern, a list of patterns and rules, or a built `PathFilter`) instead of a pattern plus options. The `exclude` option is gone: a call passing it fails to compile.

- Rewrite `fs.glob("**/*.ts", { root, exclude: ["**/*.test.ts"] })` as a list with `!` exclusions: `fs.glob(["**/*.ts", "!**/*.test.ts"], { root })`. A list holding any including pattern is a selection, which drops the paths no rule decides.
- A hand-written `FileSystem` double that implements `glob` itself takes the new input type. Prefer `FileSystem.make`, which derives `glob` from `readDirectoryEntries`, and `@effected/memfs` in tests.
- To filter by an ignore file, build the filter with the new `IgnoreFile` parsers (`.gitignore`, `.dockerignore`) and pass it to `glob`; `PathFilter.match` and `PathFilter.excludes` test a path without the filesystem.

`PathFilter` is `@stability unstable` and `IgnoreFile` `@stability experimental`. Check them against the installed `effect` `.d.ts`.
