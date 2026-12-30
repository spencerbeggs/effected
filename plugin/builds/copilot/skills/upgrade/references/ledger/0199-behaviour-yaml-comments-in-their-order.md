---
id: "0199"
title: "yaml: comments that stand below one another keep their order"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` write the comments of a text in the order they stand. Two of them changed places where the first one stood at a lower column than the entries above it and the next one did not: `# one` at the start of the line above an indented `# two`, both below `k:` and `a: 1`, came back as `# two` and `# one`.
- The same goes for a comment on a line of its own above the comma of a flow collection, with another behind the comma. Both stand above the next entry.
- A comment behind the `:` of a key that is a list or a mapping stays behind it, with the value on the lines below: `: # c` above `- b`. It went below the last line of the value. In the nodes it is the `comment` of the pair, see 0213.
- With `sortKeys` a comment moves with its key. The search finds the code that uses `YamlFormat`, `YamlDocument` or `PnpmWorkspaceFile`. Update a snapshot that holds such comments.
