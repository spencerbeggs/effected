---
id: "0133"
title: "yaml: a tab between a dash and a mapping on its line is refused, where it was read as indentation"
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

- `- a: 1` with a tab behind the dash fails with `TabIndentation`. It was read as a list of one mapping, and only spaces may indent a mapping. A tab in front of a scalar, a flow collection, a block scalar or a comment is still read.
- A tab in front of a second dash or a `?` was refused as before; its code is `TabIndentation` now, where it was `UnexpectedToken`.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find such entries, run `git grep -nP '^[ -]*- *\t+[^#\n]*:([ \t]|$)' -- '*.yml' '*.yaml'` and write a space for each tab behind the dash.
