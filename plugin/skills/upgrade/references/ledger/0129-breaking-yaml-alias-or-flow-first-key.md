---
id: "0129"
title: "yaml: an alias or a flow collection may be the first key of a mapping on the line below, where it was read wrong or refused"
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

- A dash alone on its line and then an indented `*x : 1` is one entry, a mapping whose key is the value of `*x`. It read as two entries with no error, the value of the alias and `{ "": 1 }`.
- A flow collection as such a key, `a:` and then an indented `[1]: 1`, was refused with `UnexpectedToken` and is read by `YamlDocument.parse`, behind a dash as well. `Yaml.parse` still refuses it, with `CollectionKey`: a plain value has no place for a key that is a list or a mapping.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find an alias that reads differently, run `git grep -nE '^[[:space:]]*[*][^[:space:]]+[[:space:]]+:' -- '*.yml' '*.yaml'` and look for a line above the hit that is only a dash.
