---
id: "0190"
title: "yaml: a comment below a root collection that is indented deeper is kept"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` keep a comment at the end of a text whose mapping or list is indented deeper than the comment, such as `# c` at the start of a line below an indented `a: 1`. The parser dropped it. It is in the `comment` of the document, as it is when the two stand at one column.
- The search finds the code that uses `YamlFormat`, `YamlDocument` or `PnpmWorkspaceFile`. Update a snapshot that holds such a comment. One that a format took out before is only in the history of the file.
