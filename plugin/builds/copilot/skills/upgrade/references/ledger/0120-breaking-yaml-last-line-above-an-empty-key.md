---
id: "0120"
title: "yaml: a plain value keeps its last line above an entry with an empty key, where that line became the key"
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

- `k: a`, an indented `b`, and `: 1` at the column of `k` read as `{ k: "a", b: 1 }`. It reads as `{ k: "a b", "": 1 }` now: a `:` that opens a line starts an entry of its own, with an empty key.
- No error told of it. A schema that required the key `b` fails now, and one that required the whole text of `k` passes.
- Where `b` was meant as a key, write `b: 1` on one line at the column of `k`.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find the files, run `git grep -nE '^[[:space:]]*:([[:space:]]|$)' -- '*.yml' '*.yaml'` and look for a line above the hit that goes on with an unquoted value.
