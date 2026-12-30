---
id: "0137"
title: "yaml: a key with no colon on its line is refused, and so is a value at the column of its key"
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

- `a:` and then `b` at the same column fails with `UnexpectedToken` or `InvalidIndentation`. It was read as `{ a: "b" }`. A value below its key is indented deeper; a list may stand at the column of the key.
- A quoted key, an alias or a flow collection with no colon was read as a key with the value null, and fails with `UnexpectedToken`, as a plain one did.
- A colon on the line below a key, `x` and then `: 1`, does not belong to the key and fails with `UnexpectedToken`. `a: x` and then an indented `: y` was read as `{ a: { x: "y" } }`.
- `: - a` was read as an entry with an empty list and an entry `a`, and fails with `UnexpectedToken`. Only behind an entry with a `?` may a list open on the line of the colon.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. A file that is refused now holds the line at the position of the diagnostic: indent it when it is the value of the key above, or write a colon behind it when it is a key.
