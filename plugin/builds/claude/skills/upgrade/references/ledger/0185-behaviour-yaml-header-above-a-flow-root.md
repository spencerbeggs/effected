---
id: "0185"
title: "yaml: the header above a flow collection stays above the comment of its first entry"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- With a header above a root `[` or `{` and a comment above the first entry inside it, `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` write the header first. They wrote the two the other way round: with `# h` above `[` and `# own` above its first item, removing that item left `# own` above `# h`.
- The search finds the code that uses `YamlFormat`, `YamlDocument` or `PnpmWorkspaceFile`. Update a snapshot that holds both comments.
