---
id: "0131"
title: "yaml: an entry with an empty key may follow an entry whose value is a list or a mapping"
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

- `a:` with a list or a mapping below it, and then a line `: 1` at the column of `a`, reads as `{ a: [...], "": 1 }`. It read as `{ a: null, "": 1 }`, and the list was lost with no error. A value of one line below the key, `x` or quoted, was taken for the key of the colon: `{ a: null, x: 1 }`. A quoted value or a flow collection of several lines was refused with `UnexpectedToken` when it starts below the key. One that starts on the line of the key was kept, and is.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find such entries, run `git grep -nE '^[[:space:]]*:([[:space:]]|$)' -- '*.yml' '*.yaml'` and look for a hit with no `?` line above it: the value of the entry above that line is there now.
