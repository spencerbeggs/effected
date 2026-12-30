---
id: "0189"
title: "yaml: a block scalar that keeps its line breaks gains none when it is formatted"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- A `|+` or `>+` scalar has the same string after `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify`. When a blank line stood below the indicator of the next entry, between a `-` or a `?` and its content, the writer put a blank line behind the scalar, and the string read back with one line break more.
- The search finds the code that uses `YamlFormat`, `YamlDocument` or `PnpmWorkspaceFile`. Update a snapshot that holds such a scalar. In a file that was formatted before, compare the line breaks at the end of the scalar with the history of the file.
