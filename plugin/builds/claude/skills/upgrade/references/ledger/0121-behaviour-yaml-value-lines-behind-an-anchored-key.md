---
id: "0121"
title: "yaml: a key behind an anchor or a tag takes a value of several lines, where the text was refused"
kind: behaviour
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

- `- &x name: foo` and then an indented `bar` is `[{ name: "foo bar" }]`. It was refused with `UnexpectedToken`, and the quoted value and the flow list or mapping of several lines with `InvalidIndentation`.
- A key without a value above an anchored key, `- &x a:` and then `&y b: 1` at the column of `&x`, is read too: `[{ a: null, b: 1 }]`.
- The indentation of an entry counts from the anchor or the tag that opens it, not from the key behind it. A tag (`!!str name:`) and a later key of the mapping do the same.
- Delete a workaround: a value kept on one line, or an anchor moved to the line above, for this refusal alone.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- No file that loaded reads differently. The search finds the code that reads YAML.
