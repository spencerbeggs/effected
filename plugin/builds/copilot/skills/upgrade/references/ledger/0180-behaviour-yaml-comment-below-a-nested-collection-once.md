---
id: "0180"
title: "yaml: the comment below the last entry of a nested list or mapping is written once"
kind: behaviour
shows: behavioural
applies:
  "@effected/yaml": ">=0.37.0"
  "@effected/config-file": ">=0.48.0"
  "@effected/markdown": ">=0.47.0"
  "@effected/markdown-lint": ">=0.7.0"
  "@effected/pnpm": ">=0.12.0"
  "@effected/lockfiles": ">=0.40.0"
  "@effected/workspaces": ">=0.55.0"
  "@effected/changesets": ">=0.28.0"
  "@effected/github-actions": ">=0.48.0"
  "@effected/bundler": ">=0.17.0"
  "@effected/plugin": ">=0.21.0"
detect: ["(from|import\\()[[:space:]]*[\"']@effected/(yaml|config-file/yaml|markdown/yaml|markdown-lint|pnpm|lockfiles|workspaces|changesets|github-actions|bundler)(/[A-Za-z0-9]+)?[\"']"]
exclude: ["*.md"]
---

- `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` write a comment that stands below the last entry of a list or a mapping there and nowhere else. Where that collection was itself an item of a list, or a key behind a `?` with no value, they wrote it a second time behind the first line of the collection, or behind the `:`, and once more with every pass: `- - a # m`, `- b` and `# tail`, the last two under the `a`, came back with `# m # tail` on the first line.
- The search finds the code that uses the package. Update a snapshot that holds such a comment. In a file that was formatted before, look for a line that ends in two or more comments, the last one of them repeated below the list, and take the copies on that line out.
