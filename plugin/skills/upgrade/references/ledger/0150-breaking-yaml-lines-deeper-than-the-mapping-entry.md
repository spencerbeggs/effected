---
id: "0150"
title: "yaml: every line of a quoted string or a flow collection is deeper than the mapping entry it stands in"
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

- A quoted string or a flow collection of several lines behind the colon of an entry with an empty key (`: [b,` and then `c]` at the same column), and a flow collection behind a `?`, fail with `InvalidIndentation` when a further line is not deeper than the entry. They were read. Behind any other key, behind the colon of an entry with a `?` and for a quoted string behind a `?` such a line was refused before.
- An entry opens at the anchor or the tag of its key, one with an empty key too: `- &x : b` takes a line that is deeper than the `&`.
- A line of only closing brackets may still stand at any column.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. A file that is refused now holds the line at the position of the diagnostic: indent it deeper than the key, the `?` or the colon that opens its entry.
