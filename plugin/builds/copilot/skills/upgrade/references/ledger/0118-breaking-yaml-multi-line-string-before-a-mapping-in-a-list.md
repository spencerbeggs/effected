---
id: "0118"
title: "yaml: a plain string of several lines in a list is one item also when the next item is a mapping, where each line became an item"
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

- `- a`, an indented `b` and `- c: 1` read as `["a", "b", { c: 1 }]` and reads as `["a b", { c: 1 }]` now. The lines were folded already when the next item was anything but a mapping that starts on the line of its `-`.
- No error told of it, so a list read from such a file had too many items. Remove code that joins them again.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` too, which wrote the text back with an item for each line, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. No search of single lines finds the files: look for an item that goes on below without a `-`, with `- key: value` after it. Read again each file that one of these packages wrote back.
