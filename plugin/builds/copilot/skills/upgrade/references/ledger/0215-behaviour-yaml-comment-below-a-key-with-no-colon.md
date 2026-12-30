---
id: "0215"
title: "yaml: a comment below a key of several lines with no colon belongs to the next entry"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/pnpm": ">=0.12.0"
detect: ["(^|[^A-Za-z0-9_])YamlFormat([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlDocument([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])YamlVisitor([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])PnpmWorkspaceFile([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- In `? |` with its text, `# k` on the next line and `b: 1`, the comment is about `b` and stays on its own line above it. The formatter wrote it behind the `:` of the entry before: `: # k`. Below a key that is a list or a mapping, such as `? - a`, it was written twice.
- The same holds for a comment behind the `?` of the next entry: `? # z` with `b` on the next line.
- In the nodes it is the `commentBefore` of the next key, or the comment of the collection or the document where no entry follows. It was the `comment` of the key above. `YamlVisitor` gives it the placement `"leading"` ahead of the next key.
- A comment on the line that the key ends on, `? [a] # k`, stays the key's. An entry with a `:` is not affected.
- The search finds the code that uses the formatter, the nodes or the visitor. Only an entry with a `?` and no `:` whose key takes several lines changes.
