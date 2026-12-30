---
id: "0117"
title: "yaml: a blank line inside a key of several lines is a line break of the key, where it was dropped"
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

- A plain scalar keeps a blank line as one line break. As a value it did, and as a key of several lines it did not: `? a`, a blank line, an indented `b` and `: 1` gave the key `"a b"`, and give `"a\nb"` now. A key inside `{ }` was folded the same way.
- Two such keys that differ only in blank lines were refused with `DuplicateKey` and are two keys now.
- Every entry point of `@effected/yaml` that reads YAML is covered, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. No pattern finds the keys: look for a key of several lines behind a `?` or inside `{ }`. Remove the blank line from the key where the line break is not wanted.
