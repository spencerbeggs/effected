---
id: "0098"
title: "yaml: a scalar of many lines is folded in time linear in its length, where the time grew with the square of it"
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

- A plain or single-quoted value over many lines, and a `>` block scalar, copied the text read so far once for each line: 160,000 short lines, under 1 MB, held the reader for several seconds. A mapping followed by as many lines of stray text did too. The time is linear now.
- Every entry point that reads YAML is covered, the document, format, lint and token functions of `@effected/yaml` too.
- No code change is needed, and no text reads differently. Remove a size limit in front of the reader that was there for this shape alone.
