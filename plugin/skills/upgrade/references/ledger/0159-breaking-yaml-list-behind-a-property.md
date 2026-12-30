---
id: "0159"
title: "yaml: a list on the line of its anchor or tag is refused behind a dash, a question mark or a colon too"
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

- `- &x - a` was read as an anchored list in a list and fails with `UnexpectedToken`, as `&x - a` at the root did before.
- `- &x a: 1` stays valid: there the anchor belongs to the key `a`.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find such lists, run `git grep -nE '^[[:space:]]*([-?:][[:space:]]+)+[&!][^[:space:]]*[[:space:]]+-([[:space:]]|$)' -- '*.yml' '*.yaml'` and move the list to the line below, indented deeper than the indicator.
