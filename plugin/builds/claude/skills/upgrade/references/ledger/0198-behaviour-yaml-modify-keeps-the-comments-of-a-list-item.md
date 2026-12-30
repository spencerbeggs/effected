---
id: "0198"
title: "yaml: modify keeps the comment above a list item that gets another value"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat\\.(modify|modifyResult|modifyToString|modifyToStringResult)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.modify` keeps the comment and the blank line above a list item when it writes a mapping, a list or `null` in its place, as it did for a string, a number or a boolean. They were dropped: `- b`, `# x` and `- c`, with `{ z: 1 }` at `[1]`, came back without `# x`.
- The comment of an item with no value is kept above the new one. With `# c` behind the `-` of the first item of the list `a`, writing that item took the comment out.
- The comment behind a tag or an anchor with no value stays on the line of its key when the key gets a value: `a: !t # c`.
- A comment behind the value that is replaced goes with that value, as before, unless both are a string, a number or a boolean on one line and the old one has no tag and no anchor: `- a # c` with `"new"` at `[0]` gives `- new # c`, as before too. The search finds the calls of `modify` and the code that uses `PnpmWorkspaceFile`, which edits through it. Remove a workaround that puts such a comment back.
