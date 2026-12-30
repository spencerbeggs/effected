---
id: "0119"
title: "yaml: a key of several lines behind a ? ends before the next key, where it took that key into its text"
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

- `? a`, an indented `b`, and `c: 1` at the column of the `?` gave one entry, `{ "a b c": 1 }`. It gives two now, `{ "a b": null, c: 1 }`. A key of one line, and one with its own `:` below, read right before.
- No error told of it. A schema that failed on the missing key `c` passes now.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` too, which wrote the wrong key back, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find the files, run `git grep -nE '^[[:space:]-]*[?]([[:space:]]|$)' -- '*.yml' '*.yaml'` and look for a key that goes on below and has no `:` of its own.
