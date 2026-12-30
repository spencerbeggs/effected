---
id: "0112"
title: "yaml: a key of a mapping in a list that stands left of the first key is refused, where it was read as a key of the mapping"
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

- The keys of one mapping stand at one column. In a list, a later key between the column of the `-` and that of the first key was taken: `- a: x` with `b: 1` one space in on the next line read as `[{ a: "x", b: 1 }]`. So was a `?` there, and a `:` that opens a line.
- Such a text fails now with a `YamlParseError` whose diagnostic is `UnexpectedToken` at the key. A mapping outside a list was checked already.
- Every entry point of `@effected/yaml` that reports parse errors is covered, and each kit package that reads through it fails with its own error: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. No pattern finds the files: read each YAML file of the repository once with the new version. Move each key to the column of the first one.
