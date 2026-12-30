---
id: "0172"
title: "yaml: a document end marker with no document in front of it makes no empty document"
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

- A `...` with no document in front of it ends none, so nothing is read for it: `Yaml.parseAll` of `...`, `---` and `a: 1` gives `[{ a: 1 }]`. It gave a null in front, and `YamlDocument.parseAll` an empty document.
- `Yaml.parse` of such a text gives the document behind the marker, `{ a: 1 }`, and so does `YamlDocument.parse`. `Yaml.parse` gave a null with no error and `YamlDocument.parse` an empty document, and the document behind the marker was lost.
- A text of nothing but comments and `...` lines is still one empty document.
- `YamlFormat.format` leaves such a `...` out, and writes the comments around it above the document that follows. Those behind a second `...` in a row were dropped.
- Every entry point of `@effected/yaml` that reads YAML is covered, `YamlFormat` and `YamlLint` too, and each kit package that reads through it: the YAML config and front matter codecs, `PnpmWorkspaceFile`, the lockfile readers, `ActionManifest`, the changeset files and the lint config.
- The search finds the code that reads YAML. To find such a file, look for a `...` line with only comments and blank lines above it, up to the start of the file. Code that skips the null in front of its documents reads one document too few now: remove the skip.
