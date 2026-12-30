---
id: "0189"
title: "yaml: a block scalar that keeps its line breaks gains none when it is formatted"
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

- A `|+` or `>+` scalar has the same string after `YamlFormat.format`, `YamlFormat.modify` and `YamlDocument.stringify`. When a blank line stood below the indicator of the next entry, between a `-` or a `?` and its content, the writer put a blank line behind the scalar, and the string read back with one line break more.
- The search finds the code that uses the package. Update a snapshot that holds such a scalar. In a file that was formatted before, compare the line breaks at the end of the scalar with the history of the file.
