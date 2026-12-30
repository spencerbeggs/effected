---
id: "0173"
title: "yaml: the formatter adds no line break to a block scalar with a `+` above a line of tabs"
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

- `YamlFormat.format` and `YamlDocument.stringify` leave out a line of tabs that stands behind a `|+` or a `>+` and above a comment. They wrote an empty line in its place, which is a part of such a string: the `x` and its line break of `a: |+` came back with two line breaks.
- The search finds the code that uses the package. Update a snapshot that holds such text. A file that was formatted before has one line break too many at the end of the string.
