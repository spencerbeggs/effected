---
id: "0214"
title: "yaml: the formatter keeps a blank line below the colon of an entry with no value, whose key is a block scalar that keeps its line breaks"
kind: behaviour
shows: none
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- In `? |+` with its text, a `:` with no value below, a blank line and `b: 1`, the blank line stays. So does one below such an entry that ends a list item or a value: `- ? |+`, `:`, a blank line and `- b`.
- A blank line ahead of the `:` is a part of the text of the key, as before. Where the source has no `:`, one is written behind that blank line, and none below it.
- Version 0.36.1 kept the blank line too. Only a build of the repository between two releases dropped it, so nothing changes for a consumer of a release.
