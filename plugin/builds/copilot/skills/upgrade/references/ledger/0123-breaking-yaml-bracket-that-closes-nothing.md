---
id: "0123"
title: "yaml: a ] or a } that closes nothing is refused, where it was dropped"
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

- A closing bracket without its opening one was left out with no error inside a block mapping and inside a flow list or mapping. `a: 1`, a line `]` and `b: 2` read as `{ a: 1, b: 2 }`, `a: ]` as `{ a: null }`, and `[}]` as an empty list.
- Each of these texts fails with `MalformedFlowCollection` now, the code that a lone bracket at the top of a document always had. A bracket inside unquoted text (`a: 1 ]`) is still text.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. A file that is refused now holds the bracket at the line and column of the diagnostic: delete it, or quote the value it belongs to.
