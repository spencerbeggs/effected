---
id: "0201"
title: "yaml: formatting a range gives a text that reads as before"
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

- `YamlFormat.format` and `YamlFormat.formatToString` with a range leave out an edit within it that needs another one outside it. The first item of a list indented by four columns was moved to the column of its key while the second one stayed, and the text no longer read; or a comment was written at its new place and left at the old one.
- The edits that remain are fewer than before for such a range. Without a range nothing changes.
- The search finds the code that uses the package. Where code formats a selection, pass a range that covers the whole collection to have all of it formatted.
