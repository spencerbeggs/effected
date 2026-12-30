---
id: "0204"
title: "yaml: the formatter keeps a blank line at a tag, an anchor and the indicator of an item"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.format` keeps the blank line below a comment where a tag or an anchor stands between it and the next comment: `# h`, a blank line, `!!map`, `# own` and `b: 1`. With `sortKeys` that comment is the header, and it stays at the top. It moved with the first entry.
- It keeps the blank line below a comment above the `-` of a list item with no value on that line.
- It keeps a blank line above a list item with no value, or with its value on the next line: `- b`, a blank line, `-` and `- d`.
- `YamlFormat.modify` and `YamlDocument.stringify` write such a text the same way.
- The search finds the code that uses `YamlFormat`, `YamlDocument` or `PnpmWorkspaceFile`. Format the YAML files that are checked in once with this version, and update a snapshot that holds such a text.
