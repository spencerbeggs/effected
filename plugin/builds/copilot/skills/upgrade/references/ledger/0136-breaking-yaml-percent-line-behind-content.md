---
id: "0136"
title: "yaml: a line that starts with a percent sign behind the start of a document is refused, where it was dropped or taken for text"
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

- `a: 1` and then a line `%b: 2` fails with `InvalidDirective`. It was read as `{ a: "1 %b: 2" }`, the line taken for more of the plain value above it. Behind a quoted value, a block scalar or a flow collection it was taken for a directive and left out, so `a: "1"` and the same line read as `{ a: "1" }`. Where a further document follows, the line was refused before.
- A line that starts with a percent sign inside a scalar of several lines is a part of the scalar, as before.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find such lines, run `git grep -nE '^%' -- '*.yml' '*.yaml'` and quote a hit that is a key. A directive goes in front of the `---` of its document, behind a line of `...` when another document comes first.
