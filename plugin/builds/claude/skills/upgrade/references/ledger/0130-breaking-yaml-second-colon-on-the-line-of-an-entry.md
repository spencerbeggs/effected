---
id: "0130"
title: "yaml: a second colon behind an alias or a flow collection on the line of a key is refused, where it opened an entry"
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

- `a: [1]: 1` and `a: *x : 1` read as an entry `a` and an entry with an empty key, `{ a: [1], "": 1 }`. They fail with `UnexpectedToken` now, as `a: b: 1` did before: the value on the line of a key cannot be a mapping in block style.
- Behind the colon of an explicit entry, and behind a dash, such a mapping is read as before.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. A file that is refused now holds the colon at the line and column of the diagnostic: put the inner mapping on the line below, indented, or delete the colon.
