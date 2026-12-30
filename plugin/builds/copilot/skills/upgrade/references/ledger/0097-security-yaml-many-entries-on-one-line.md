---
id: "0097"
title: "yaml: a flow list or mapping with many entries on one line is read in time linear in its length, where the time grew with the square of it"
kind: security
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

- A flow collection with all its entries on one line (`[1, 1, 1]`, `{a: 1, b: 2}`, minified JSON) took four times as long for twice the entries: each entry searched back to the start of the line. It is linear now. A list under a very long line of spaces grew the same way and is linear too.
- Every entry point that reads YAML is covered, the document, format and lint functions of `@effected/yaml` too.
- No code change is needed, and no text reads differently. Remove a size limit in front of the reader that was there for this shape alone.
