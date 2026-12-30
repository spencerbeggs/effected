---
id: "0105"
title: "yaml: a line that starts with --- or ... inside a flow collection is refused, where the marker was dropped"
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

- `---` or `...` at the start of a line ends the document, inside an open `[` or `{` too. `[a` with `---` on the next line and `]` on the one after was read as `["a"]`, with the marker dropped. It fails now with a `YamlParseError` whose diagnostic is `MalformedFlowCollection` at the marker. An indented `---` is text, as before.
- Every entry point of `@effected/yaml` that reports parse errors is covered, and each kit package that reads through it fails with its own error: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. In the YAML itself the usual cause is a missing `]` or `}` at the end of a document of a stream: the rest of the stream was read as part of the collection. Close the collection, or remove the marker.
