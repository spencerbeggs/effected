---
id: "0090"
title: "yaml: a list or a mapping written into a flow collection is written in flow style, where the edit broke the document"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat\\.(modify|modifyResult|modifyToString|modifyToStringResult)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `YamlFormat.modify` wrote a list or a mapping in block style wherever it went. In a flow collection that is no YAML: `[1, 2]` with its first element set to `["", "z"]` became `[- '' - z, 2]`, which reads back as one string and `2`, with no error. It becomes `[['', z], 2]` now, at any position and depth.
- `stringify` of a `YamlDocument.YamlDocument` does the same for a block collection node that stands in a flow one.
- An edit outside a flow collection is the same: a value that replaces a whole flow collection is still written in block style.
- `PnpmWorkspaceFile.write` of `@effected/pnpm` saw the broken text and wrote the whole file again without its comments. It keeps the comments and the flow layout now, for example when a catalog is added to `catalogs: {a: {x: '1'}}`.
- The search finds each edit. Remove a workaround that turns the flow collection into a block one first, or that replaces the whole collection to avoid the edit. Look at files edited before the upgrade: a string that starts with a dash and a space in a flow list is a sign of the damage.
