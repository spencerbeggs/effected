---
id: "0202"
title: "yaml: modify keeps the comment between a key and the value it replaces"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat\\.(modify|modifyResult|modifyToString|modifyToStringResult)([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.modify` keeps a comment between a key and its value when it writes another value for the key: `k:`, `# c` and `- x`, with `7` at `["k"]`, gives `k:`, `# c` and `7`. It came back as `k: 7`.
- A comment behind an explicit key stays with the key too: `? x # c` and `: q`.
- The comment above an item of a flow list stays where the item gets another value, also above the first one (`[`, `# x` and `a]`) and above an entry without braces (`[a: 1]`).
- A comment inside a collection that is replaced still goes with it.
- `PnpmWorkspaceFile.write` of `@effected/pnpm` does what it did: a map it replaces whole takes the comments above its first entry along.
- The search finds the calls of `modify`. Remove a workaround that puts such a comment back; code that relied on `modify` to drop it must remove the comment itself.
