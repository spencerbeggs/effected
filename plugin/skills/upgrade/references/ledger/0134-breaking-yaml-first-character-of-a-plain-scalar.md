---
id: "0134"
title: "yaml: a plain scalar that starts with a reserved character or another indicator is refused, where it was read as text"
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

- A key or a value that starts with `@`, a backtick or `%`, such as `name: @scope/name`, fails with `UnexpectedToken`. It was read as the text.
- Inside a flow collection so does one that starts with `|`, `>`, or a dash and a space, as in `[- a]` and `{ a: | }`.
- `{-: 1}` is read as `{ "-": 1 }` and was refused: a dash may start a scalar in front of a colon.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find such scalars, run `git grep -nE '(^|[-:?[{,])[[:space:]]+[@%`]' -- '*.yml' '*.yaml'` and quote each hit that is a key or a value: `"@scope/name"`.
