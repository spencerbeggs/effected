---
id: "0106"
title: "yaml: an explicit key with no value in a flow list is a mapping of that key, where it was read as the key alone"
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

- `[? a]` is `[{ a: null }]` now, where it was `["a"]`, as `[? a : 1]` was `[{ a: 1 }]` already. `[?]` and `[? , b]` have an entry `{ "": null }` where the entry was missing or the text refused, and so has `[:, b]`, which was refused.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find a file that reads differently, run `git grep -nE '\[([^]]*,)?[[:space:]]*\?([[:space:]]|,|\])' -- '*.yml' '*.yaml'`. Put quotes around a `?` that was meant as text.
