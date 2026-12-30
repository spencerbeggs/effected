---
id: "0187"
title: "yaml: a comment between a key and its value is kept in a flow mapping and behind an empty key"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` write a comment that stands between a key and its value inside `{` and `}`, on the line of the colon or on one of its own: the mapping takes several lines for it. They dropped it: `x: {a: # c` with `1}` below came back as `x: {a: 1}`. The same holds behind a `?` inside the brackets.
- A comment behind a `:` with no key in front of it was dropped by the parser, and is in the nodes of the document as it is for any other key.
- The search finds the code that uses `YamlFormat`, `YamlDocument` or `PnpmWorkspaceFile`. Update a snapshot that holds such a comment. A comment that a format took out before is only in the history of the file.
