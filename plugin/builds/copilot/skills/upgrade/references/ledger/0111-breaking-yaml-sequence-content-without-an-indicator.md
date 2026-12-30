---
id: "0111"
title: "yaml: content that follows an entry of a block sequence without a - of its own is refused, where it was read as one more entry"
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

- An entry holds one node. A second one under it, or beside it, was added to the list: `- - q` with an indented `foo` below read as `[["q"], "foo"]`, and `- 'q' foo` as `["q", "foo"]`. An empty `|` or `>` in a nested list did the same with the text below it, when that text stood too far to the left to be its body.
- Such a text fails now with a `YamlParseError` whose diagnostic is `UnexpectedToken` at the stray content. The first node can be a quoted or block scalar, a flow collection, an alias or a nested list. A line under a plain scalar still continues it.
- Every entry point of `@effected/yaml` that reports parse errors is covered, and each kit package that reads through it fails with its own error: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. No pattern finds the files: read each YAML file of the repository once with the new version. Write a `-` before the content when it is an entry, or indent it deeper than the `-` it belongs to.
