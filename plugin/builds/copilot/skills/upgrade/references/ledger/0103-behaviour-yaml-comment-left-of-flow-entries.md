---
id: "0103"
title: "yaml: a comment inside a flow collection may stand at any column, where one left of the entries was refused"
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

- A comment on its own line in a `[` or `{` collection failed with `InvalidIndentation` when it stood at the column of the key or the dash the collection belongs to, or left of it: `a: [1,` with `# c` at the start of the next line. It is a comment now. An entry at that column is refused as before.
- Every entry point of `@effected/yaml` that reports parse errors is covered, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- Remove a step that moved or dropped such comments before the read. A file that failed to load may load now, so a fallback for the failure no longer runs.
