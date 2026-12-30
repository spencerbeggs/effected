---
id: "0199"
title: "yaml: comments that stand below one another keep their order"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/config-file": ">=0.48.0"
  "@effected/markdown": ">=0.47.0"
  "@effected/markdown-lint": ">=0.7.0"
  "@effected/pnpm": ">=0.12.0"
  "@effected/lockfiles": ">=0.40.0"
  "@effected/workspaces": ">=0.55.0"
  "@effected/changesets": ">=0.28.0"
  "@effected/github-actions": ">=0.48.0"
  "@effected/bundler": ">=0.17.0"
  "@effected/plugin": ">=0.21.0"
detect: ["(from|import\\()[[:space:]]*[\"']@effected/(yaml|config-file/yaml|markdown/yaml|markdown-lint|pnpm|lockfiles|workspaces|changesets|github-actions|bundler)(/[A-Za-z0-9]+)?[\"']"]
exclude: ["*.md"]
---

- `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` write the comments of a text in the order they stand. Two of them changed places where the first one stood at a lower column than the entries above it and the next one did not: `# one` at the start of the line above an indented `# two`, both below `k:` and `a: 1`, came back as `# two` and `# one`.
- The same goes for a comment on a line of its own above the comma of a flow collection, with another behind the comma. Both stand above the next entry.
- A comment behind the `:` of a key that is a list or a mapping stays behind it, with the value on the lines below: `: # c` above `- b`. It went below the last line of the value. In the nodes it is the `commentAfter` of the key.
- With `sortKeys` a comment moves with its key. The search finds the code that uses the package. Update a snapshot that holds such comments.
