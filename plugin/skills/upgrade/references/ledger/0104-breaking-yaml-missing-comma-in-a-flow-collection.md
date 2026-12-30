---
id: "0104"
title: "yaml: a flow list or mapping with a comma missing between two entries is refused, where each entry was read"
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

- `["a" b]`, `[[1] [2]]`, `[{a: 1} {b: 2}]` and `{"a" "b"}` were read as if the comma stood there. They fail now with a `YamlParseError` whose diagnostic is `MalformedFlowCollection` at the second entry. A line break is no comma: `["a"` and `"b"]` on the next line is refused too.
- Unquoted text is not affected: `[a b]` is the one entry `"a b"`, on one line or on two, as before.
- Every entry point of `@effected/yaml` that reports parse errors is covered, and each kit package that reads through it fails with its own error: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config. `YamlDocument.parse` reports it in `errors`, and `YamlFormat` leaves such a text as it is.
- The search finds the code that reads YAML. No pattern finds every such list in the YAML itself: read each file with `Yaml.parseResult` and add the comma where the diagnostic points.
