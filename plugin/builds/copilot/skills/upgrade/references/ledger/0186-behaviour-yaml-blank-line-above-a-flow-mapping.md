---
id: "0186"
title: "yaml: a blank line above the line of a flow mapping does not spread its entries"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` keep `x: {k0: 1, k1: 2}` on its line when a blank line stands above it. They took that line for one between the entries and wrote each entry on a line of its own, with a blank line between them; inside a list they wrote extra spaces instead. A blank line that does stand between two entries still spreads them.
- The search finds the code that uses `YamlFormat`, `YamlDocument` or `PnpmWorkspaceFile`. Update a snapshot that holds such a mapping.
