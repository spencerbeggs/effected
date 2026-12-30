---
id: "0099"
title: "yaml: a quoted value of several lines may hold a blank line in a text with CRLF line breaks, where it was refused"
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

- A single-quoted or double-quoted value of a key with a blank line between its lines failed with `InvalidIndentation` when the text had CRLF line breaks, and was read when it had LF. Both read the same value now.
- Every entry point of `@effected/yaml` that reports parse errors is covered, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- Remove a step that turned CRLF into LF before the read for this reason alone. A file checked out on Windows that failed to load may load now, so a fallback for the failure no longer runs.
