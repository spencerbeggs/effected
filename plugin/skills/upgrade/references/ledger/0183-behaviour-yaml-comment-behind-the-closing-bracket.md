---
id: "0183"
title: "yaml: the comment behind the closing bracket of a flow collection of several lines stays there"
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

- `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify` keep it behind the bracket: `- [1,` with `2] # c` below comes back as `- [1, 2] # c`. They moved the comment inside the brackets, above the closing one. In a list they also wrote it a second time behind the opening bracket, once more with every pass, and in a collection inside another flow collection they wrote the comments and the brackets on one line, which is no YAML.
- The node of such a collection has a field for it, `commentAfter`. Its `comment` is the comment above the closing bracket, and held both before. A flow collection on one line has the comment behind it in `comment`, as before. On a collection in block style, `commentAfter` is written below the last entry.
- The search finds the code that uses the package. Where code reads `comment` from a `YamlMap` or a `YamlSeq` in flow style, read `commentAfter` too. Update a snapshot that holds such a comment.
