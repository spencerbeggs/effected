---
id: "0122"
title: "yaml: a quoted key of several lines behind a ? is read, where it was refused"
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

- `? 'a`, an indented `b'` and `: 1` read as `{ "a b": 1 }`, and so does the key in double quotes. The text was refused with `UnexpectedToken`.
- The key without a `?` still has to stand on one line, and so does the first key of a mapping behind the `?`, which has its colon on its own last line.
- A flow list or mapping of several lines is a key behind a `?` with an anchor or a tag before it too. `YamlDocument.parse` reads it; a plain value still has no place for it.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- No file that loaded reads differently. The search finds the code that reads YAML.
