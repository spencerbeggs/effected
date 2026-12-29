---
id: "0096"
title: "yaml: a mapping with many ? keys is read in time linear in its length, where the time grew with the square of it"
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

- A mapping of `? key` entries with no value, one to a line, took four times as long for twice the entries: 20,000 of them, 80 KB, held the reader for about 2 seconds. A mapping followed by many lines of stray text grew the same way before it was refused. Both are linear now.
- Every entry point that reads YAML is covered, the document, format and lint functions of `@effected/yaml` too.
- No code change is needed, and no text reads differently. Remove a size limit in front of the reader that was there for this shape alone.
