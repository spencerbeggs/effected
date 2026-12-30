---
id: "0168"
title: "A comment below the last entry of a YAML mapping keeps its place"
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

- The column of a mapping is now where its first entry opens: at the question mark of an explicit key, or at an anchor or a tag in front of a key. It was the column of the key behind them.
- A comment on a line of its own below the last entry, at that column, belongs to the mapping. `YamlFormat.format` dropped it at the root of a document, and moved it to the parent's column in a nested mapping.
- The comment fields of `YamlDocument` and `YamlNode` hold the comment in the same place.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. Nothing to change unless a snapshot holds the output of `YamlFormat` for a mapping whose first key has a question mark, an anchor or a tag.
