---
id: "0202"
title: "yaml: modify keeps the comment between a key and the value it replaces"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat\\.(modify|modifyResult|modifyToString|modifyToStringResult)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.modify` keeps a comment between a key and its value when it writes another value for the key: `k:`, `# c` and `- x`, with `7` at `["k"]`, gives `k:`, `# c` and `7`. It came back as `k: 7`.
- A comment behind an explicit key stays with the key too: `? x # c` and `: q`.
- The comment above an item of a flow list stays where the item gets another value, also above the first one (`[`, `# x` and `a]`) and above an entry without braces (`[a: 1]`).
- A comment inside a collection that is replaced still goes with it.
- `PnpmWorkspaceFile.write` of `@effected/pnpm` still drops the comments above the first entry of a block map or list it replaces whole. A comment between a key and a map in braces stays now: `overrides:`, `# c` and `{a: 1.0.0}`, written with another map, lost `# c`.
- The search finds the calls of `modify` and the code that uses `PnpmWorkspaceFile`, which edits through it. Remove a workaround that puts such a comment back; code that relied on `modify` to drop it must remove the comment itself.
