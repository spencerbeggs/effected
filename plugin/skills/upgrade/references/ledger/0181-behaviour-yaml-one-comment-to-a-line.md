---
id: "0181"
title: "yaml: two comments that would share a line are written one below the other"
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

- `YamlFormat.format` and `YamlDocument.stringify` keep each comment a comment of its own. An entry with a `?` can have one behind its key, one below it and one behind its value; written as one `key: value` line, they were joined into a single comment: `? a # b`, `# c` and `: v # d` came back as `a: v # b  c  d`. The first is written behind the value and the others on the lines below. A `comment` with a line break on a node that you build is written so too.
- The search finds the code that uses the package. Update a snapshot that holds such an entry.
