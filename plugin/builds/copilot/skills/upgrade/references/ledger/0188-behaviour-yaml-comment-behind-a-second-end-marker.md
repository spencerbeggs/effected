---
id: "0188"
title: "yaml: a comment behind a second end marker of a document is kept"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` keep a comment that stands behind a second `...` at the end of the text, below the comments behind the first one. The parser dropped it: `a`, `...`, `...` and `# d` came back without the comment.
- The same goes for such a comment in front of another document: `a: 1`, `...`, `# c`, `...`, `# e` and a document behind a `---` came back without `# e`.
- The search finds the code that uses `YamlFormat`, `YamlDocument` or `PnpmWorkspaceFile`. Update a snapshot that holds such a comment. One that a format took out before is only in the history of the file.
