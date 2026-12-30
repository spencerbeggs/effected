---
id: "0153"
title: "yaml: the entries of a block mapping must open at one column"
kind: breaking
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

- An entry left of the first key of its mapping, or right of it behind a finished value, fails with `UnexpectedToken` or `InvalidIndentation`. `- a: x` and, one space in on the next line, `b: 1` were one mapping of `a` and `b`. With a quoted `x` and the `b` right of the `a`, the entry read as an empty key with no value. With `- a: |` the line `b: 1` was the text of `a`.
- The colon of an entry with a `?` stands at the column of the `?`.
- A list as the value of a key may stand at the column of the key and never left of it.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. A file that is refused now holds the entry at the position of the diagnostic: move its key, its `?` or its colon to the column of the first entry.
