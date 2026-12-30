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

- `YamlFormat.format` and `YamlFormat.formatToString` with a range give a text that reads as before. The first item of a list indented by four columns was moved to the column of its key while the second one, outside the range, stayed, and the text no longer read; or a comment was written at its new place and left at the old one.
- Every entry of a mapping or a list that stands whole within the range is formatted. A collection the range cuts keeps its column, and its entries within the range are formatted at that column: `-   2` in a list indented by four columns becomes `- 2` four columns in.
- An entry whose collection would take in a comment below the range if it moved keeps its column too, and what it holds is formatted there.
- With `sortKeys`, a mapping the range cuts keeps the order of its entries. The sorted lines were written over those within the range alone, so one entry came twice and another one was lost.
- An edit that needs another one outside the range is left out, as for a comment that moves out of it. Without a range nothing changes.
- The search finds the code that uses the package. Where code formats a selection and expects a cut collection to move, pass a range that covers the whole collection.
