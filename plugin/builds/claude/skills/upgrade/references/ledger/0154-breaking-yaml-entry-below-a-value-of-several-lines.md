---
id: "0154"
title: "yaml: an entry with an empty key below a plain value of several lines is read"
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

- `a:`, a value of two indented lines `x` and `y`, and then a line `: 1` reads as `{ a: "x y", "": 1 }`. It read as `{ a: "x", y: 1 }`, with no error: the last line of the value was taken for the key of the colon below it. The same goes for `a: x` with one indented line below.
- With an entry `? b` and `: 1` in place of the colon, a value that starts below the key was refused with `UnexpectedToken`, and is read as well. With no `: 1`, or with a value that starts on the line of the key, it was read before.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find such entries, run `git grep -nE '^[[:space:]]*:([[:space:]]|$)' -- '*.yml' '*.yaml'` and look for a hit below unquoted text of several lines. Code that reads the key made of the last line finds that line in the value above it now.
